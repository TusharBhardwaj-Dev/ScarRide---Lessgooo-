#!/usr/bin/env node
/**
 * Route accuracy benchmark (Phase 3 acceptance test).
 * Compares Valhalla (our Profile O router) with a reference on bench/routes/test-set.yaml,
 * applies the tolerances fixed in docs/benchmarks/route-tolerance.md and writes a report.
 *
 *   node bench/run-route-bench.mjs                 # reference: OSRM on the same OSM data
 *   node bench/run-route-bench.mjs --google        # reference: Google Routes (owner's key, capped)
 *
 * Env: VALHALLA_URL (default http://localhost:8002), OSRM_URL (default http://localhost:5000),
 * GOOGLE_MAPS_SERVER_KEY (only with --google; never printed), BENCH_GOOGLE_MAX_CALLS (default 80).
 *
 * Google results are not stored: the report keeps only our own values and the relative
 * differences, so no Google content is cached (brief §6, Google Maps Platform terms).
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'packages/config/package.json'));
const { parse } = require('yaml');

const args = new Set(process.argv.slice(2));
const google = args.has('--google');

/**
 * How the last run ended, in bench/last-run.txt (git-ignored), so it can be checked
 * without looking at the terminal where the key was typed. Never contains the key.
 */
async function note(status) {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY ?? '';
  const safe = (t) => (key ? String(t).split(key).join('[key]') : String(t));
  writeFileSync(
    join(root, 'bench/last-run.txt'),
    [
      `time: ${new Date().toISOString()}`,
      `reference: ${google ? 'google' : 'osrm'}`,
      `google key set: ${key ? 'yes' : 'no'}`,
      `google calls made: ${googleCalls}`,
      `status: ${safe(status)}`,
      '',
    ].join('\n'),
  );
}
process.on('uncaughtException', async (e) => {
  await note(`crashed: ${e.message}`);
  console.error(e);
  process.exit(1);
});
const VALHALLA = process.env.VALHALLA_URL ?? 'http://localhost:8002';
const OSRM = process.env.OSRM_URL ?? 'http://localhost:5000';
const MAX_GOOGLE = Number(process.env.BENCH_GOOGLE_MAX_CALLS ?? 80);

const TOL = google
  ? { dist: 0.1, distShare: 0.9, distMedian: null, dur: 0.2, durShare: 0.8, toll: 0.9, p95: 500 }
  : { dist: 0.1, distShare: 0.9, distMedian: 0.05, dur: 0.25, durShare: 0.8, toll: 0.85, p95: 500 };

const { routes } = parse(readFileSync(join(root, 'bench/routes/test-set.yaml'), 'utf8'));

async function valhalla(r) {
  const t0 = performance.now();
  const res = await fetch(`${VALHALLA}/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: [
        // Same request as the app's adapter (apps/api/src/routing/valhalla.ts).
        { lon: r.from.at[0], lat: r.from.at[1], search_filter: { exclude_ferry: true } },
        { lon: r.to.at[0], lat: r.to.at[1], search_filter: { exclude_ferry: true } },
      ],
      costing: 'auto',
      costing_options: { auto: { use_ferry: 0 } },
      directions_options: { units: 'kilometers' },
      directions_type: 'none',
    }),
  });
  const ms = performance.now() - t0;
  if (!res.ok) return { ok: false, ms, error: `HTTP ${res.status}` };
  const j = await res.json();
  const s = j.trip.summary;
  return { ok: true, ms, distanceM: s.length * 1000, durationS: s.time, toll: !!s.has_toll };
}

async function osrm(r) {
  const coords = `${r.from.at[0]},${r.from.at[1]};${r.to.at[0]},${r.to.at[1]}`;
  const res = await fetch(`${OSRM}/route/v1/driving/${coords}?overview=false&steps=true`);
  if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
  const j = await res.json();
  const route = j.routes?.[0];
  if (j.code !== 'Ok' || !route) return { ok: false, error: j.code };
  const toll = route.legs.some((l) =>
    l.steps.some((s) => s.intersections?.some((i) => i.classes?.includes('toll'))),
  );
  return { ok: true, distanceM: route.distance, durationS: route.duration, toll };
}

let googleCalls = 0;
async function googleRoute(r) {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!key) throw new Error('GOOGLE_MAPS_SERVER_KEY is not set');
  if (googleCalls >= MAX_GOOGLE) return { ok: false, error: 'call cap reached' };
  googleCalls++;
  const wp = (p) => ({ location: { latLng: { longitude: p[0], latitude: p[1] } } });
  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask':
        'routes.distanceMeters,routes.staticDuration,routes.travelAdvisory.tollInfo',
    },
    body: JSON.stringify({
      origin: wp(r.from.at),
      destination: wp(r.to.at),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
      extraComputations: ['TOLLS'],
      regionCode: 'IN',
    }),
  });
  if (!res.ok) {
    // Google's error text (never includes the key), e.g. "Routes API has not been used...".
    const msg = (await res.json().catch(() => ({}))).error?.message ?? '';
    return { ok: false, error: `HTTP ${res.status} ${msg}`.trim() };
  }
  const route = (await res.json()).routes?.[0];
  if (!route) return { ok: false, error: 'no route' };
  return {
    ok: true,
    distanceM: route.distanceMeters,
    durationS: Number(String(route.staticDuration).replace('s', '')),
    toll: route.travelAdvisory?.tollInfo !== undefined,
  };
}

const rel = (a, b) => Math.abs(a - b) / b;
const pct = (x) => `${(x * 100).toFixed(1)} %`;
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN;
};

// Warm up (first request loads tiles from disk).
await valhalla(routes[0]).catch(() => {});

// Don't spend Google calls if our own engine isn't answering.
if (google) {
  const up = await fetch(`${VALHALLA}/status`).then(
    (r) => r.ok,
    () => false,
  );
  if (!up) {
    console.error(
      `Valhalla is not answering at ${VALHALLA}; start it first (docs/maps/routing-services.md).`,
    );
    await note(`stopped: Valhalla not answering at ${VALHALLA}`);
    process.exit(1);
  }
}

const rows = [];
await note('started');
for (const r of routes) {
  const [ours, ref] = await Promise.all([
    valhalla(r).catch((e) => ({ ok: false, error: e.message })),
    (google ? googleRoute(r) : osrm(r)).catch((e) => ({ ok: false, error: e.message })),
  ]);
  rows.push({ r, ours, ref });
  process.stdout.write(ours.ok && ref.ok ? '.' : 'x');
  // Stop after 3 Google failures in a row at the start (wrong key, API not enabled, cap).
  if (google && rows.length === 3 && rows.every((x) => !x.ref.ok)) {
    console.error(`\nGoogle refused the first 3 requests: ${rows[0]?.ref.error}`);
    console.error(
      'Nothing was written. Check the key, that the Routes API is enabled, and quotas.',
    );
    await note(`stopped: Google refused the first 3 requests: ${rows[0]?.ref.error}`);
    process.exit(1);
  }
}
process.stdout.write('\n');

const both = rows.filter((x) => x.ours.ok && x.ref.ok);
const dD = both.map((x) => rel(x.ours.distanceM, x.ref.distanceM));
const dT = both.map((x) => rel(x.ours.durationS, x.ref.durationS));
const tollAgree = both.filter((x) => x.ours.toll === x.ref.toll).length;
const lat = rows.filter((x) => x.ours.ms !== undefined).map((x) => x.ours.ms);

const checks = [
  [
    'Route found by both',
    `${both.length} / ${routes.length}`,
    `${routes.length} / ${routes.length}`,
    both.length === routes.length,
  ],
  [
    `Distance Δ ≤ ${pct(TOL.dist)}`,
    pct(dD.filter((d) => d <= TOL.dist).length / both.length),
    `≥ ${pct(TOL.distShare)}`,
    dD.filter((d) => d <= TOL.dist).length / both.length >= TOL.distShare,
  ],
  ...(TOL.distMedian === null
    ? []
    : [
        [
          'Median distance Δ',
          pct(quantile(dD, 0.5)),
          `≤ ${pct(TOL.distMedian)}`,
          quantile(dD, 0.5) <= TOL.distMedian,
        ],
      ]),
  [
    `Duration Δ ≤ ${pct(TOL.dur)}`,
    pct(dT.filter((d) => d <= TOL.dur).length / both.length),
    `≥ ${pct(TOL.durShare)}`,
    dT.filter((d) => d <= TOL.dur).length / both.length >= TOL.durShare,
  ],
  [
    'Toll-road answer agrees',
    pct(tollAgree / both.length),
    `≥ ${pct(TOL.toll)}`,
    tollAgree / both.length >= TOL.toll,
  ],
  [
    'Valhalla p95 latency',
    `${quantile(lat, 0.95).toFixed(0)} ms`,
    `≤ ${TOL.p95} ms`,
    quantile(lat, 0.95) <= TOL.p95,
  ],
];

const refName = google
  ? 'Google Routes (staticDuration, no traffic)'
  : 'OSRM car profile, same OSM data';
const byCity = {};
for (const x of both) {
  const c = (byCity[x.r.region] ??= { n: 0, d: [], t: [], s: [], toll: 0 });
  c.n++;
  c.d.push(rel(x.ours.distanceM, x.ref.distanceM));
  c.t.push(rel(x.ours.durationS, x.ref.durationS));
  // Signed: above 0 means our time is longer than the reference's (median only).
  c.s.push((x.ours.durationS - x.ref.durationS) / x.ref.durationS);
  if (x.ours.toll === x.ref.toll) c.toll++;
}

const km = (m) => (m / 1000).toFixed(1);
const min = (s) => (s / 60).toFixed(0);
const lines = [
  `# Route benchmark: Valhalla vs ${google ? 'Google' : 'OSRM'}`,
  '',
  `Run ${new Date().toISOString()} · ${routes.length} car routes in 4 cities · reference: ${refName}.`,
  'Tolerances were fixed before the first run: [route-tolerance.md](route-tolerance.md).',
  '',
  `**Result: ${checks.every((c) => c[3]) ? 'PASS' : 'FAIL'}**`,
  '',
  '| Check | Result | Required | Pass |',
  '|---|---|---|---|',
  ...checks.map(([a, b, c, ok]) => `| ${a} | ${b} | ${c} | ${ok ? 'yes' : '**no**'} |`),
  '',
  '## By city',
  '',
  '| City | Routes | Median distance Δ | Median duration Δ | Our times vs reference (median) | Toll answer agrees |',
  '|---|---|---|---|---|---|',
  ...Object.entries(byCity).map(([k, c]) => {
    const m = quantile(c.s, 0.5);
    const dir = `${pct(Math.abs(m))} ${m > 0 ? 'longer' : 'shorter'}`;
    return `| ${k} | ${c.n} | ${pct(quantile(c.d, 0.5))} | ${pct(quantile(c.t, 0.5))} | ${dir} | ${c.toll} / ${c.n} |`;
  }),
  '',
  '## Every route',
  '',
  google
    ? `| Route | From → To | Ours km | Ours min | Ours toll | Distance within ${pct(TOL.dist)} | Duration within ${pct(TOL.dur)} | Toll agrees |`
    : '| Route | From → To | Ours km | Ref km | Ours min | Ref min | Ours toll | Ref toll | Distance Δ | Duration Δ |',
  google ? '|---|---|---|---|---|---|---|---|' : '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map(({ r, ours, ref }) => {
    const name = `${r.from.name} → ${r.to.name}`;
    if (!ours.ok || !ref.ok)
      return `| ${r.id} | ${name} | ${ours.ok ? 'ok' : ours.error} | ${ref.ok ? 'ok' : ref.error} |`;
    const flag = (d, t) => (d > t ? ` **${pct(d)}**` : ` ${pct(d)}`);
    const dd = flag(rel(ours.distanceM, ref.distanceM), TOL.dist);
    const dt = flag(rel(ours.durationS, ref.durationS), TOL.dur);
    // Google rows keep only yes/no: an exact difference next to our value would let
    // anyone work out Google's figure, which we must not store.
    const within = (d, t) => (d <= t ? 'yes' : '**no**');
    return google
      ? `| ${r.id} | ${name} | ${km(ours.distanceM)} | ${min(ours.durationS)} | ${ours.toll ? 'yes' : 'no'} | ${within(rel(ours.distanceM, ref.distanceM), TOL.dist)} | ${within(rel(ours.durationS, ref.durationS), TOL.dur)} | ${ours.toll === ref.toll ? 'yes' : '**no**'} |`
      : `| ${r.id} | ${name} | ${km(ours.distanceM)} | ${km(ref.distanceM)} | ${min(ours.durationS)} | ${min(ref.durationS)} | ${ours.toll ? 'yes' : 'no'} | ${ref.toll ? 'yes' : 'no'} |${dd} |${dt} |`;
  }),
  '',
  google
    ? '_Google values are not stored. Per route only "within tolerance" is kept; differences appear only as medians over 20 routes._'
    : '',
];
const out = join(root, `docs/benchmarks/phase3-routes${google ? '-google' : ''}.md`);
writeFileSync(out, lines.join('\n'));
console.log(
  checks.map((c) => `${c[3] ? 'PASS' : 'FAIL'}  ${c[0]}: ${c[1]} (need ${c[2]})`).join('\n'),
);
console.log(`Report: ${out}`);
await note(`finished: ${checks.every((c) => c[3]) ? 'PASS' : 'FAIL'}, report ${out}`);
process.exitCode = checks.every((c) => c[3]) ? 0 : 1;
