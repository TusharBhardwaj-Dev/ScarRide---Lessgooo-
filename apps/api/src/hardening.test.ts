import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolveRuntime } from '@scarride/config';
import { RateLimiter } from '@scarride/map-platform';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './bootstrap.js';
import { checkPublicSettings, trustedProxies } from './hardening.js';
import { EngineHealth } from './health.js';
import { fetchJson } from './routing/http.js';

let app: NestFastifyApplication;
const TOKEN = 'a-test-admin-token';
beforeAll(async () => {
  app = await createApp({
    NODE_ENV: 'test',
    APP_MODE: 'live',
    DEPLOY_ENV: 'test',
    ADMIN_TOKEN: TOKEN,
    TRUST_PROXY: '1',
    WEB_ORIGINS: 'https://scarride.test',
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(() => app.close());

describe('every answer', () => {
  it('carries the security headers and is kept by no shared cache', async () => {
    const { headers } = await app.inject({ url: '/v1/meta' });
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'cache-control': 'no-store',
    });
    expect(headers).not.toHaveProperty('x-powered-by');
  });

  it('lets only our own site read it from a browser', async () => {
    const from = async (origin: string) =>
      (await app.inject({ url: '/v1/meta', headers: { origin } })).headers[
        'access-control-allow-origin'
      ];
    expect(await from('https://scarride.test')).toBe('https://scarride.test');
    expect(await from('https://evil.test')).toBeUndefined();
  });
});

describe('requests that are refused', () => {
  const post = (payload: string, type = 'application/json', url = '/v1/routes') =>
    app.inject({
      method: 'POST',
      url,
      payload,
      headers: { 'content-type': type },
      remoteAddress: '10.8.0.1',
    });

  it('too large, broken, of another kind, or trying to change an object’s prototype', async () => {
    expect((await post(`{"a":"${'x'.repeat(200_000)}"}`)).statusCode).toBe(413);
    expect((await post('{"a":')).statusCode).toBe(400);
    expect((await post('<a/>', 'text/xml')).statusCode).toBe(415);
    expect((await post('{"__proto__":{"admin":true}}')).statusCode).toBe(400);
  });

  it('paths that leave the pack folder, and files that are not map files', async () => {
    for (const url of [
      '/packs/../config/flags.yaml',
      '/packs/%2e%2e/%2e%2e/package.json',
      '/packs/..%5c..%5cpackage.json',
      '/packs/in-dl-ncr/transit/manifest.yaml',
    ]) {
      const res = await app.inject({ url });
      expect([400, 403, 404], url).toContain(res.statusCode);
    }
  });

  it('every POST route says 4xx, never 5xx, to nonsense', async () => {
    const routes = [
      'map/session',
      'map/health',
      'places/search',
      'places/details',
      'places/reverse',
      'routes',
      'transit/plan',
      'transit/park-ride',
      'cabs/quotes',
      'tickets/offer',
      'tickets/confirm',
      'rail/trains',
      'alerts',
      'hazards',
      'meet',
      'orgs/x/commute',
      'orgs/x/schedule',
      'client-errors',
    ];
    const junk = ['null', '[]', '"x"', '{"region":{"$ne":1},"from":"a","to":[1e999,null]}'];
    for (const r of routes)
      for (const j of junk) {
        const { statusCode } = await post(j, undefined, `/v1/${r}`);
        // The map opens on the default city when none is named.
        if (r !== 'map/session' || j !== 'null')
          expect(statusCode, `${r} ${j}`).toBeGreaterThanOrEqual(400);
        expect(statusCode, `${r} ${j}`).toBeLessThan(500);
      }
  });
});

describe('limits', () => {
  it('a visitor can’t get a new limit by inventing a forwarded address', async () => {
    // One proxy is ours: it adds the true address at the end. What stands before is the visitor's.
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await app.inject({
        url: '/v1/admin/usage',
        headers: { 'x-admin-token': `guess-${i}`, 'x-forwarded-for': `1.2.3.${i}, 203.0.113.9` },
        remoteAddress: '10.0.0.1',
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(404));
    expect(codes.slice(10)).toEqual([429, 429]);
    const right = await app.inject({
      url: '/v1/admin/usage',
      headers: { 'x-admin-token': TOKEN, 'x-forwarded-for': '203.0.113.9' },
    });
    expect(right.statusCode).toBe(200);
  });

  it('a net under all requests that aren’t plain reads', async () => {
    let refused = 0;
    for (let i = 0; i < 245; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/client-errors',
        payload: { kind: 'page', page: 'home' },
        headers: { 'x-forwarded-for': '203.0.113.50' },
      });
      if (res.statusCode === 429) refused += 1;
    }
    expect(refused).toBe(5);
  });

  it('forget old addresses, so a flood can’t fill the memory', () => {
    const l = new RateLimiter(1, 1000);
    for (let i = 0; i < 30_000; i++) l.allow(`a${i}`, 0);
    expect(l.size).toBeLessThanOrEqual(10_000);
    l.allow('later', 2000);
    for (let i = 0; i < 9999; i++) l.allow(`b${i}`, 2000);
    expect(l.size).toBeLessThanOrEqual(10_000);
  });
});

describe('a public server', () => {
  const runtime = resolveRuntime({ DEPLOY_ENV: 'production' });
  const good = {
    ADMIN_TOKEN: 'x'.repeat(32),
    WEB_ORIGINS: 'https://scarride.example',
    SCARRIDE_STATE_DIR: '/state',
  };
  it('starts only with a long token, https addresses and a place for its log', () => {
    expect(() => {
      checkPublicSettings(good, runtime);
    }).not.toThrow();
    for (const bad of [
      { ...good, ADMIN_TOKEN: 'local-admin-token' },
      { ...good, WEB_ORIGINS: 'http://localhost:3000' },
      { ...good, WEB_ORIGINS: '*' },
      { ...good, WEB_ORIGINS: undefined },
      { ...good, SCARRIDE_STATE_DIR: undefined },
    ])
      expect(() => {
        checkPublicSettings(bad, runtime);
      }).toThrow(/Refusing to start/);
  });
  it('never trusts every proxy', () => {
    expect(trustedProxies({})).toBe(false);
    const two = trustedProxies({ TRUST_PROXY: '2' });
    expect(two && [0, 1, 2].map((hop) => two('203.0.113.1', hop))).toEqual([true, true, false]);
    expect(() => trustedProxies({ TRUST_PROXY: 'true' })).toThrow();
  });
});

describe('browser errors and engines', () => {
  it('an engine that stops in the middle of an answer counts as down', async () => {
    const server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Length': 1000 });
      res.write('{"trip":');
      setTimeout(() => req.socket.destroy(), 20);
    });
    await new Promise<void>((done) => server.listen(0, done));
    const { port } = server.address() as AddressInfo;
    await expect(fetchJson(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({
      code: 'provider-down',
    });
    server.close();
  });

  it('count only words from fixed lists', async () => {
    const send = (payload: object) =>
      app.inject({
        method: 'POST',
        url: '/v1/client-errors',
        payload,
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
    expect((await send({ kind: 'page', page: 'trains' })).statusCode).toBe(204);
    expect((await send({ kind: 'page', page: '/?q=my home' })).statusCode).toBe(400);
    const usage = await app.inject({
      url: '/v1/admin/usage',
      headers: { 'x-admin-token': TOKEN },
    });
    expect(usage.json<{ days: { errors: object }[] }>().days.at(-1)?.errors).toMatchObject({
      'page on trains': 1,
    });
  });

  it('an engine that is down, or answers with a fault, is shown as such', async () => {
    const answers: Record<string, () => Promise<Response>> = {
      up: () => Promise.resolve(new Response('', { status: 404 })),
      broken: () => Promise.resolve(new Response('', { status: 502 })),
      gone: () => Promise.reject(new Error('refused')),
    };
    const health = new EngineHealth(
      Object.keys(answers).map((name) => ({ name, url: name })),
      ((url: string) => answers[url]?.()) as typeof fetch,
    );
    expect((await health.check()).map((e) => [e.name, e.ok])).toEqual([
      ['up', true],
      ['broken', false],
      ['gone', false],
    ]);
  });

  it('wakes the place search with real questions, and a silent engine stops nothing', async () => {
    const asked: string[] = [];
    const health = new EngineHealth(
      [],
      ((url: string) => {
        asked.push(url);
        return url === 'b'
          ? Promise.reject(new Error('gone'))
          : Promise.resolve(new Response('{}'));
      }) as typeof fetch,
      ['a', 'b', 'c'],
    );
    expect(await health.wake()).toBe(2);
    expect(asked).toEqual(['a', 'b', 'c']);
  });
});
