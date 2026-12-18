#!/usr/bin/env node
/**
 * Route-choice tuning (docs/benchmarks/route-choice-tuning.md).
 * Uses only our own Valhalla: for each candidate use_distance, compares the chosen
 * route with Valhalla's shortest route and with the current default. No Google data.
 *
 *   node bench/tune-route-choice.mjs
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'packages/config/package.json'));
const { parse } = require('yaml');
const VALHALLA = process.env.VALHALLA_URL ?? 'http://localhost:8002';
const CANDIDATES = [0, 0.1, 0.2, 0.3, 0.4, 0.5];
const RULE = { p90Detour: 0.15, medianTimeChange: 0.02 };

const { routes } = parse(readFileSync(join(root, 'bench/routes/tuning-set.yaml'), 'utf8'));

async function route(r, options) {
  const res = await fetch(`${VALHALLA}/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: [r.from.at, r.to.at].map(([lon, lat]) => ({
        lon,
        lat,
        search_filter: { exclude_ferry: true },
      })),
      costing: 'auto',
      costing_options: { auto: { use_ferry: 0, ...options } },
      directions_type: 'none',
    }),
  });
  if (!res.ok) throw new Error(`${r.id}: HTTP ${res.status}`);
  const s = (await res.json()).trip.summary;
  return { km: s.length, min: s.time / 60 };
}

const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} %`;

const shortest = [];
const results = Object.fromEntries(CANDIDATES.map((c) => [c, []]));
for (const r of routes) {
  shortest.push(await route(r, { shortest: true }));
  for (const c of CANDIDATES) results[c].push(await route(r, { use_distance: c }));
}

const rows = CANDIDATES.map((c) => {
  const detour = results[c].map((x, i) => x.km / (shortest[i]?.km ?? x.km) - 1);
  const timeChange = results[c].map((x, i) => x.min / (results[0][i]?.min ?? x.min) - 1);
  const km = results[c].reduce((a, x) => a + x.km, 0);
  const min = results[c].reduce((a, x) => a + x.min, 0);
  const ok = q(detour, 0.9) <= RULE.p90Detour && q(timeChange, 0.5) <= RULE.medianTimeChange;
  return { c, detour, timeChange, km, min, ok };
});
const chosen = rows.find((r) => r.ok);

const lines = [
  '# Route choice tuning: result',
  '',
  `Run ${new Date().toISOString()} · ${routes.length} tuning routes · our Valhalla only · rule: [route-choice-tuning.md](route-choice-tuning.md).`,
  '',
  `**Chosen: use_distance = ${chosen ? chosen.c : '0 (no candidate met the rule)'}**`,
  '',
  '| use_distance | Median detour vs shortest | 90th-pct detour | Median time change vs current | Total km | Total min | Meets rule |',
  '|---|---|---|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| ${r.c} | ${pct(q(r.detour, 0.5))} | ${pct(q(r.detour, 0.9))} | ${pct(q(r.timeChange, 0.5))} | ${r.km.toFixed(0)} | ${r.min.toFixed(0)} | ${r.ok ? 'yes' : 'no'} |`,
  ),
  '',
  '## Largest detours with the current setting (0)',
  '',
  '| Route | Current km / min | Shortest km / min | Chosen setting km / min |',
  '|---|---|---|---|',
  ...routes
    .map((r, i) => ({ r, i, d: (results[0][i]?.km ?? 0) / (shortest[i]?.km ?? 1) - 1 }))
    .sort((a, b) => b.d - a.d)
    .slice(0, 8)
    .map(({ r, i }) => {
      const f = (x) => (x ? `${x.km.toFixed(1)} / ${x.min.toFixed(0)}` : '');
      return `| ${r.from.name} → ${r.to.name} | ${f(results[0][i])} | ${f(shortest[i])} | ${f(results[chosen?.c ?? 0][i])} |`;
    }),
  '',
];
const out = join(root, 'docs/benchmarks/route-choice-tuning-result.md');
writeFileSync(out, lines.join('\n'));
console.log(lines.slice(4, 6 + rows.length + 2).join('\n'));
