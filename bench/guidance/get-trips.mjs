// Saves the four test trips from the live planner, so that the simulation can be repeated.
//   node bench/guidance/get-trips.mjs [http://localhost:4100]
import { writeFileSync } from 'node:fs';

const api = process.argv[2] ?? 'http://localhost:4100';
// Not the trips of the first outing. All three lines, all three change stations.
const TRIPS = [
  ['Miyapur', [78.37523, 17.49835], 'HITEC City', [78.38134, 17.45121]],
  ['Nagole', [78.56102, 17.39257], 'Musheerabad', [78.49771, 17.42007]],
  ['Dilsukh Nagar', [78.52759, 17.37035], 'Chikkadpally', [78.4931, 17.40256]],
  ['RTC Cross Roads', [78.499, 17.40883], 'Tarnaka', [78.52821, 17.42964]],
];
const post = async (path, body) => {
  const res = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
};
const session = await post('/v1/map/session', { region: 'in-tg-hyderabad', exclude: ['G'] });
const out = [];
for (const [a, from, b, to] of TRIPS) {
  const r = await post('/v1/transit/plan', {
    sessionId: session.sessionId,
    from,
    to,
    time: { type: 'depart', at: '2026-12-21T11:00:00+05:30' },
    modes: ['metro'],
  });
  const it = r.itineraries.find(
    (x) => x.transfers === 1 && x.legs.every((l) => l.kind === 'walk' || l.way),
  );
  if (!it) throw new Error(`${a} to ${b}: no trip with one change`);
  const rides = it.legs.filter((l) => l.kind === 'ride');
  console.log(
    rides
      .map((l) => `${l.line.name} ${l.from.name} -> ${l.to.name} pf ${l.from.platform}`)
      .join(' | '),
  );
  out.push({ name: `${a} to ${b}`, it });
}
writeFileSync(
  new URL('./trips.json', import.meta.url),
  JSON.stringify({
    attribution: 'Contains data provided by Hyderabad Metro Rail Ltd.',
    trips: out,
  }),
);
