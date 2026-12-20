import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  agreementFor,
  findRepoRoot,
  loadAccuracy,
  loadAgreements,
  loadFlags,
  loadKits,
  loadPartners,
  loadRegions,
  type Agreement,
  type Flags,
} from '@scarride/config';
import type { LngLat } from '@scarride/geo-core';
import { PARTNER_CLASSES, runConformance, type Fetch } from '@scarride/provider-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminService } from './admin/admin.service.js';
import { StateStore } from './admin/state.js';
import { createApp } from './bootstrap.js';
import { DEMO_ORG_KEY } from './orgs/demo-org.js';
import type { CommuteResult } from './orgs/org.service.js';
import { HttpCabPartner } from './partners/http-cab.js';
import { SANDBOX_KEY } from './partners/sandbox.js';
import { UsageMeter } from './usage.js';

const root = findRepoRoot();
const { regions } = loadRegions(root);
const agreements = loadAgreements(regions, root);
const ADMIN = { 'x-admin-token': 'test-admin-token' };
const dir = mkdtempSync(join(tmpdir(), 'scarride-state-'));

const start = async (mode: 'live' | 'demo', state?: string) => {
  const app = await createApp({
    NODE_ENV: 'test',
    APP_MODE: mode,
    DEPLOY_ENV: 'test',
    ADMIN_TOKEN: 'test-admin-token',
    ...(state ? { SCARRIDE_STATE_DIR: state } : {}),
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
};
let demo: NestFastifyApplication;
let live: NestFastifyApplication;
let n = 0;
const address = () => `10.9.${Math.floor(++n / 250)}.${n % 250}`;
const post = (app: NestFastifyApplication, url: string, payload: object, headers = {}) =>
  app.inject({ method: 'POST', url, payload, headers, remoteAddress: address() });
const get = (app: NestFastifyApplication, url: string, headers = {}) =>
  app.inject({ method: 'GET', url, headers, remoteAddress: address() });

beforeAll(async () => {
  [demo, live] = await Promise.all([start('demo', dir), start('live')]);
});
afterAll(async () => {
  await Promise.all([demo.close(), live.close()]);
  rmSync(dir, { recursive: true, force: true });
});

/** Calls to the sandbox go straight into the app, without a network. */
const inApp: Fetch = async (url, init) => {
  const r = await demo.inject({
    method: init.method as 'GET' | 'POST',
    url: new URL(url).pathname,
    headers: Object.fromEntries(new Headers(init.headers)),
    ...(init.body ? { payload: init.body as string } : {}),
    remoteAddress: address(),
  });
  return new Response(r.body, { status: r.statusCode });
};
const sandbox = (cls: string) => ({
  baseUrl: `http://localhost/partner-sandbox/${cls}`,
  key: SANDBOX_KEY,
});

describe('the partner sandbox', () => {
  it.each(PARTNER_CLASSES)('passes the conformance suite for %s', async (cls) => {
    const r = await runConformance(cls, sandbox(cls), { fetch: inApp });
    expect(r.checks.filter((c) => c.result !== 'pass')).toEqual([]);
    expect(r.passed).toBe(true);
    expect(r.name).toContain('simulated');
  });

  it('feeds the cab adapter in Demo, and is refused as a source in Live', async () => {
    const trip = {
      from: [77.1905, 28.6514] as LngLat,
      to: [77.2295, 28.6129] as LngLat,
      at: '2026-12-21T10:00:00+05:30',
      distanceM: 6900,
      durationSec: 1260,
    };
    const calls: boolean[] = [];
    const onCall = (ok: boolean) => void calls.push(ok);
    const opts = { fetch: inApp, onCall };
    const quotes = await new HttpCabPartner('p', sandbox('cab'), 'demo', opts).quotes(trip);
    expect(quotes.length).toBeGreaterThan(0);
    for (const q of quotes) expect(q.fare.provenance).toBe('demo');
    const real = new HttpCabPartner('p', sandbox('cab'), 'live', opts);
    await expect(real.quotes(trip)).rejects.toThrow(/sandbox service, refused/);
    expect(calls).toEqual([true, false]);
    const sea = { ...trip, from: [72, 8] as LngLat, to: [72.1, 8] as LngLat };
    expect(await new HttpCabPartner('p', sandbox('cab'), 'demo', opts).quotes(sea)).toEqual([]);
  });
});

describe('capability flags', () => {
  const change = (app: NestFastifyApplication, payload: object) =>
    post(app, '/v1/admin/flags', payload, ADMIN);
  const flag = { capability: 'trains', region: 'in-dl-delhi', reason: 'Checking the switch' };

  it('need an admin and a reason', async () => {
    expect((await post(demo, '/v1/admin/flags', { ...flag, mode: 'off' })).statusCode).toBe(404);
    expect((await change(demo, { ...flag, mode: 'off', reason: 'x' })).statusCode).toBe(400);
  });

  it('never go live for a partner capability without an agreement', async () => {
    for (const app of [demo, live]) {
      const r = await change(app, { ...flag, mode: 'live' });
      expect(r.statusCode).toBe(409);
      expect(r.json()).toMatchObject({ code: 'needs-agreement' });
    }
    const r = await change(live, { ...flag, mode: 'demo' });
    expect(r.json()).toMatchObject({ code: 'demo-only' });
  });

  it('take effect at once, for one city only, and are written down', async () => {
    const alerts = async (region: string) => {
      const r = await get(demo, '/v1/meta');
      expect(r.statusCode).toBe(200);
      const snap = (await get(demo, '/v1/admin/console', ADMIN)).json<{
        capabilities: {
          capability: string;
          effective: string;
          regions: { id: string; effective: string }[];
        }[];
      }>();
      const c = snap.capabilities.find((x) => x.capability === 'trains');
      return c?.regions.find((x) => x.id === region)?.effective ?? c?.effective;
    };
    const before = await alerts('in-dl-delhi');
    expect((await change(demo, { ...flag, mode: 'off' })).statusCode).toBe(200);
    expect(await alerts('in-dl-delhi')).toBe('off');
    expect(await alerts('in-up-noida')).toBe(before);
    await change(demo, { ...flag, mode: null });
    expect(await alerts('in-dl-delhi')).toBe(before);
    const { audit } = (await get(demo, '/v1/admin/console', ADMIN)).json<{
      audit: { intact: boolean; entries: { detail: string; reason: string }[] };
    }>();
    expect(audit.intact).toBe(true);
    expect(audit.entries[0]?.detail).toContain('trains, in-dl-delhi: off → as in the file');
    expect(audit.entries[0]?.reason).toBe(flag.reason);
  });

  it('survive a restart, and are dropped when their agreement has ended', () => {
    const where = mkdtempSync(join(tmpdir(), 'scarride-flags-'));
    const day = Date.parse('2027-01-10T06:00:00Z');
    const deal: Agreement = {
      id: 'x',
      provider: 'X',
      use: 'x',
      status: 'signed',
      terms: 'x',
      capabilities: ['cabQuotes'],
      regions: ['in-dl-delhi'],
      expires: '2027-01-31',
      owner: 'x',
    };
    const run = (now: number): [AdminService, Flags] => {
      const flags = loadFlags(root);
      const state = new StateStore(where);
      const deps = { flags, appMode: 'live' as const, regions, agreements: [deal], state };
      return [new AdminService({ ...deps, now: () => now }), flags];
    };
    const set = { capability: 'cabQuotes', region: 'in-dl-delhi', mode: 'live' } as const;
    run(day)[0].setFlag(set, 'Agreement signed');
    const [again, flags] = run(day);
    expect(flags.regions['in-dl-delhi']?.cabQuotes).toBe('live');
    expect(again.snapshot().agreements[0]?.warning).toBe('soon');
    const [late, after] = run(Date.parse('2027-02-01T06:00:00Z'));
    expect(after.regions['in-dl-delhi']?.cabQuotes).not.toBe('live');
    expect(late.ignored).toHaveLength(1);
    expect(() => {
      again.setFlag({ ...set, region: 'in-up-noida' }, 'Another city');
    }).toThrow(/agreement/);
    rmSync(where, { recursive: true, force: true });
  });

  it('show when the audit log was changed by hand', () => {
    const where = mkdtempSync(join(tmpdir(), 'scarride-audit-'));
    const state = new StateStore(where);
    const deps = { flags: loadFlags(root), appMode: 'demo' as const, regions, agreements, state };
    const admin = new AdminService(deps);
    for (const x of ['a', 'b', 'c']) admin.record('test', x, 'because');
    expect(admin.audit()).toMatchObject({ intact: true, entries: [{ detail: 'c' }, {}, {}] });
    const file = join(where, 'audit.jsonl');
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace('"detail":"b"', '"detail":"z"'));
    expect(admin.audit().intact).toBe(false);
    writeFileSync(file, text.split('\n').slice(1).join('\n'));
    expect(admin.audit().intact).toBe(false);
    rmSync(where, { recursive: true, force: true });
  });
});

describe('the Demo switch', () => {
  it('closes the demonstration for riders, not for admins', async () => {
    const set = (open: boolean) =>
      post(demo, '/v1/admin/demo', { open, reason: 'Between two shows' }, ADMIN);
    expect((await set(false)).statusCode).toBe(200);
    const r = await post(demo, '/v1/map/session', { region: 'in-dl-delhi' });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ code: 'demo-off' });
    expect((await get(demo, '/v1/meta')).json()).toMatchObject({ open: false });
    expect((await get(demo, '/health')).statusCode).toBe(200);
    await set(true);
    const back = await post(demo, '/v1/map/session', { region: 'in-dl-delhi' });
    expect(back.statusCode).toBe(200);
  });
  it('cannot turn a Live server into a Demo one', async () => {
    const r = await post(live, '/v1/admin/demo', { open: true, reason: 'Trying it' }, ADMIN);
    expect(r.statusCode).toBe(409);
    expect((await post(live, '/v1/demo/reset', {})).statusCode).toBe(404);
  });
});

describe('organizations', () => {
  const KEY = { 'x-org-key': DEMO_ORG_KEY };
  const home: LngLat = [77.1905, 28.6514];
  const session = async (app: NestFastifyApplication) =>
    (await post(app, '/v1/map/session', { region: 'in-dl-delhi' })).json<{ sessionId: string }>()
      .sessionId;

  it('exist as a demonstration only in Demo mode', async () => {
    expect((await get(live, '/v1/orgs/DEMOCAMPUS')).statusCode).toBe(404);
    const r = await get(demo, '/v1/orgs/democampus');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ demo: true });
    expect(r.body).not.toContain('people');
    expect(r.body).not.toContain('keyHash');
  });

  it('plan a commute by shuttle and by public transport, in time for the shift', async () => {
    const ask = { sessionId: await session(demo), home, shiftId: 'day', date: '2026-12-21' };
    const to = (
      await post(demo, '/v1/orgs/DEMOCAMPUS/commute', { ...ask, direction: 'to' })
    ).json<CommuteResult>();
    expect(to.mode).toBe('demo');
    expect(to.options.map((o) => o.kind)).toEqual(expect.arrayContaining(['shuttle', 'transit']));
    const limit = Date.parse('2026-12-21T09:25:00+05:30');
    for (const o of to.options) {
      expect(Date.parse(o.arriveAt)).toBeLessThanOrEqual(limit);
      expect(Date.parse(o.leaveAt)).toBeLessThan(Date.parse(o.arriveAt));
    }
    // "Arrive by" means the last way that is in time, not one that leaves hours early.
    for (const o of to.options.filter((x) => x.kind === 'transit'))
      expect(limit - Date.parse(o.arriveAt)).toBeLessThan(20 * 60_000);
    const from = (
      await post(demo, '/v1/orgs/DEMOCAMPUS/commute', { ...ask, direction: 'from' })
    ).json<CommuteResult>();
    const end = Date.parse('2026-12-21T17:30:00+05:30');
    for (const o of from.options) expect(Date.parse(o.leaveAt)).toBeGreaterThanOrEqual(end);
  });

  it('refuse a home in another city', async () => {
    const r = await post(demo, '/v1/orgs/DEMOCAMPUS/commute', {
      sessionId: await session(demo),
      home: [78.4867, 17.385],
      shiftId: 'day',
      direction: 'to',
      date: '2026-12-21',
    });
    expect(r.statusCode).toBe(422);
  });

  it('open their dashboard only with the key, and only so many wrong tries', async () => {
    const url = '/v1/orgs/DEMOCAMPUS/dashboard';
    const r = await get(demo, url, KEY);
    expect(r.json()).toMatchObject({ report: { stagger: { shiftId: 'day' } } });
    expect(r.body).not.toContain('keyHash');
    const tries = [];
    for (let i = 0; i < 12; i++)
      tries.push(
        (
          await demo.inject({
            method: 'GET',
            url,
            headers: { 'x-org-key': `guess-${i}` },
            remoteAddress: '10.8.0.1',
          })
        ).statusCode,
      );
    expect(tries.filter((s) => s === 404)).toHaveLength(10);
    expect(tries.at(-1)).toBe(429);
  });

  it('are made by an admin, publish a schedule, and lose it when removed', async () => {
    const gate = { name: 'Gate', at: [77.2, 28.6] };
    const made = await post(
      live,
      '/v1/admin/orgs',
      { name: 'Test College', region: 'in-dl-delhi', gate },
      ADMIN,
    );
    const { code, key } = made.json<{ code: string; key: string }>();
    const far = { name: 'X', region: 'in-dl-delhi', gate: { name: 'G', at: [72.8, 19] } };
    expect((await post(live, '/v1/admin/orgs', far, ADMIN)).statusCode).toBe(422);
    const schedule = (times: string[]) => ({
      gate,
      shifts: [{ id: 'day', name: 'Day', start: '09:00', end: '17:00', people: 50 }],
      shuttles: [
        {
          id: 's',
          name: 'S',
          seats: 20,
          days: [1],
          stops: [{ name: 'A', at: [77.19, 28.65] }, gate],
          trips: [{ direction: 'to', times }],
        },
      ],
    });
    const url = `/v1/orgs/${code}/schedule`;
    const headers = { 'x-org-key': key };
    const bad = await post(live, url, schedule(['08:30', '08:10']), headers);
    expect(bad.json()).toMatchObject({ problems: [{ where: 'S', problem: 'times-order' }] });
    const good = schedule(['08:10', '08:30']);
    expect((await post(live, url, good, { 'x-org-key': 'no' })).statusCode).toBe(404);
    const ok = await post(live, url, good, headers);
    expect(ok.json()).toMatchObject({ report: { shifts: [{ seats: 20, short: 30 }] } });
    expect((await get(live, `/v1/orgs/${code}`)).statusCode).toBe(200);
    await post(live, `/v1/admin/orgs/${code}/remove`, {}, ADMIN);
    expect((await get(live, `/v1/orgs/${code}`)).statusCode).toBe(404);
  });
});

describe('usage counts', () => {
  it('say how often, never who', async () => {
    const r = await get(demo, '/v1/admin/usage', ADMIN);
    const { appMode, days } = r.json<{
      appMode: string;
      days: { requests: Record<string, { ok: number }>; cities: Record<string, number> }[];
    }>();
    expect(appMode).toBe('demo');
    expect(days[0]?.requests['POST /v1/map/session']?.ok).toBeGreaterThan(0);
    expect(days[0]?.cities['in-dl-delhi']).toBeGreaterThan(0);
    expect(r.body).not.toMatch(/10\.9\.|DEMOCAMPUS|admin/);
    expect((await get(demo, '/v1/admin/usage')).statusCode).toBe(404);
  });
});

describe('insights for partners and cities', () => {
  it('leave out small groups and say over which days they count', () => {
    let now = Date.parse('2026-12-01T06:00:00Z');
    const meter = new UsageMeter(new StateStore(), () => now);
    for (let i = 0; i < 12; i++) {
      now += 86_400_000;
      meter.city('in-dl-delhi');
      if (i < 9) meter.city('in-up-noida');
    }
    expect(meter.insights()).toMatchObject({
      from: '2026-12-02',
      to: '2026-12-13',
      mapsOpenedByCity: { 'in-dl-delhi': 12 },
    });
    expect(meter.insights().mapsOpenedByCity).not.toHaveProperty('in-up-noida');
  });
});

describe('the files behind it', () => {
  it('have no partner yet, and no agreement for what only partners can give', () => {
    expect(loadPartners(regions, agreements, root)).toEqual([]);
    for (const c of ['cabQuotes', 'ticketing', 'trains', 'liveDelays', 'traffic'] as const)
      expect(agreementFor(agreements, c, 'in-dl-delhi', '2026-12-20'), c).toBeUndefined();
  });
  it('give every kit an official source, and every accuracy figure a report that exists', () => {
    const kits = loadKits(regions, root);
    expect(new Set(kits.map((k) => k.kind)).size).toBe(3);
    for (const c of loadAccuracy(root))
      if (c.how !== 'none')
        expect(readFileSync(join(root, c.report), 'utf8')).toContain(c.result.split(' ')[0]);
  });
});
