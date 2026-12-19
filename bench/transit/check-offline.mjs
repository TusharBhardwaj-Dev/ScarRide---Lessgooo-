/**
 * Checks that the trains a phone finds without a connection are the ones the live planner
 * gives (ADR-008 §19). Plans 70 trips between random Hyderabad Metro stations at seven times,
 * then looks every answer up again in the timetable file phones save.
 *
 * Passes when every trip has the same trains, or reaches the end no later.
 *
 *   node bench/transit/check-offline.mjs [http://localhost:4100]
 */
import { nextTrips } from '../../packages/geo-core/dist/index.js';

const api = (process.argv[2] ?? 'http://localhost:4100').replace(/\/$/, '');
const region = 'in-tg-hyderabad';
const get = async (path) => {
  const r = await fetch(`${api}${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const post = async (path, body) => {
  const r = await fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

const { sessionId } = await post('/v1/map/session', { region });
const stations = (await get('/v1/transit/stations')).regions.find((r) => r.id === region).stations;
const offer = (await get('/v1/transit/timetables')).regions.find((r) => r.id === region);
const timetable = await get(`/packs/${offer.path}`);

// The coming Monday, Saturday and Sunday: the three kinds of service day.
const next = (weekday) => {
  const d = new Date(Date.now() + 86_400_000);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const times = [
  ...['06:20', '09:40', '18:15', '22:50'].map((t) => `${next(1)}T${t}`),
  `${next(6)}T12:05`,
  ...['07:10', '21:30'].map((t) => `${next(0)}T${t}`),
];

// The same stations every run.
let seed = 7;
const pick = () => {
  seed = (seed * 48_271) % 2_147_483_647;
  return stations[seed % stations.length];
};
const jobs = Array.from({ length: 70 }, (_, i) => {
  const from = pick();
  let to = pick();
  while (to === from) to = pick();
  return { from, to, at: `${times[i % times.length]}:00+05:30` };
});

const rides = (it) => it.legs.filter((l) => l.kind === 'ride');
const trains = (it) =>
  rides(it)
    .map(
      (r) =>
        `${r.line.name} to ${r.line.headsign}, platform ${r.from.platform}, ${r.departAt.value} to ${r.arriveAt.value}`,
    )
    .join(' | ');
const count = { trips: 0, withChange: 0, same: 0, noLater: 0 };
const worse = [];

async function check({ from, to, at }) {
  // A few streets away from each station, so that there is a walk at both ends.
  const { itineraries } = await post('/v1/transit/plan', {
    sessionId,
    from: [from.location[0] + 0.004, from.location[1] + 0.003],
    to: [to.location[0] - 0.003, to.location[1] + 0.004],
    time: { type: 'depart', at },
    modes: ['metro'],
  });
  for (const it of itineraries) {
    count.trips++;
    if (rides(it).length > 1) count.withChange++;
    const found = nextTrips(it, timetable, { afterMs: Date.parse(it.departAt), limit: 3 }) ?? [];
    const same = found.find((x) => trains(x) === trains(it));
    if (same?.departAt === it.departAt && same.arriveAt === it.arriveAt) count.same++;
    else if (found[0] && Date.parse(found[0].arriveAt) <= Date.parse(it.arriveAt)) count.noLater++;
    else worse.push([trains(it), found[0] ? trains(found[0]) : 'nothing found']);
  }
}
for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(check));

console.log(
  `${count.trips} trips, ${count.withChange} with a change: ${count.same} the same, ${count.noLater} different but no later, ${worse.length} worse`,
);
for (const [live, offline] of worse) console.log(`live    ${live}\noffline ${offline}`);
if (worse.length || count.trips === 0) process.exit(1);
