import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { findRepoRoot, loadFlags, loadRegions, loadSafety, loadScenarios } from '@scarride/config';
import {
  haversine,
  ridesKey,
  tripChange,
  type LngLat,
  type TransitItinerary,
} from '@scarride/geo-core';
import { AlertService, type AlertsResult, type HazardReport } from './alerts/alerts.service.js';
import { CapFeed, inRing, parseCap } from './alerts/cap.js';
import type { MeetResult } from './alerts/meet.service.js';
import { createApp } from './bootstrap.js';
import type { RoutesResult } from './routing/routing.service.js';
import type { TransitResult } from './transit/transit.service.js';

const root = findRepoRoot();
const { regions } = loadRegions(root);
const scenarios = loadScenarios(root);
const flags = loadFlags(root);
const delhi = regions.find((r) => r.id === 'in-dl-delhi');
if (!delhi) throw new Error('no Delhi');
const FROM: LngLat = [77.1905, 28.6514];
const TO: LngLat = [77.2295, 28.6129];
const AT = '2026-12-21T09:30:00+05:30';

const start = async (mode: 'live' | 'demo') => {
  const app = await createApp({
    NODE_ENV: 'test',
    APP_MODE: mode,
    DEPLOY_ENV: 'test',
    ADMIN_TOKEN: 'test-admin-token',
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
};

describe('safety numbers', () => {
  it('have 112 as the main number and an official source each', () => {
    const numbers = loadSafety(root);
    expect(numbers.find((n) => n.main)?.number).toBe('112');
    for (const n of numbers) expect(new URL(n.source.url).hostname, n.number).toMatch(/\.gov\.in$/);
  });
});

describe('the replay engine, end to end', () => {
  let demo: NestFastifyApplication;
  let live: NestFastifyApplication;
  let session: string;
  beforeAll(async () => {
    [demo, live] = await Promise.all([start('demo'), start('live')]);
    const s = await demo.inject({
      method: 'POST',
      url: '/v1/map/session',
      payload: { region: 'in-dl-delhi' },
    });
    session = s.json<{ sessionId: string }>().sessionId;
  });
  afterAll(() => Promise.all([demo.close(), live.close()]));

  let calls = 0;
  const post = async <T>(app: NestFastifyApplication, url: string, payload: object) => {
    // One sender may only search so often, so every 20 calls come from another address.
    const remoteAddress = `10.0.0.${1 + Math.floor(calls++ / 20)}`;
    const r = await app.inject({ method: 'POST', url, payload, remoteAddress });
    return { status: r.statusCode, body: r.json<T>() };
  };
  const plan = async (scenario?: string, minute = 0) =>
    (
      await post<TransitResult>(demo, '/v1/transit/plan', {
        sessionId: session,
        from: FROM,
        to: TO,
        time: { type: 'depart', at: AT },
        ...(scenario ? { replay: { scenario, minute } } : {}),
      })
    ).body.itineraries;
  const lines = (it: TransitItinerary) =>
    it.legs.flatMap((l) => (l.kind === 'ride' ? [l.line.shortName ?? ''] : []));

  it('lists its scenarios in Demo mode only', async () => {
    expect((await demo.inject('/v1/demo/scenarios')).json()).toHaveLength(scenarios.length);
    expect((await live.inject('/v1/demo/scenarios')).statusCode).toBe(404);
  });

  it.each(scenarios.map((s) => [s.id, s] as const))(
    '%s: at every event the trips follow the script, and repeat exactly',
    async (id, s) => {
      const minutes = [...new Set(s.events.flatMap((e) => [e.from, e.until ?? e.from]))];
      for (const minute of minutes) {
        const its = await plan(id, minute);
        expect(its.length, `${id} at ${minute}`).toBeGreaterThan(0);
        expect(
          (await plan(id, minute)).map((i) => [ridesKey(i), i.arriveAt]),
          'repeats',
        ).toEqual(its.map((i) => [ridesKey(i), i.arriveAt]));
        const on = s.events.filter(
          (e) => minute >= e.from && (e.until === undefined || minute < e.until),
        );
        for (const it of its)
          for (const l of it.legs) {
            if (l.kind !== 'ride') continue;
            const name = l.line.shortName;
            expect(on.some((e) => e.type === 'cancel' && e.line === name)).toBe(false);
            const delay = on.find((e) => e.type === 'delay' && e.line === name);
            expect(l.delayMin?.value).toBe(delay?.type === 'delay' ? delay.minutes : undefined);
            const crowd = on.find((e) => e.type === 'crowd' && e.line === name);
            expect(l.crowd?.value).toBe(crowd?.type === 'crowd' ? crowd.level : undefined);
            for (const x of [l.delayMin, l.crowd, l.reliability])
              if (x) expect(x.provenance).toBe('demo');
          }
        const alerts = (
          await post<AlertsResult>(demo, '/v1/alerts', {
            region: 'in-dl-delhi',
            at: AT,
            replay: { scenario: id, minute },
            from: FROM,
            to: TO,
          })
        ).body.alerts;
        expect(alerts).toHaveLength(on.filter((e) => e.type === 'alert').length);
        for (const a of alerts) expect(a.provenance).toBe('demo');
      }
    },
  );

  it('a stopped line: the trip is gone, another takes its place, and it comes back', async () => {
    const before = await plan('line-stopped', 0);
    const chosen = before.find((it) => lines(it).includes('A'));
    if (!chosen) throw new Error('no trip on line A');
    const change = tripChange(chosen, await plan('line-stopped', 8));
    expect(change?.kind).toBe('gone');
    expect(change?.kind === 'gone' && change.instead && lines(change.instead)).not.toContain('A');
    expect(tripChange(chosen, await plan('line-stopped', 40))).toBeNull();
  });

  it('a late line moves the trip and its leaving time', async () => {
    const chosen = (await plan('late-line', 0)).find((it) => lines(it)[0] === 'A');
    if (!chosen) throw new Error('no trip on line A');
    const now = (await plan('late-line', 8)).find((it) => ridesKey(it) === ridesKey(chosen));
    const ride = now?.legs.find((l) => l.kind === 'ride');
    expect(ride?.kind === 'ride' && ride.delayMin?.value).toBe(9);
    expect(now?.arriveAt).not.toBe(chosen.arriveAt);
  });

  it('without a scenario, and in Live mode, nothing is replayed', async () => {
    for (const it of await plan())
      for (const l of it.legs)
        if (l.kind === 'ride') expect([l.delayMin, l.crowd]).toEqual([undefined, undefined]);
    const r = await post<AlertsResult>(live, '/v1/alerts', {
      region: 'in-dl-delhi',
      at: AT,
      replay: { scenario: 'monsoon', minute: 20 },
      from: FROM,
      to: TO,
    });
    expect(r.body).toEqual({
      mode: 'live',
      alerts: [],
      checked: { notices: true, feed: null, reports: true },
    });
  });

  it('a flooded road is avoided where the road engine can, with the count', async () => {
    const r = await post<RoutesResult>(demo, '/v1/routes', {
      sessionId: session,
      stops: [FROM, TO],
      mode: 'car',
      time: { type: 'depart', at: AT },
      replay: { scenario: 'monsoon', minute: 5 },
    });
    // The engine may be off on this machine; the rule itself is tested below.
    if (r.status === 200) expect([1, undefined]).toContain(r.body.avoided);
  });

  it('finds fair meeting points', async () => {
    const r = await post<MeetResult>(demo, '/v1/meet', {
      sessionId: session,
      origins: [FROM, TO, [77.25, 28.66]],
      at: AT,
    });
    expect(r.body.mode).toBe('demo');
    expect(r.body.options.length).toBeGreaterThan(0);
    for (const o of r.body.options) {
      expect(o.trips).toHaveLength(3);
      expect(o.longestMin).toBeGreaterThanOrEqual(o.shortestMin);
    }
    const outside = { sessionId: session, origins: [FROM, [72.8, 19]], at: AT };
    expect((await post(demo, '/v1/meet', outside)).status).toBe(422);
  });

  it('reports wait for a moderator, and the queue needs the admin token', async () => {
    const body = { region: 'in-dl-delhi', kind: 'waterlogging', at: [77.21234, 28.63456] };
    expect((await post(live, '/v1/hazards', body)).status).toBe(202);
    const shown = async () =>
      (await post<AlertsResult>(live, '/v1/alerts', { region: 'in-dl-delhi' })).body.alerts;
    expect(await shown()).toEqual([]);
    expect((await live.inject('/v1/admin/hazards')).statusCode).toBe(404);
    const headers = { 'x-admin-token': 'test-admin-token' };
    const queue = (await live.inject({ url: '/v1/admin/hazards', headers })).json<HazardReport[]>();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ at: [77.212, 28.635], state: 'waiting', count: 1 });
    await live.inject({
      method: 'POST',
      url: `/v1/admin/hazards/${queue[0]?.id}`,
      headers,
      payload: { show: true },
    });
    const [a] = await shown();
    expect(a).toMatchObject({ kind: 'waterlogging', avoid: true, provenance: 'estimated' });
    expect((await post(live, '/v1/hazards', { ...body, at: [72.8, 19] })).status).toBe(422);
    expect((await post(live, '/v1/hazards', { ...body, note: 'hello' })).status).toBe(400);
  });
});

describe('alert rules', () => {
  const near = { from: FROM, to: TO };
  const make = (over: object = {}) =>
    new AlertService({
      regions,
      flags,
      appMode: 'live',
      notices: [],
      scenarios,
      now: () => Date.parse(AT),
      ...over,
    });
  it('official notices show only in their city and time', async () => {
    const notice = {
      id: 'n',
      regions: ['in-dl-delhi'],
      kind: 'closure' as const,
      severity: 'warn' as const,
      title: { en: 'x', hi: 'x' },
      text: { en: 'x', hi: 'x' },
      from: '2026-12-21T06:00:00+05:30',
      until: '2026-12-21T12:00:00+05:30',
      near: { at: [77.2, 28.6] as [number, number], radiusM: 500 },
      avoid: true as const,
      source: { name: 'Delhi Traffic Police', url: 'https://example.gov.in/' },
    };
    const s = make({ notices: [notice] });
    const at = Date.parse(AT);
    expect((await s.list('in-dl-delhi', at))?.alerts[0]?.provenance).toBe('official');
    expect((await s.list('in-up-noida', at))?.alerts).toEqual([]);
    expect((await s.list('in-dl-delhi', at + 86_400_000))?.alerts).toEqual([]);
    expect(await s.avoid('in-dl-delhi', at, undefined, near)).toEqual([[77.2, 28.6]]);
  });
  it('joins equal reports, limits one sender and forgets after six hours', () => {
    let now = Date.parse(AT);
    const s = make({ now: () => now });
    const r = { regionId: 'in-dl-delhi', kind: 'closure' as const };
    expect(s.report('a', { ...r, at: [77.2, 28.6] })).toBe('ok');
    expect(s.report('b', { ...r, at: [77.2005, 28.6005] })).toBe('ok');
    expect(s.queue()).toMatchObject([{ count: 2 }]);
    for (let i = 0; i < 4; i++) s.report('a', { ...r, at: [77.2 + i / 50, 28.65] });
    expect(s.report('a', { ...r, at: [77.1, 28.7] })).toBe('too-many');
    now += 7 * 3_600_000;
    expect(s.queue()).toEqual([]);
  });
});

describe('official warnings in CAP form', () => {
  const ring = '28.4,76.9 28.9,76.9 28.9,77.4 28.4,77.4 28.4,76.9';
  const cap = (over: Record<string, string> = {}) => {
    const v = { status: 'Actual', msgType: 'Alert', event: 'Heavy Rain', polygon: ring, ...over };
    return `<?xml version="1.0"?><cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
<cap:identifier>T-1</cap:identifier><cap:sent>2026-12-21T06:00:00+05:30</cap:sent>
<cap:status>${v.status}</cap:status><cap:msgType>${v.msgType}</cap:msgType>
<cap:info><cap:language>hi-IN</cap:language><cap:event>${v.event}</cap:event>
<cap:headline>भारी बारिश</cap:headline><cap:expires>2026-12-21T20:00:00+05:30</cap:expires></cap:info>
<cap:info><cap:language>en-IN</cap:language><cap:event>${v.event}</cap:event>
<cap:severity>Severe</cap:severity><cap:headline>Rain &amp; wind</cap:headline>
<cap:description><![CDATA[Stay in <b>]]></cap:description>
<cap:effective>2026-12-21T06:00:00+05:30</cap:effective><cap:expires>2026-12-21T20:00:00+05:30</cap:expires>
<cap:senderName>Test office</cap:senderName><cap:web>javascript:alert(1)</cap:web>
<cap:area><cap:areaDesc>Plains</cap:areaDesc><cap:polygon>${v.polygon}</cap:polygon></cap:area></cap:info>
</cap:alert>`;
  };
  it('reads a warning in both languages and drops unsafe links', () => {
    const a = parseCap(cap(), delhi, 'Feed');
    expect(a).toMatchObject({
      id: 'cap-T-1',
      kind: 'weather',
      severity: 'severe',
      title: { en: 'Rain & wind', hi: 'भारी बारिश' },
      source: { name: 'Test office' },
      provenance: 'official',
    });
    expect(a?.source).not.toHaveProperty('url');
    expect(parseCap(cap({ event: 'Flood warning' }), delhi, 'Feed')?.kind).toBe('waterlogging');
  });
  it('ignores tests, withdrawals, other places and nonsense', () => {
    expect(parseCap(cap({ status: 'Test' }), delhi, 'F')).toBeNull();
    expect(parseCap(cap({ msgType: 'Cancel' }), delhi, 'F')).toBeNull();
    expect(parseCap(cap({ polygon: '10,70 11,70 11,71 10,70' }), delhi, 'F')).toBeNull();
    expect(parseCap('<html>not found</html>', delhi, 'F')).toBeNull();
    expect(inRing([0.5, 0.5], [])).toBe(false);
  });
  it('follows only links on its own site, and a dead feed says nothing', async () => {
    const asked: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (url) => {
      asked.push(String(url));
      const body = String(url).endsWith('rss.xml')
        ? '<rss><item><link>https://cap.test/1.xml</link></item><item><link>https://evil.test/2.xml</link></item></rss>'
        : cap();
      return Promise.resolve(new Response(body));
    };
    try {
      const feed = new CapFeed('Test', 'https://cap.test/rss.xml', () => Date.parse(AT));
      expect(await feed.alerts(delhi)).toHaveLength(1);
      expect(asked).toEqual(['https://cap.test/rss.xml', 'https://cap.test/1.xml']);
    } finally {
      globalThis.fetch = real;
    }
    const dead = new AlertService({
      regions,
      flags,
      appMode: 'live',
      notices: [],
      scenarios,
      feed: { name: 'Dead', alerts: () => Promise.reject(new Error('down')) },
    });
    expect((await dead.list('in-dl-delhi', Date.parse(AT)))?.checked.feed).toBeNull();
    expect(haversine(FROM, TO)).toBeGreaterThan(1000);
  });
});
