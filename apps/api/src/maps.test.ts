import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createApp } from './bootstrap.js';

/** A temp packs folder with a small stand-in basemap, so tests do not need the real 49 MB pack. */
function tempPacks(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sr-packs-'));
  mkdirSync(join(dir, 'in-dl-ncr', '2026.12.1'), { recursive: true });
  const fake = Buffer.alloc(4096, 0);
  fake.write('PMTiles', 0, 'ascii');
  writeFileSync(join(dir, 'in-dl-ncr', '2026.12.1', 'basemap.pmtiles'), fake);
  // Files that must never leave the server (operator data, manifests).
  mkdirSync(join(dir, 'in-dl-ncr', '2026.12.1', 'gtfs'), { recursive: true });
  writeFileSync(join(dir, 'in-dl-ncr', '2026.12.1', 'gtfs', 'dmrc.zip'), 'zip');
  writeFileSync(join(dir, 'in-dl-ncr', '2026.12.1', 'manifest.yaml'), 'id: x');
  return dir;
}

function tempBudgets(cap: number, perMinute = 100, healthPerMinute = 100): string {
  const file = join(mkdtempSync(join(tmpdir(), 'sr-budgets-')), 'budgets.yaml');
  writeFileSync(
    file,
    `thresholds: [50, 80, 100]\ncaps:\n  google:\n    dynamicMapLoads: ${cap}\nrateLimits:\n  mapSessionsPerMinutePerIp: ${perMinute}\n  mapHealthReportsPerMinutePerIp: ${healthPerMinute}\n`,
  );
  return file;
}

const ADMIN = { 'x-admin-token': 'test-admin-token' };
let app: NestFastifyApplication | undefined;

async function start(extra: Record<string, string> = {}) {
  app = await createApp({
    APP_MODE: 'live',
    DEPLOY_ENV: 'test',
    NODE_ENV: 'test',
    ADMIN_TOKEN: 'test-admin-token',
    SCARRIDE_PACKS_DIR: tempPacks(),
    SCARRIDE_BUDGETS_FILE: tempBudgets(0),
    ...extra,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

async function session(a: NestFastifyApplication, payload: Record<string, unknown> = {}) {
  const res = await a.inject({ method: 'POST', url: '/v1/map/session', payload });
  return {
    status: res.statusCode,
    body: res.json() as Record<string, unknown> & {
      profile: string | null;
      alternate: boolean;
      sessionId: string | null;
      skipped: { profile: string; reason: string }[];
      config: Record<string, string> | null;
    },
  };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('map sessions', () => {
  it('uses the open map when Google has no key, without an "alternate map" notice', async () => {
    const a = await start();
    const { body } = await session(a);
    expect(body.profile).toBe('O');
    expect(body.alternate).toBe(false);
    expect(body.skipped).toEqual([{ profile: 'G', reason: 'not-configured' }]);
    expect(body.config?.basemapUrl).toMatch(/\/packs\/in-dl-ncr\/2026\.12\.1\/basemap\.pmtiles$/);
  });

  it('serves the pack with range requests', async () => {
    const a = await start();
    const res = await a.inject({
      method: 'GET',
      url: '/packs/in-dl-ncr/2026.12.1/basemap.pmtiles',
      headers: { range: 'bytes=0-6' },
    });
    expect(res.statusCode).toBe(206);
    expect(res.body).toBe('PMTiles');
    expect(res.headers['content-range']).toBe('bytes 0-6/4096');
  });

  it('serves only map files from packs, never operator data or manifests', async () => {
    const a = await start();
    for (const url of [
      '/packs/in-dl-ncr/2026.12.1/gtfs/dmrc.zip',
      '/packs/in-dl-ncr/2026.12.1/manifest.yaml',
    ])
      expect((await a.inject({ method: 'GET', url })).statusCode, url).toBe(404);
  });

  it('does not let Google run when no cap is set, even with a key', async () => {
    const a = await start({ GOOGLE_MAPS_BROWSER_KEY: 'k' });
    const { body } = await session(a);
    expect(body.profile).toBe('O');
    expect(body.skipped).toEqual([{ profile: 'G', reason: 'budget' }]);
  });

  it('budget alert test: alerts at 50/80/100 % and fails over to the open map at the cap', async () => {
    const a = await start({ GOOGLE_MAPS_BROWSER_KEY: 'k', SCARRIDE_BUDGETS_FILE: tempBudgets(4) });
    const profiles: (string | null)[] = [];
    for (let i = 0; i < 5; i++) profiles.push((await session(a)).body.profile);
    expect(profiles).toEqual(['G', 'G', 'G', 'G', 'O']);
    const last = await session(a);
    expect(last.body.alternate).toBe(true);
    expect(last.body.skipped).toEqual([{ profile: 'G', reason: 'budget' }]);
    const admin = (
      await a.inject({ method: 'GET', url: '/v1/admin/maps', headers: ADMIN })
    ).json() as {
      alerts: { threshold: number }[];
      budgets: { used: number; cap: number; exhausted: boolean }[];
    };
    expect(admin.alerts.map((x) => x.threshold)).toEqual([50, 80, 100]);
    expect(admin.budgets[0]).toMatchObject({ used: 4, cap: 4, exhausted: true });
  });

  it('a preview does not count against the budget', async () => {
    const a = await start({ GOOGLE_MAPS_BROWSER_KEY: 'k', SCARRIDE_BUDGETS_FILE: tempBudgets(1) });
    for (let i = 0; i < 3; i++) {
      const p = await session(a, { preview: true });
      expect(p.body.profile).toBe('G');
      expect(p.body.sessionId).toBeNull();
      expect(p.body.config).toBeNull();
    }
    expect((await session(a)).body.profile).toBe('G');
  });

  it('killing a provider triggers failover, and the change is audit-logged', async () => {
    const a = await start({
      GOOGLE_MAPS_BROWSER_KEY: 'k',
      SCARRIDE_BUDGETS_FILE: tempBudgets(100),
    });
    expect((await session(a)).body.profile).toBe('G');
    await a.inject({
      method: 'POST',
      url: '/v1/admin/maps/profiles/G',
      headers: ADMIN,
      payload: { enabled: false },
    });
    const after = await session(a);
    expect(after.body).toMatchObject({
      profile: 'O',
      alternate: true,
      skipped: [{ profile: 'G', reason: 'switched-off' }],
    });

    await a.inject({
      method: 'POST',
      url: '/v1/admin/maps/profiles/O',
      headers: ADMIN,
      payload: { enabled: false },
    });
    expect((await session(a)).body.profile).toBeNull();

    const snap = (
      await a.inject({ method: 'GET', url: '/v1/admin/maps', headers: ADMIN })
    ).json() as { audit: { action: string; detail: string }[] };
    expect(snap.audit.map((e) => `${e.action} ${e.detail}`)).toEqual([
      'profile-off G by admin',
      'profile-off O by admin',
    ]);
  });

  it('browser failure reports open the circuit breaker and move users to the open map', async () => {
    const a = await start({
      GOOGLE_MAPS_BROWSER_KEY: 'k',
      SCARRIDE_BUDGETS_FILE: tempBudgets(100),
    });
    for (let i = 0; i < 3; i++) {
      const s = await session(a);
      expect(s.body.profile).toBe('G');
      const r = await a.inject({
        method: 'POST',
        url: '/v1/map/health',
        payload: { sessionId: s.body.sessionId, ok: false, reason: 'script-load' },
      });
      expect(r.statusCode).toBe(202);
    }
    expect((await session(a)).body).toMatchObject({
      profile: 'O',
      alternate: true,
      skipped: [{ profile: 'G', reason: 'outage' }],
    });
  });

  it('a browser can exclude a profile that failed for it', async () => {
    const a = await start({
      GOOGLE_MAPS_BROWSER_KEY: 'k',
      SCARRIDE_BUDGETS_FILE: tempBudgets(100),
    });
    expect((await session(a, { exclude: ['G'] })).body).toMatchObject({
      profile: 'O',
      alternate: true,
    });
  });

  it('counts one health report per session and keeps the session for planning', async () => {
    const a = await start();
    const { sessionId } = (await session(a)).body as { sessionId: string };
    const report = () =>
      a.inject({ method: 'POST', url: '/v1/map/health', payload: { sessionId, ok: true } });
    expect((await report()).json()).toEqual({ result: 'accepted' });
    expect((await report()).json()).toEqual({ result: 'unknown-session' });
  });

  it('serves the Google stand-in at Google paths (test deployments only)', async () => {
    const a = await start();
    const places = await a.inject({
      method: 'POST',
      url: '/test-fixtures/google/v1/places:autocomplete',
      payload: { input: 'x' },
    });
    expect(places.statusCode).toBe(200);
    expect(places.json()).toHaveProperty('suggestions');
    const at = (latitude: number, longitude: number) => ({
      location: { latLng: { latitude, longitude } },
    });
    const routes = await a.inject({
      method: 'POST',
      url: '/test-fixtures/google/directions/v2:computeRoutes',
      payload: { origin: at(28.6, 77.2), destination: at(28.63, 77.22), travelMode: 'DRIVE' },
    });
    expect(routes.statusCode).toBe(200);
    expect(routes.json()).toHaveProperty('routes');
  });

  it('ignores health reports for sessions it never issued', async () => {
    const a = await start();
    const r = await a.inject({
      method: 'POST',
      url: '/v1/map/health',
      payload: { sessionId: '00000000-0000-4000-8000-000000000000', ok: false },
    });
    expect(r.json()).toEqual({ result: 'unknown-session' });
  });

  it('drops health reports over the limit without counting them', async () => {
    const a = await start({
      GOOGLE_MAPS_BROWSER_KEY: 'k',
      SCARRIDE_BUDGETS_FILE: tempBudgets(100, 100, 2),
    });
    const results: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = await session(a);
      const r = await a.inject({
        method: 'POST',
        url: '/v1/map/health',
        payload: { sessionId: s.body.sessionId, ok: false, reason: 'script-load' },
      });
      expect(r.statusCode).toBe(202);
      results.push(r.json().result);
    }
    expect(results.at(-1)).toBe('rate-limited');
    // Only two failures counted, below the breaker threshold of three: Google still serves.
    expect((await session(a)).body.profile).toBe('G');
  });

  it('rate-limits map sessions per IP', async () => {
    const a = await start({ SCARRIDE_BUDGETS_FILE: tempBudgets(0, 2) });
    expect([
      (await session(a)).status,
      (await session(a)).status,
      (await session(a)).status,
    ]).toEqual([200, 200, 429]);
  });

  it('hides admin endpoints without the token', async () => {
    const a = await start();
    expect((await a.inject({ method: 'GET', url: '/v1/admin/maps' })).statusCode).toBe(404);
    expect(
      (
        await a.inject({
          method: 'GET',
          url: '/v1/admin/maps',
          headers: { 'x-admin-token': 'wrong-token-value' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('rejects bad input', async () => {
    const a = await start();
    expect((await session(a, { exclude: ['Z'] })).status).toBe(400);
    expect((await session(a, { region: 'in-xx-nowhere' })).status).toBe(404);
  });
});
