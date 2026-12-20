import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { join } from 'node:path';
import { findRepoRoot, loadFlags, loadOsmPlaces, loadPasses, loadRegions } from '@scarride/config';
import { haversine, PARK_MIN } from '@scarride/geo-core';
import { createApp } from './bootstrap.js';
import { DemoRailProvider } from './rail/demo-trains.js';
import { RailService, type ParkRideResult, type TrainsResult } from './rail/rail.service.js';

const root = findRepoRoot();
const { regions } = loadRegions(root);
const places = loadOsmPlaces(regions, join(root, 'packs'));

describe('railway stations and car parks', () => {
  it('every city has stations near it, with the source named', () => {
    for (const r of regions) {
      const p = places.get(r.area);
      expect(p?.source, r.id).toMatch(/OpenStreetMap/);
      const near = p?.railStations.filter((s) => haversine(s.at, r.center) < 30_000) ?? [];
      expect(near.length, r.id).toBeGreaterThan(0);
    }
  });
  it('has well-known codes right', () => {
    const codes = (area: string) => new Set(places.get(area)?.railStations.map((s) => s.code));
    expect(codes('in-dl-ncr')).toContain('NDLS');
    expect(codes('in-tg-hyderabad')).toContain('SC');
    expect(codes('in-mh-mumbai')).toContain('CSMT');
  });
  it('passes are for cities we know and say where the price is from', () => {
    for (const p of loadPasses(regions, root).passes) expect(p.source.url).toMatch(/^https:/);
  });
});

describe('demo trains', () => {
  const rail = new DemoRailProvider();
  const q = { from: 'D-CEN', to: 'D-PRT', date: '2026-12-21' };
  it('are all named and labelled Demo, and go forwards in time', async () => {
    const trains = await rail.trains(q);
    expect(trains.length).toBeGreaterThan(2);
    for (const t of trains) {
      expect(`${t.name} ${t.number} ${t.from.name}`).toMatch(/^Demo .* DEMO \d+ Demo /);
      expect(t.departAt.provenance).toBe('demo');
      expect(t.from.platform.provenance).toBe('demo');
      expect(Date.parse(t.arriveAt.value ?? '')).toBeGreaterThan(
        Date.parse(t.departAt.value ?? ''),
      );
      for (const c of t.classes) {
        expect(c.fare.provenance).toBe('demo');
        expect(c.seats.provenance).toBe(c.code === 'GEN' ? 'unavailable' : 'demo');
      }
    }
  });
  it('keep to their days and stops', async () => {
    const names = async (over: object) => (await rail.trains({ ...q, ...over })).map((t) => t.name);
    expect(await names({})).toContain('Demo Chair Car');
    expect(await names({ date: '2026-12-20' })).not.toContain('Demo Chair Car');
    expect(await names({ to: 'D-RIV' })).not.toContain('Demo Chair Car');
    expect(await names({ to: 'D-CEN' })).toEqual([]);
    expect(await names({ to: 'NDLS' })).toEqual([]);
  });
});

describe('park and ride on real car parks', () => {
  const region = regions.find((r) => r.id === 'in-tg-hyderabad');
  const provenance = { source: 'test', asOf: '2026-12-21T00:00:00Z' };
  const service = (profile: 'O' | 'G') => {
    const asked: string[] = [];
    const deps = {
      maps: { lookupSession: () => ({ region, profile }) },
      routing: {
        routes: () =>
          Promise.resolve({
            options: [
              {
                id: 'r',
                distanceM: 4000,
                duration: { value: 600, provenance: 'estimated', ...provenance },
                tolls: { value: 0, provenance: 'official', ...provenance },
                usesTolls: false,
                geometry: { polyline: '', precision: 6 },
              },
            ],
          }),
      },
      transit: {
        status: () => ({ mode: 'live', coverage: 'timetables' }),
        plan: (_: string, req: { time: { at: string } }) => {
          asked.push(req.time.at);
          const at = Date.parse(req.time.at);
          return Promise.resolve({
            itineraries: [
              {
                id: 'i',
                arriveAt: new Date(at + 1_200_000).toISOString(),
                legs: [{ kind: 'ride' }],
                doorToDoor: { totalSec: { value: 1200, provenance: 'scheduled', ...provenance } },
              },
            ],
          });
        },
      },
      flags: loadFlags(root),
      appMode: 'live',
      budgets: { rateLimits: { routesPerMinutePerIp: 9 } },
      regions,
      places,
    };
    return { rail: new RailService(deps as never), asked };
  };
  const req = {
    from: [78.3489, 17.4948] as const,
    to: [78.4983, 17.4399] as const,
    at: '2026-12-21T09:00:00+05:30',
    mode: 'car' as const,
    modes: ['metro' as const],
  };
  it('adds the drive, the parking and the ride, and never invents a fee', async () => {
    const { rail, asked } = service('O');
    const { options, source } = await rail.parkRide('s', req as never);
    expect(options.length).toBeGreaterThan(0);
    expect(source).toMatch(/OpenStreetMap/);
    // The train is looked up for after the car is parked.
    expect(asked[0]).toBe(new Date(Date.parse(req.at) + (10 + PARK_MIN) * 60_000).toISOString());
    for (const o of options) {
      expect(o.totalMin).toMatchObject({ value: 10 + PARK_MIN + 20, provenance: 'estimated' });
      expect(o.lotFrom).toBe('osm');
      if (o.lot.fee !== 'free') expect(o.fee.value).toBeNull();
    }
  });
  it('is off with a Google map, whose data may not be mixed', async () => {
    expect(await service('G').rail.parkRide('s', req as never)).toMatchObject({ mode: 'off' });
  });
});

const start = async (mode: 'live' | 'demo') => {
  const app: NestFastifyApplication = await createApp({
    APP_MODE: mode,
    DEPLOY_ENV: 'test',
    NODE_ENV: 'test',
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
};

describe('the rail API', () => {
  let live: NestFastifyApplication;
  let demo: NestFastifyApplication;
  beforeAll(async () => {
    live = await start('live');
    demo = await start('demo');
  });
  afterAll(async () => {
    await live.close();
    await demo.close();
  });
  const search = { from: 'D-CEN', to: 'D-PRT', date: '2026-12-21' };

  it('Live: stations yes, train times no', async () => {
    const s = await live.inject('/v1/rail/stations?region=in-up-noida');
    expect(s.statusCode).toBe(200);
    const none = { mode: 'off', stations: [], trains: [] };
    const t = await live.inject({ method: 'POST', url: '/v1/rail/trains', payload: search });
    expect(t.json()).toEqual(none);
    expect((await live.inject('/v1/rail/trains')).json()).toEqual(none);
    expect((await live.inject('/v1/rail/stations?region=nowhere')).statusCode).toBe(404);
  });
  it('Demo: trains, and one made-up car park with a Demo fee', async () => {
    const t = await demo.inject({ method: 'POST', url: '/v1/rail/trains', payload: search });
    expect(t.json<TrainsResult>()).toMatchObject({ mode: 'demo' });
    const s = await demo.inject({
      method: 'POST',
      url: '/v1/map/session',
      payload: { region: 'in-dl-delhi' },
    });
    const r = await demo.inject({
      method: 'POST',
      url: '/v1/transit/park-ride',
      payload: {
        sessionId: s.json<{ sessionId: string }>().sessionId,
        from: [77.1905, 28.6514],
        to: [77.2295, 28.6129],
        at: '2026-12-21T10:00:00+05:30',
      },
    });
    const body = r.json<ParkRideResult>();
    expect(body.mode).toBe('demo');
    expect(body.options).toHaveLength(1);
    expect(body.options[0]).toMatchObject({
      lotFrom: 'demo',
      fee: { value: 30, provenance: 'demo' },
      totalMin: { provenance: 'demo' },
    });
  });
  it('refuses nonsense', async () => {
    for (const payload of [{}, { ...search, date: 'soon' }, { ...search, from: 'x y' }])
      expect(
        (await live.inject({ method: 'POST', url: '/v1/rail/trains', payload })).statusCode,
      ).toBe(400);
  });
});
