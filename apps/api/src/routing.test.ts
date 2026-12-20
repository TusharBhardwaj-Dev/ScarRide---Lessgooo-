import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findRepoRoot,
  loadFlags,
  loadRegions,
  type Budgets,
  type TollTable,
} from '@scarride/config';
import {
  encodePolyline,
  scoped,
  type LngLat,
  type MapProfile,
  type RoadRoute,
  type RouteRequest,
  type RoutingProvider,
} from '@scarride/geo-core';
import { MapPlatformService } from './maps/map-platform.service.js';
import { googleConfig } from './routing/google.js';
import { GoogleRoutesProvider } from './routing/google-routes.js';
import { RoutingService } from './routing/routing.service.js';
import { TollService } from './routing/tolls.js';
import { ValhallaRoutingProvider } from './routing/valhalla.js';
import { encodeValhallaFixture } from './routing/test-helpers.js';

const root = findRepoRoot();
const { regions } = loadRegions(root);
const flags = loadFlags(root);

// Delhi–Gurugram: a made-up straight road with a plaza in the middle.
const A: LngLat = [77.08, 28.5];
const B: LngLat = [77.06, 28.44];
const PLAZA: LngLat = [77.07, 28.47];
const OFFROAD: LngLat = [77.2, 28.6];

const table = (fee: number | null): Map<string, TollTable> =>
  new Map([
    [
      'in-dl-delhi',
      {
        region: 'in-dl-delhi',
        plazas: [
          {
            id: 'test-plaza',
            name: { en: 'Test plaza' },
            location: [PLAZA[0], PLAZA[1]],
            operator: 'Test operator',
            fees: { car: fee, twoWheeler: 0 },
            validity: '2026-27',
            source: {
              title: 'Test fee notice',
              url: 'https://example.org/fees',
              checkedOn: '2026-12-17',
            },
          },
        ],
      },
    ],
  ]);

function route(
  id: string,
  minutes: number,
  usesTolls: boolean,
  pts: LngLat[] = [A, PLAZA, B],
): RoadRoute {
  return {
    id,
    summary: id,
    distanceM: 10_000,
    duration: {
      value: minutes * 60,
      provenance: 'estimated',
      source: 'test',
      asOf: '2026-12-17T00:00:00Z',
    },
    trafficAware: false,
    geometry: { polyline: encodePolyline(pts, 6), precision: 6 },
    usesTolls,
    tollPlazas: [],
    tolls: { value: null, provenance: 'unavailable', source: 'n/a', asOf: '2026-12-17T00:00:00Z' },
    steps: [],
  };
}

function fakeRouter(
  profile: MapProfile,
  normal: RoadRoute[],
  avoiding: RoadRoute[],
): RoutingProvider & { calls: RouteRequest[] } {
  const calls: RouteRequest[] = [];
  return {
    profile,
    hasLiveTraffic: profile === 'G',
    calls,
    route: async (req) => {
      calls.push(req);
      return scoped(profile, req.avoidTolls ? avoiding : normal);
    },
  };
}

const budgets = (googleRoutes = 0): Budgets => ({
  thresholds: [50, 80, 100],
  caps: {
    google: {
      dynamicMapLoads: 100,
      routes: googleRoutes,
      placesAutocomplete: 0,
      placeDetails: 0,
      geocoding: 0,
    },
  },
  rateLimits: {
    mapSessionsPerMinutePerIp: 100,
    mapHealthReportsPerMinutePerIp: 100,
    placeSearchesPerMinutePerIp: 100,
    routesPerMinutePerIp: 2,
    writesPerMinutePerIp: 1000,
  },
});

function setup(
  opts: {
    fee?: number | null;
    google?: boolean;
    googleRoutes?: number;
    router?: RoutingProvider;
  } = {},
) {
  const packsDir = mkdtempSync(join(tmpdir(), 'sr-packs-'));
  mkdirSync(join(packsDir, 'in-dl-ncr', '2026.12.1'), { recursive: true });
  writeFileSync(join(packsDir, 'in-dl-ncr', '2026.12.1', 'basemap.pmtiles'), 'PMTiles');
  const b = budgets(opts.googleRoutes);
  const maps = new MapPlatformService({
    regions,
    defaultRegionId: 'in-dl-delhi',
    flags,
    budgets: b,
    packsDir,
    env: opts.google ? { GOOGLE_MAPS_BROWSER_KEY: 'k' } : {},
    log: () => {},
  });
  const router =
    opts.router ??
    fakeRouter(
      'O',
      [route('toll', 40, true), route('alt', 46, true)],
      [route('free', 49, false, [A, OFFROAD, B])],
    );
  const service = new RoutingService({
    maps,
    budgets: b,
    tolls: new TollService(table(opts.fee === undefined ? 85 : opts.fee)),
    routers: { O: router, G: fakeRouter('G', [route('g', 30, false)], []) },
    places: {},
  });
  const sid = maps.openSession('in-dl-delhi', [], false, '1.1.1.1')?.sessionId ?? '';
  return { service, maps, sid, router };
}

const req = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  stops: [A, B],
  mode: 'car',
  time: { type: 'now' },
  avoidTolls: false,
  lang: 'en',
  ...over,
});

describe('toll service', () => {
  const asOf = '2026-12-17T00:00:00Z';
  it('charges a plaza the route passes, with the cited official fee', () => {
    const r = new TollService(table(85)).apply(
      route('r', 40, true),
      'in-dl-delhi',
      'car',
      'en',
      asOf,
    );
    expect(r.tollPlazas).toHaveLength(1);
    expect(r.tolls).toMatchObject({ value: 85, provenance: 'official' });
    expect(r.tollPlazas[0]?.fee.method).toBe('https://example.org/fees');
  });
  it('never guesses: an unknown fee makes the total unavailable', () => {
    const r = new TollService(table(null)).apply(
      route('r', 40, true),
      'in-dl-delhi',
      'car',
      'en',
      asOf,
    );
    expect(r.tolls).toMatchObject({ value: null, provenance: 'unavailable' });
  });
  it('a toll road with no plaza in our table is "fee not available", not free', () => {
    const r = new TollService(new Map()).apply(
      route('r', 40, true),
      'in-dl-delhi',
      'car',
      'en',
      asOf,
    );
    expect(r.tolls).toMatchObject({
      value: null,
      provenance: 'unavailable',
      source: 'Toll road: fee not available',
    });
  });
  it('ignores a plaza near a route that uses no toll road', () => {
    const r = new TollService(table(85)).apply(
      route('r', 40, false),
      'in-dl-delhi',
      'car',
      'en',
      asOf,
    );
    expect(r.tollPlazas).toEqual([]);
    expect(r.tolls).toMatchObject({ value: 0, provenance: 'estimated' });
  });
  it('uses the two-wheeler fee for two-wheelers', () => {
    const r = new TollService(table(85)).apply(
      route('r', 40, true),
      'in-dl-delhi',
      'two-wheeler',
      'en',
      asOf,
    );
    expect(r.tolls).toMatchObject({ value: 0, provenance: 'official' });
  });
});

describe('routing service', () => {
  it('adds the toll-free alternative and says what it costs in time and saves in money', async () => {
    const { service, sid, router } = setup();
    const res = await service.routes(sid, req());
    expect(res.profile).toBe('O');
    expect(res.trafficAware).toBe(false);
    expect(res.options.map((o) => o.id)).toEqual(['toll', 'alt', 'free-tollfree']);
    expect(res.options[0]).toMatchObject({ fastest: true, tollFree: false });
    expect(res.tollFreeComparison).toMatchObject({
      tollFreeId: 'free-tollfree',
      extraMinutes: 9,
      saves: { value: 85, provenance: 'official' },
    });
    expect((router as ReturnType<typeof fakeRouter>).calls.map((c) => c.avoidTolls)).toEqual([
      false,
      true,
    ]);
  });

  it('with an unknown fee, the saving is "not available" rather than a number', async () => {
    const { service, sid } = setup({ fee: null });
    const res = await service.routes(sid, req());
    expect(res.tollFreeComparison).toMatchObject({
      extraMinutes: 9,
      saves: { value: null, provenance: 'unavailable' },
    });
  });

  it('says so when there is no toll-free way', async () => {
    const router = fakeRouter('O', [route('toll', 40, true)], []);
    const { service, sid } = setup({ router });
    expect((await service.routes(sid, req())).tollFreeComparison).toEqual({
      tollFreeId: null,
      reason: 'no-toll-free-route',
    });
  });

  it('works out when to leave for "arrive by"', async () => {
    const valhalla = new ValhallaRoutingProvider('http://valhalla.test');
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(encodeValhallaFixture([A, B], 1800, 12.5)), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await valhalla.route(
      req({ time: { type: 'arrive', at: '2026-12-18T09:00:00+05:30' } }),
    );
    expect(r.data[0]?.leaveAt).toBe('2026-12-18T03:00:00.000Z');
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(sent.date_time).toEqual({ type: 2, value: '2026-12-18T09:00' });
    expect(r.data[0]?.duration).toMatchObject({ value: 1800, provenance: 'estimated' });
    expect(r.data[0]?.distanceM).toBe(12_500);
  });

  it('keeps cars and two-wheelers off passenger ferries, but not walkers', async () => {
    const valhalla = new ValhallaRoutingProvider('http://valhalla.test');
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(encodeValhallaFixture([A, B], 600, 3)), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const sentFor = async (mode: 'car' | 'walk') => {
      fetchMock.mockClear();
      await valhalla.route(req({ mode }));
      return JSON.parse(
        String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
      ) as { locations: { search_filter?: unknown }[]; costing_options: Record<string, unknown> };
    };
    const car = await sentFor('car');
    expect(car.costing_options.auto).toMatchObject({ use_ferry: 0 });
    expect(car.locations[0]?.search_filter).toEqual({ exclude_ferry: true });
    const walk = await sentFor('walk');
    expect(walk.costing_options.pedestrian).toEqual({});
    expect(walk.locations[0]?.search_filter).toBeUndefined();
  });

  it('refuses stops outside the region', async () => {
    const { service, sid } = setup();
    await expect(service.routes(sid, req({ stops: [A, [72.87, 19.07]] }))).rejects.toMatchObject({
      code: 'outside-region',
    });
  });

  it('a Google map with no routes budget is told to switch maps, never given open-map routes', async () => {
    const { service, maps } = setup({ google: true, googleRoutes: 0 });
    const g = maps.openSession('in-dl-delhi', [], false, '1.1.1.1');
    expect(g?.profile).toBe('G');
    await expect(service.routes(g?.sessionId ?? '', req())).rejects.toMatchObject({
      code: 'profile-unavailable',
    });
  });

  it('Google routes are used on a Google map when the budget allows', async () => {
    const { service, maps } = setup({ google: true, googleRoutes: 10 });
    const g = maps.openSession('in-dl-delhi', [], false, '1.1.1.1');
    const res = await service.routes(g?.sessionId ?? '', req());
    expect(res).toMatchObject({ profile: 'G', trafficAware: true });
    expect(maps.snapshot().budgets.find((x) => x.metric === 'routes')?.used).toBe(1);
  });

  it('unknown sessions are rejected', async () => {
    const { service } = setup();
    await expect(
      service.routes('00000000-0000-4000-8000-000000000000', req()),
    ).rejects.toMatchObject({ code: 'session-expired' });
  });
});

describe('Google adapters', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('simulated Google is labelled Demo and refused outside test/dev', async () => {
    const cfg = googleConfig(
      { GOOGLE_MAPS_SERVER_KEY: 'x', GOOGLE_SIMULATED: '1', GOOGLE_ROUTES_URL: 'http://g.test' },
      'test',
    );
    expect(() =>
      googleConfig({ GOOGLE_MAPS_SERVER_KEY: 'x', GOOGLE_SIMULATED: '1' }, 'production'),
    ).toThrow();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              routes: [
                { distanceMeters: 1000, duration: '120s', polyline: { encodedPolyline: '' } },
              ],
            }),
            { status: 200 },
          ),
      ),
    );
    const r = await new GoogleRoutesProvider(cfg ?? (null as never)).route(req());
    expect(r.data[0]?.duration).toMatchObject({ value: 120, provenance: 'demo' });
  });

  it('real Google traffic-aware durations are Live and toll prices Estimated', async () => {
    const cfg = googleConfig(
      { GOOGLE_MAPS_SERVER_KEY: 'x', GOOGLE_ROUTES_URL: 'http://g.test' },
      'production',
    );
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            routes: [
              {
                distanceMeters: 25_000,
                duration: '2400s',
                polyline: { encodedPolyline: '' },
                travelAdvisory: {
                  tollInfo: { estimatedPrice: [{ currencyCode: 'INR', units: '85' }] },
                },
              },
            ],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await new GoogleRoutesProvider(cfg ?? (null as never)).route(req());
    expect(r.data[0]).toMatchObject({
      usesTolls: true,
      duration: { value: 2400, provenance: 'live' },
      tolls: { value: 85, provenance: 'estimated' },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://g.test/directions/v2:computeRoutes');
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toContain(
      'routes.travelAdvisory.tollInfo',
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      routingPreference: 'TRAFFIC_AWARE',
      extraComputations: ['TOLLS'],
      regionCode: 'IN',
    });
  });
});
