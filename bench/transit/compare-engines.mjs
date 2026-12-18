#!/usr/bin/env node
/**
 * Times OpenTripPlanner and MOTIS on the same trips, engine only (no ScarRide API).
 *
 *   node bench/transit/compare-engines.mjs in-dl-ncr <label> [otpUrl] [motisUrl]
 *
 * Uses the trips recorded by run-transit.mjs (checks.speed.sample). Every engine gets one
 * untimed warm-up pass, then two timed passes. Pass '-' to leave an engine out.
 * Adds the figures to bench/transit/<region>-engines.json under <label>.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [region, label, otpUrl = 'http://localhost:8082', motisUrl = 'http://localhost:8083'] =
  process.argv.slice(2);
if (!region || !label) {
  console.error('usage: compare-engines.mjs <region> <label> [otpUrl|-] [motisUrl|-]');
  process.exit(2);
}
const { sample } = JSON.parse(readFileSync(join(here, `${region}-result.json`), 'utf8')).checks
  .speed;
const { OtpTransitProvider } = await import('../../apps/api/dist/transit/otp.js');

const { MotisTransitProvider } = await import('../../apps/api/dist/transit/motis.js');
const feeds = { sources: [], faresInFeed: {} };
const ask = (provider) => async (s) =>
  (
    await provider.plan({
      from: s.from,
      to: s.to,
      time: { type: 'depart', at: s.at },
      modes: ['metro', 'bus', 'rail'],
      limit: 5,
    })
  ).itineraries.length;
const engines = {
  otp: ask(new OtpTransitProvider({ url: otpUrl, ...feeds })),
  motis: ask(new MotisTransitProvider({ url: motisUrl, ...feeds })),
};
if (otpUrl === '-') delete engines.otp;
if (motisUrl === '-') delete engines.motis;

const pct = (xs, p) => Math.round(xs[Math.ceil(p * xs.length) - 1]);
const out = {};
for (const [name, run] of Object.entries(engines)) {
  const passes = [];
  const options = [];
  let errors = 0;
  for (let pass = 0; pass < 3; pass++) {
    const ms = [];
    for (const [i, s] of sample.entries()) {
      const t = performance.now();
      try {
        options[i] = await run(s);
      } catch {
        options[i] = null;
        if (pass > 0) errors++;
      }
      ms.push(performance.now() - t);
    }
    ms.sort((a, b) => a - b);
    if (pass > 0)
      passes.push({ p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: Math.round(ms.at(-1)) });
  }
  out[name] = {
    trips: sample.length,
    withOptions: options.filter((n) => n > 0).length,
    errors,
    passes,
    noOptions: sample.flatMap((s, i) => (options[i] ? [] : [{ from: s.from, to: s.to, at: s.at }])),
  };
  console.log(
    name,
    `${out[name].withOptions}/${sample.length} with options, ${errors} errors`,
    passes,
  );
}
const file = join(here, `${region}-engines.json`);
const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
all[label] = { ranOn: new Date().toISOString(), ...out };
writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
