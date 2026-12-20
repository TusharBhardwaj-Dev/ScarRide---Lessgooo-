// Load test without extra tools:
//   node infra/load/load.mjs [--url http://localhost:4100] [--visitors 10] [--seconds 30]
// Visitors follow each other without a pause, which is far harder than real people. Prints one
// line per kind of request and ends with code 1 above the target (95 of 100 within 800 ms) or
// when anything fails. Aim it only at your own server.
import { parseArgs } from 'node:util';
import { requestsFor, TRIPS } from './trips.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4100' },
    visitors: { type: 'string', default: '10' },
    seconds: { type: 'string', default: '30' },
  },
});
const TARGET_MS = 800;
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const at = `${tomorrow}T10:00:00+05:30`;
const end = Date.now() + Number(values.seconds) * 1000;
const times = new Map();
const faults = new Map();

async function ask(kind, path, body) {
  const from = performance.now();
  let status = 'no answer';
  let data = null;
  try {
    const res = await fetch(values.url + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    status = res.status;
    data = await res.json();
  } catch {
    // Counted below.
  }
  if (status === 200) times.set(kind, [...(times.get(kind) ?? []), performance.now() - from]);
  else faults.set(`${kind}: ${status}`, (faults.get(`${kind}: ${status}`) ?? 0) + 1);
  return data;
}

let visits = 0;
await Promise.all(
  Array.from({ length: Number(values.visitors) }, async (_, i) => {
    for (let n = i; Date.now() < end; n++) {
      const trip = TRIPS[n % TRIPS.length];
      const s = await ask('map session', '/v1/map/session', { region: trip.region });
      if (!s?.sessionId) continue;
      // Slightly different places each time, so nothing is answered from a cache.
      const shift = (p) => p.map((x) => x + (Math.random() - 0.5) * 0.004);
      const moved = { ...trip, from: shift(trip.from), to: shift(trip.to) };
      for (const r of requestsFor(moved, s.sessionId, at)) await ask(...r);
      visits += 1;
    }
  }),
);

const at95 = (list, p) => Math.round(list[Math.min(list.length - 1, Math.floor(list.length * p))]);
let ok = faults.size === 0;
console.log(`${values.visitors} visitors at once, ${values.seconds} s, ${visits} visits`);
console.log('kind              requests    half within    95 of 100 within    slowest');
for (const [kind, raw] of times) {
  const list = raw.sort((a, b) => a - b);
  const p95 = at95(list, 0.95);
  if (p95 > TARGET_MS) ok = false;
  const cells = [at95(list, 0.5), p95, Math.round(list.at(-1))].map((x) => `${x} ms`);
  console.log(
    `${kind.padEnd(18)}${String(list.length).padEnd(12)}${cells[0].padEnd(15)}${cells[1].padEnd(20)}${cells[2]}`,
  );
}
for (const [k, n] of faults) console.log(`FAILED ${k}: ${n}`);
console.log(ok ? 'PASSED' : `ABOVE TARGET (${TARGET_MS} ms) OR FAILED`);
process.exitCode = ok ? 0 : 1;
