// Checks every npm package in pnpm-lock.yaml against the npm advisory list:
//   node infra/audit.mjs
// Sends only public package names and versions; our own packages are never named.
// Ends with code 1 if a high or critical advisory applies.
import { readFileSync } from 'node:fs';

const lock = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
const packages = lock.slice(lock.indexOf('\npackages:'), lock.indexOf('\nsnapshots:'));
const versions = {};
for (const m of packages.matchAll(/^ {2}'?((?:@[^/@\s]+\/)?[^@/\s']+)@(\d[^:'(\s]*)'?:/gm)) {
  const [, name, version] = m;
  if (name.startsWith('@scarride/')) continue;
  (versions[name] ??= []).push(version);
}
const res = await fetch('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(versions),
  signal: AbortSignal.timeout(30_000),
});
if (!res.ok) throw new Error(`The npm registry answered ${res.status}`);
const found = await res.json();
let bad = 0;
for (const [name, list] of Object.entries(found))
  for (const a of list) {
    if (['high', 'critical'].includes(a.severity)) bad += 1;
    console.log(`${a.severity}\t${name} ${versions[name].join(', ')}\t${a.title}\t${a.url}`);
  }
console.log(`${Object.keys(versions).length} packages checked, ${bad} high or critical`);
process.exitCode = bad ? 1 : 0;
