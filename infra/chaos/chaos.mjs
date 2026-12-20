// Outage test: stops our own engines one by one, on this computer, and looks at what the API says.
//   node infra/chaos/chaos.mjs [--url http://localhost:4100]
// For each engine: frozen (it takes calls and never answers) and gone (nothing listens). Each time
// the question that needs it must fail clearly and in time, everything else must go on, and after
// the engine is back the answers must come back without touching the API.
// Only containers of ours (scarride-…) are ever touched, and they are always started again.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: { url: { type: 'string', default: 'http://localhost:4100' } },
});
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const time = { type: 'depart', at: `${day}T10:00:00+05:30` };
/** A visitor should never look at a spinner longer than this. */
const PATIENCE_MS = 16_000;

async function post(path, body) {
  const from = Date.now();
  try {
    const res = await fetch(values.url + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    return { status: res.status, data: await res.json(), ms: Date.now() - from };
  } catch (e) {
    return { status: 0, data: { code: e.name }, ms: Date.now() - from };
  }
}
async function probe(only) {
  const session = async (region) =>
    (await post('/v1/map/session', { region })).data.sessionId ?? 'none';
  const [delhi, hyd] = await Promise.all([session('in-dl-delhi'), session('in-tg-hyderabad')]);
  // A little off each time, so no answer comes from a cache.
  const j = (p) => p.map((x) => Math.round((x + (Math.random() - 0.5) * 0.004) * 1e5) / 1e5);
  const ask = {
    roads: () =>
      post('/v1/routes', {
        sessionId: delhi,
        stops: [j([77.1907, 28.6441]), j([77.2295, 28.6129])],
        mode: 'car',
      }),
    places: () =>
      post('/v1/places/search', {
        sessionId: delhi,
        sessionToken: 'outage-test',
        q: `India G${'ate'.slice(0, 1 + Math.floor(Math.random() * 3))}`,
      }),
    'Delhi timetables': () =>
      post('/v1/transit/plan', {
        sessionId: delhi,
        from: j([77.209, 28.6328]),
        to: j([77.0688, 28.5921]),
        time,
      }),
    'Hyderabad timetables': () =>
      post('/v1/transit/plan', {
        sessionId: hyd,
        from: j([78.373, 17.4965]),
        to: j([78.4483, 17.4375]),
        time,
      }),
  };
  const names = only ?? Object.keys(ask);
  return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await ask[n]()])));
}

const ENGINES = {
  roads: 'scarride-routing-valhalla-1',
  places: 'scarride-routing-photon-1',
  'Delhi timetables': 'scarride-motis-delhi',
  'Hyderabad timetables': 'scarride-otp-hyd',
};
const results = [];
const note = (ok, text) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`);
};

const before = await probe();
for (const [n, r] of Object.entries(before))
  note(r.status === 200, `before: ${n} answers (${r.ms} ms)`);
if (results.includes(false)) process.exit(1);

for (const [name, box] of Object.entries(ENGINES)) {
  if (!box.startsWith('scarride-')) throw new Error(`not ours: ${box}`);
  for (const [how, down, up] of [
    ['frozen', ['pause'], ['unpause']],
    ['gone', ['stop', '-t', '2'], ['start']],
  ]) {
    docker(...down, box);
    try {
      const during = await probe();
      for (const [n, r] of Object.entries(during))
        if (n === name) {
          const clear = r.status === 503 || r.status === 502 || r.status === 504;
          note(
            clear && typeof r.data.code === 'string' && r.ms < PATIENCE_MS,
            `${box} ${how}: ${n} says ${r.status} ${r.data.code} after ${r.ms} ms`,
          );
        } else if (r.status !== 200)
          note(false, `${box} ${how}: ${n} fails too (${r.status} ${r.data.code}, ${r.ms} ms)`);
    } finally {
      docker(...up, box);
    }
    const from = Date.now();
    let back = null;
    while (Date.now() - from < 90_000) {
      back = (await probe([name]))[name];
      if (back.status === 200) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    note(
      back?.status === 200,
      `${box} back: ${name} answers again after ${Math.round((Date.now() - from) / 1000)} s`,
    );
  }
}
const failed = results.filter((x) => !x).length;
console.log(
  failed ? `${failed} of ${results.length} checks FAILED` : `All ${results.length} checks passed`,
);
process.exitCode = failed ? 1 : 0;
