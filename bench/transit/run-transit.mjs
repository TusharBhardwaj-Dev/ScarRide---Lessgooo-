#!/usr/bin/env node
/**
 * Phase 4 acceptance run (docs/plan-phase4.md §5) for one region.
 *
 *   node bench/transit/run-transit.mjs in-tg-hyderabad [apiUrl]
 *
 * Reads the hand-entered official references in bench/transit/<region>.yaml and compares:
 *   - fares: what the Live API shows for each station pair (pass: 100 % equal);
 *   - first and last departures from each terminal, from the timetable the app uses
 *     (pass: within 1 min for >= 95 %);
 *   - ride times, where the operator publishes them (pass: within max(2 min, 10 %) for >= 90 %);
 *   - planner speed: 50 station-to-station trips through the Live API (pass: p95 <= 800 ms).
 * The headway check runs only if the references file has official values.
 * Writes bench/transit/<region>-result.json; the report is written by hand from it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { csv } from '../../infra/transit/build-transit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'packages/config/package.json'));
const { parse } = require('yaml');

const region = process.argv[2];
const api = (process.argv[3] ?? 'http://localhost:4100').replace(/\/$/, '');
if (!region) {
  console.error('usage: run-transit.mjs <region> [apiUrl]');
  process.exit(2);
}
const ref = parse(readFileSync(join(root, 'bench/transit', `${region}.yaml`), 'utf8'));

// --- the timetable the app uses -------------------------------------------------------
const readFeed = (feed) => {
  const files = unzipSync(
    new Uint8Array(readFileSync(join(root, 'data/transit/feeds', region, `${feed}.zip`))),
  );
  return (n) => csv(strFromU8(files[n]));
};
const table = readFeed(ref.feed);
const stops = table('stops.txt');
// Stations where the feed has them; otherwise every stop (bus feeds).
const stationsIn = (rows) => {
  const hasStations = rows.some((s) => s.location_type === '1');
  return new Map(
    rows
      .filter((s) => (hasStations ? s.location_type === '1' : true))
      .map((s) => [s.stop_name.toLowerCase(), s]),
  );
};
const stations = stationsIn(stops);
// Fares and ride times can be about another feed than the speed sample (Delhi NCR).
const railStations = ref.railFeed ? stationsIn(readFeed(ref.railFeed)('stops.txt')) : stations;
const parentOf = new Map(stops.map((s) => [s.stop_id, s.parent_station || s.stop_id]));
const station = (officialName) => {
  const name = (ref.names?.[officialName] ?? officialName).toLowerCase();
  const s = railStations.get(name);
  if (!s) throw new Error(`No station "${officialName}" in the feed`);
  return s;
};
const toMin = (t) => {
  const [h, m, s] = t.split(':').map(Number);
  return h * 60 + m + (s ?? 0) / 60;
};
const hhmm = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;

// --- API ------------------------------------------------------------------------------
async function session() {
  const r = await fetch(`${api}/v1/map/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // An area shared by several cities names the one to ask from.
    body: JSON.stringify({ region: ref.city ?? region }),
  });
  if (!r.ok) throw new Error(`map session: ${r.status}`);
  return (await r.json()).sessionId;
}
async function plan(sessionId, from, to, at, modes = ['metro', 'bus', 'rail']) {
  const t0 = performance.now();
  const r = await fetch(`${api}/v1/transit/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      from: [Number(from.stop_lon), Number(from.stop_lat)],
      to: [Number(to.stop_lon), Number(to.stop_lat)],
      time: { type: 'depart', at },
      modes,
    }),
  });
  const ms = performance.now() - t0;
  const body = await r.json();
  if (!r.ok && body.code === 'outside-region') return { ms, body, outside: true };
  if (!r.ok) throw new Error(`plan ${from.stop_name} -> ${to.stop_name}: ${JSON.stringify(body)}`);
  return { ms, body };
}

const result = {
  region,
  api,
  ranOn: new Date().toISOString(),
  checks: {},
};
const sid = await session();

// --- fares and ride times -------------------------------------------------------------
const rides = (it) => it.legs.filter((l) => l.kind === 'ride');
/** The option that rides from the first station to the last, without extra walking. */
async function direct(a, b) {
  const [from, to] = [station(a), station(b)];
  const { body } = await plan(sid, from, to, `${ref.speedDay}T10:00:00+05:30`, ['metro', 'rail']);
  const its = body.itineraries ?? [];
  return {
    it:
      its.find(
        (it) =>
          rides(it)[0]?.from.name === from.stop_name && rides(it).at(-1)?.to.name === to.stop_name,
      ) ?? null,
    first: its[0] ?? null,
  };
}
/** A few at a time: quick, without flooding the engine. */
async function each(list, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += 4)
    out.push(...(await Promise.all(list.slice(i, i + 4).map(fn))));
  return out;
}
for (const [check, list] of [
  ['fares', ref.fares],
  ['faresFresh', ref.faresFresh],
  ['faresUnknown', ref.faresUnknown],
]) {
  if (!list?.length) {
    if (check === 'fares')
      result.checks.fares = { pass: false, reason: ref.faresReason ?? 'No fares to compare.' };
    continue;
  }
  const rows = await each(list, async ([a, b, official]) => {
    const { it, first } = await direct(a, b);
    const shown = it?.fare?.value ?? null;
    return {
      from: a,
      to: b,
      official,
      shown,
      provenance: it?.fare?.provenance ?? null,
      rode: it ? rides(it).map((l) => `${l.line.shortName}: ${l.from.name} -> ${l.to.name}`) : [],
      equal: it !== null && shown === official,
      // The app may suggest a nearby station and a walk instead. That is another trip, so its
      // fare is kept for the record but counted neither as equal nor as different.
      ...(it || !first
        ? {}
        : {
            notComparable: rides(first).map((l) => `${l.from.name} -> ${l.to.name}`),
            fareOfSuggestedTrip: first.fare?.value ?? null,
          }),
    };
  });
  const equal = rows.filter((r) => r.equal).length;
  const notComparable = rows.filter((r) => r.notComparable).length;
  result.checks[check] = {
    // The acceptance sample itself must be equal on every pair, as set in the plan.
    pass: equal === rows.length - (check === 'fares' ? 0 : notComparable),
    notComparable,
    passMark: '100 % equal',
    equal,
    total: rows.length,
    ...(check === 'fares' && ref.faresNotCovered ? { notCovered: ref.faresNotCovered } : {}),
    rows,
  };
}
if (ref.rideTimes?.length) {
  const rows = await each(ref.rideTimes, async ([a, b, official]) => {
    const { it } = await direct(a, b);
    const timetable = it
      ? (Date.parse(rides(it).at(-1).arriveAt.value) - Date.parse(rides(it)[0].departAt.value)) /
        60_000
      : null;
    const diffMin =
      timetable === null ? null : Math.round(Math.abs(timetable - official) * 10) / 10;
    return {
      from: a,
      to: b,
      official,
      timetable,
      diffMin,
      within: diffMin !== null && diffMin <= Math.max(2, official * 0.1),
    };
  });
  const ok = rows.filter((r) => r.within).length;
  result.checks.rideTimes = {
    pass: ok / rows.length >= 0.9,
    passMark: 'within max(2 min, 10 %) for >= 90 %',
    within: ok,
    total: rows.length,
    rows,
  };
}

// --- first and last departures --------------------------------------------------------
if (!ref.firstLast?.lines?.length) {
  result.checks.firstLast = { pass: null, reason: ref.firstLastReason ?? 'No official reference.' };
} else {
  const cal = table('calendar.txt');
  const trips = table('trips.txt');
  const firstStop = new Map();
  for (const st of table('stop_times.txt')) {
    const cur = firstStop.get(st.trip_id);
    if (!cur || Number(st.stop_sequence) < Number(cur.stop_sequence)) firstStop.set(st.trip_id, st);
  }
  const dayCol = (iso) =>
    ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
      new Date(`${iso}T12:00:00Z`).getUTCDay()
    ];
  const ymd = (iso) => iso.replaceAll('-', '');
  const rows = [];
  for (const [day, iso] of Object.entries(ref.firstLast.days)) {
    const services = new Set(
      cal
        .filter((c) => c[dayCol(iso)] === '1' && c.start_date <= ymd(iso) && c.end_date >= ymd(iso))
        .map((c) => c.service_id),
    );
    for (const line of ref.firstLast.lines) {
      for (const term of line.terminals) {
        const sid = station(term).stop_id;
        const deps = trips
          .filter((t) => t.route_id === line.route && services.has(t.service_id))
          .map((t) => firstStop.get(t.trip_id))
          .filter((st) => st && parentOf.get(st.stop_id) === sid)
          .map((st) => toMin(st.departure_time))
          .sort((x, y) => x - y);
        for (const [which, official] of [
          ['first', line.first],
          ['last', line.last],
        ]) {
          const got = deps.length ? (which === 'first' ? deps[0] : deps.at(-1)) : null;
          const diff = got === null ? null : Math.abs(got - toMin(official));
          rows.push({
            day,
            route: line.route,
            from: term,
            which,
            official,
            timetable: got === null ? null : hhmm(got),
            diffMin: diff === null ? null : Math.round(diff * 10) / 10,
            within1: diff !== null && diff <= 1,
          });
        }
      }
    }
  }
  const ok = rows.filter((r) => r.within1).length;
  result.checks.firstLast = {
    pass: ok / rows.length >= 0.95,
    passMark: 'within 1 min for >= 95 %',
    within: ok,
    total: rows.length,
    rows,
  };
}

// --- headways and ride times ----------------------------------------------------------
for (const key of ['headways', 'rideTimes'])
  if (!ref[key])
    result.checks[key] = {
      pass: null,
      reason: 'No official published value to compare against (see the references file).',
    };

// --- planner speed --------------------------------------------------------------------
{
  // Fixed pseudo-random sample so the run can be repeated.
  let seed = 4;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const all = [...stations.values()];
  const times = [];
  const sample = [];
  let outside = 0;
  while (times.length < 50) {
    const a = all[Math.floor(rand() * all.length)];
    let b = all[Math.floor(rand() * all.length)];
    if (b === a) b = all[(all.indexOf(a) + 7) % all.length];
    const min = 6 * 60 + 30 + Math.floor(rand() * 15 * 60);
    const at = `${ref.speedDay}T${hhmm(min)}:00+05:30`;
    const r = await plan(sid, a, b, at);
    // Stops outside the area the app covers (some bus routes run beyond it) are drawn again.
    if (r.outside) outside++;
    else {
      times.push(r.ms);
      sample.push({
        from: [Number(a.stop_lon), Number(a.stop_lat)],
        to: [Number(b.stop_lon), Number(b.stop_lat)],
        at,
        ms: Math.round(r.ms),
        options: r.body.itineraries?.length ?? 0,
      });
    }
  }
  times.sort((x, y) => x - y);
  const pct = (p) => Math.round(times[Math.min(times.length - 1, Math.ceil(p * times.length) - 1)]);
  result.checks.speed = {
    pass: pct(0.95) <= 800,
    passMark: 'p95 <= 800 ms (Live API, including the engine)',
    trips: times.length,
    redrawnOutsideRegion: outside,
    p50: pct(0.5),
    p95: pct(0.95),
    max: Math.round(times.at(-1)),
    sample,
  };
}

const out = join(root, 'bench/transit', `${region}-result.json`);
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
for (const [k, v] of Object.entries(result.checks))
  console.log(
    `${k.padEnd(10)} ${v.pass === null ? 'NOT RUN' : v.pass ? 'PASS' : 'FAIL'}  ${
      v.reason
        ? v.reason
        : k.startsWith('fares')
          ? `${v.equal}/${v.total} equal${v.notComparable ? `, ${v.notComparable} not comparable` : ''}${v.notCovered ? ` (not covered: ${v.notCovered})` : ''}`
          : k === 'firstLast'
            ? `${v.within}/${v.total} within 1 min`
            : k === 'rideTimes'
              ? `${v.within}/${v.total} within max(2 min, 10 %)`
              : k === 'speed'
                ? `p50 ${v.p50} ms, p95 ${v.p95} ms, max ${v.max} ms`
                : v.reason
    }`,
  );
console.log(`wrote ${out}`);
