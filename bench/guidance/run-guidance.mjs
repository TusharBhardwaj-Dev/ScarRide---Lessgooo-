// Runs live guidance on simulated riders and compares it with what really happened to them.
// Marks: docs/field-test/simulated-test.md. This is a simulation, not a field test.
//   node bench/guidance/run-guidance.mjs [firstSeed=1] [count=100] [--save]
import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { GPS_PROFILES, RideTracker, simulateRide } from '../../packages/geo-core/dist/index.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const first = Number(args[0] ?? 1);
const count = Number(args[1] ?? 100);
const verbose = process.argv.includes('--verbose');
const { trips } = JSON.parse(readFileSync(new URL('./trips.json', import.meta.url), 'utf8'));

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const fresh = () => ({
  exits: 0,
  exitsOk: 0,
  rides: 0,
  falseOff: 0,
  boards: 0,
  boardsOk: 0,
  stops: 0,
  stopsOk: 0,
  changes: 0,
  changesOk: 0,
  missed: 0,
  missedOk: 0,
  wrong: 0,
  wrongOk: 0,
  falseAlarm: 0,
  finished: 0,
  delay: [],
});

/** What the screen said, second by second. */
function follow(it, sim) {
  const tracker = new RideTracker(it, sim.from);
  const said = [];
  let i = 0;
  for (let t = sim.from; t <= sim.to; t += 2000) {
    if (sim.asleep.some(([a, b]) => t >= a && t <= b)) continue;
    while (sim.fixes[i] && sim.fixes[i].t <= t) tracker.fix(sim.fixes[i++]);
    const g = tracker.tick(t);
    said.push({ t, g });
  }
  return said;
}
const isOff = (g) => g.prompt.kind === 'next-stop' || g.prompt.kind === 'get-off';

function judge(it, sim, said, scenario, m, note) {
  const rides = it.legs.filter((l) => l.kind === 'ride');
  const ev = sim.truth.events;
  const between = (a, b) => said.filter((x) => x.t >= a && x.t <= b);
  m.rides++;
  if (said.at(-1)?.g.prompt.kind === 'arrive') m.finished++;
  if (scenario === 'missed') {
    const end = ev.find((e) => e.kind === 'arrived' && !e.planned).t;
    const start = ev.find((e) => e.kind === 'left' && !e.planned).t;
    m.missed++;
    if (between(start, end).some((x) => x.g.prompt.kind === 'missed')) m.missedOk++;
    else note('missed not noticed');
    return;
  }
  if (scenario === 'wrong-train') {
    const end = ev.find((e) => e.kind === 'arrived' && !e.planned).t;
    const start = ev.find((e) => e.kind === 'left' && !e.planned).t;
    m.wrong++;
    if (between(start, end).some((x) => x.g.prompt.kind === 'wrong-way')) m.wrongOk++;
    else note('wrong way not noticed');
    return;
  }
  let wrongCall = false;
  const alarm = said.find((x) => ['missed', 'wrong-way', 'off-line'].includes(x.g.prompt.kind));
  if (alarm) {
    m.falseAlarm++;
    note(`false ${alarm.g.prompt.kind} at ${Math.round((alarm.t - sim.from) / 1000)} s`);
  }
  rides.forEach((ride, n) => {
    const way = ride.way ?? ride.demoLine;
    const lefts = ev.filter((e) => e.train === n && e.kind === 'left');
    const ins = ev.filter((e) => e.train === n && e.kind === 'arrived');
    const left = lefts[0].t;
    const beforeLast = lefts.at(-1).t;
    const doors = ins.at(-1).t;
    // The prompt to get off.
    m.exits++;
    const called = said.find((x) => x.g.train === n && isOff(x.g) && x.t >= left);
    if (called && called.t >= beforeLast && called.t <= doors) m.exitsOk++;
    else
      note(
        `train ${n}: called ${called ? Math.round((called.t - beforeLast) / 1000) : 'never'} s after leaving, doors at ${Math.round((doors - beforeLast) / 1000)}`,
      );
    const start = n
      ? ev.filter((e) => e.train === n - 1 && e.kind === 'off').at(-1).t + 120_000
      : sim.from;
    const early = between(start, beforeLast - 1).find((x) => isOff(x.g));
    if (early) {
      wrongCall = true;
      note(
        `train ${n}: false ${early.g.prompt.kind} ${Math.round((early.t - beforeLast) / 1000)} s`,
      );
    }
    // Boarding.
    m.boards++;
    const on = said.find(
      (x) => x.g.train === n && x.g.ride && x.t >= (n ? start - 120_000 : start),
    );
    if (on && on.t >= left - 1000 && on.t <= left + 60_000) m.boardsOk++;
    else note(`train ${n}: boarding noticed ${on ? Math.round((on.t - left) / 1000) : 'never'} s`);
    if (on) m.delay.push((on.t - left) / 1000);
    // The last station, halfway to the next one.
    ins.slice(0, -1).forEach((e, k) => {
      const mid = (lefts[k + 1].t + ins[k + 1].t) / 2;
      const x = said.findLast((y) => y.t <= mid);
      if (!x || mid - x.t > 2000) return;
      m.stops++;
      if (x.g.ride && x.g.train === n && x.g.ride.at === e.stop - way.board) m.stopsOk++;
    });
    if (n) {
      m.changes++;
      const shown = between(sim.from, left).findLast(
        (x) => x.g.train === n && x.g.prompt.kind === 'wait',
      );
      const b = shown?.g.prompt.board;
      if (
        b &&
        b.platform === ride.from.platform &&
        b.line.name === ride.line.name &&
        b.line.headsign === ride.line.headsign
      )
        m.changesOk++;
      else note('change not shown');
    }
  });
  if (wrongCall) m.falseOff++;
}

function run(profile, from, to) {
  const m = fresh();
  for (const { name, it } of trips)
    for (let seed = from; seed < to; seed++)
      for (const scenario of ['plan', 'missed', 'wrong-train']) {
        const sim = simulateRide(it, { scenario, profile, seed });
        if (!sim) continue;
        const note = (s) => verbose && console.log(`${profile} ${name} ${scenario} ${seed}: ${s}`);
        judge(it, sim, follow(it, sim), scenario, m, note);
      }
  return m;
}

if (process.send) {
  // One of the workers: takes a profile and a few seeds at a time.
  process.on('message', ({ profile, from, to }) =>
    process.send({ profile, m: run(profile, from, to) }),
  );
} else {
  const jobs = [];
  for (const profile of GPS_PROFILES)
    for (let from = first; from < first + count; from += 2)
      jobs.push({ profile, from, to: Math.min(from + 2, first + count) });
  const sums = new Map(GPS_PROFILES.map((p) => [p, fresh()]));
  const flags = verbose ? ['--verbose'] : [];
  await Promise.all(
    Array.from(
      { length: Math.min(14, jobs.length) },
      () =>
        new Promise((resolve, reject) => {
          const child = fork(new URL(import.meta.url), flags);
          const next = () => {
            const job = jobs.shift();
            if (job) return child.send(job);
            child.disconnect();
            resolve();
          };
          child.on('message', ({ profile, m }) => {
            const sum = sums.get(profile);
            for (const k of Object.keys(sum))
              sum[k] = Array.isArray(sum[k]) ? [...sum[k], ...m[k]] : sum[k] + m[k];
            next();
          });
          child.on('error', reject);
          child.on('exit', (code) => code && reject(new Error('A worker stopped')));
          next();
        }),
    ),
  );
  const result = Object.fromEntries(
    [...sums].map(([profile, m]) => {
      m.delay.sort((a, b) => a - b);
      return [
        profile,
        {
          rides: m.rides,
          getOffInTimePct: pct(m.exitsOk, m.exits),
          falseGetOffPct: pct(m.falseOff, m.exits / 2),
          boardingPct: pct(m.boardsOk, m.boards),
          lastStationPct: pct(m.stopsOk, m.stops),
          changePct: pct(m.changesOk, m.changes),
          missedPct: pct(m.missedOk, m.missed),
          wrongWayPct: pct(m.wrongOk, m.wrong),
          falseAlarmPct: pct(m.falseAlarm, m.exits / 2),
          finishedPct: pct(m.finished, m.rides),
          boardingDelaySec: Math.round(m.delay[Math.floor(m.delay.length / 2)] ?? 0),
        },
      ];
    }),
  );
  for (const [k, v] of Object.entries(result))
    console.log(
      k.padEnd(11),
      Object.entries(v)
        .map(([a, b]) => `${a.replace('Pct', '')} ${b}`)
        .join('  '),
    );
  if (process.argv.includes('--save'))
    writeFileSync(
      new URL('./result.json', import.meta.url),
      JSON.stringify(
        { kind: 'SIMULATED, not a field test', seeds: [first, first + count - 1], result },
        null,
        2,
      ) + '\n',
    );
}
