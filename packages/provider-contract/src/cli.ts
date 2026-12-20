#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { PARTNER_CLASSES, type PartnerClass } from './schemas.js';
import { runConformance } from './suite.js';

/**
 * node packages/provider-contract/dist/cli.js --class cab --url https://sandbox.example
 * The key comes from PARTNER_KEY, so that it doesn't end up in the shell's history.
 */
const { values } = parseArgs({
  options: {
    class: { type: 'string' },
    url: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    json: { type: 'boolean', default: false },
  },
});
const cls = PARTNER_CLASSES.find((c) => c === values.class) as PartnerClass | undefined;
const key = process.env.PARTNER_KEY;
if (!cls || !values.url || !key) {
  console.error(
    `Usage: PARTNER_KEY=… scarride-conformance --class ${PARTNER_CLASSES.join('|')} --url <sandbox> [--from lng,lat --to lng,lat] [--json]`,
  );
  process.exit(2);
}
const point = (s: string | undefined) => {
  const [lng, lat] = (s ?? '').split(',').map(Number);
  return lng !== undefined && lat !== undefined && Number.isFinite(lng + lat)
    ? ([lng, lat] as [number, number])
    : undefined;
};
const [from, to] = [point(values.from), point(values.to)];
const report = await runConformance(
  cls,
  { baseUrl: values.url, key },
  { ...(from ? { from } : {}), ...(to ? { to } : {}) },
);
if (values.json) console.log(JSON.stringify(report, null, 2));
else {
  const mark = { pass: 'PASS', fail: 'FAIL', skipped: 'SKIP' };
  for (const c of report.checks)
    console.log(`${mark[c.result]}  ${c.title}${c.detail ? ` (${c.detail})` : ''}`);
  console.log(`\n${report.name ?? values.url}: ${report.passed ? 'PASSED' : 'NOT PASSED'}`);
}
// Not process.exit(): on Windows that crashes while connections are still closing.
process.exitCode = report.passed ? 0 : 1;
