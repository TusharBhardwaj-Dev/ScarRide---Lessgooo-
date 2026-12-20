import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findRepoRoot,
  loadFlags,
  loadRegions,
  type AppMode,
  type Budgets,
  type Flags,
  type TransitManifest,
} from '@scarride/config';
import { decodePolyline, haversine, type TransitProvider } from '@scarride/geo-core';
import { MapPlatformService } from './maps/map-platform.service.js';
import { DemoTransitProvider } from './transit/demo-transit.js';
import { MotisTransitProvider } from './transit/motis.js';
import { OtpTransitProvider } from './transit/otp.js';
import { typicalTime } from './transit/popular.js';
import { missingFrom, sourcesFrom, TransitService } from './transit/transit.service.js';
import { parseEngineUrls } from './bootstrap.js';

/** Fails the test with a clear message instead of a non-null assertion. */
function must<T>(v: T | null | undefined, what = 'value'): T {
  if (v === null || v === undefined) throw new Error(`missing ${what}`);
  return v;
}

const root = findRepoRoot();
const { regions } = loadRegions(root);
const flags = loadFlags(root);
const delhi = must(regions.find((r) => r.id === 'in-dl-delhi'));
const hyd = must(regions.find((r) => r.id === 'in-tg-hyderabad'));

const budgets: Budgets = {
  thresholds: [50, 80, 100],
  caps: { google: { dynamicMapLoads: 0 } },
  rateLimits: {
    mapSessionsPerMinutePerIp: 100,
    mapHealthReportsPerMinutePerIp: 100,
    placeSearchesPerMinutePerIp: 100,
    routesPerMinutePerIp: 100,
    writesPerMinutePerIp: 1000,
  },
};

const manifest: TransitManifest = {
  region: 'in-tg-hyderabad',
  version: '2026.12.0',
  builtOn: '2026-12-18',
  engine: 'opentripplanner/opentripplanner:2.10.0',
  feeds: [
    {
      id: 'hmrl',
      mode: 'metro',
      publisher: 'Hyderabad Metro Rail Ltd.',
      url: 'https://hmrl.co.in/open-data/',
      licence: 'HMRL open data terms',
      licenceCheckedOn: '2026-12-18',
      attribution: 'Contains data provided by Hyderabad Metro Rail Ltd.',
      file: 'hmrl.zip',
      fetchedOn: '2026-12-18',
      sha256: 'a'.repeat(64),
      bytes: 1000,
      agencies: ['HMRL'],
      routes: 3,
      stops: 57,
      serviceFrom: '2026-01-01',
      serviceTo: '2027-12-31',
      feedDate: '2026-11-01',
      fares: 'in feed',
      validator: { errors: 0, warnings: 0, codes: [] },
      quality: 'good',
      status: 'in use',
      changes: [],
      notes: [],
    },
  ],
};

function setup(appMode: AppMode, opts: { live?: TransitProvider; f?: Flags } = {}) {
  const packsDir = mkdtempSync(join(tmpdir(), 'sr-packs-'));
  for (const r of regions) {
    mkdirSync(join(packsDir, r.area, r.pack.version), { recursive: true });
    writeFileSync(join(packsDir, r.area, r.pack.version, 'basemap.pmtiles'), 'PMTiles');
  }
  const maps = new MapPlatformService({
    regions,
    defaultRegionId: 'in-dl-delhi',
    flags: opts.f ?? flags,
    budgets,
    packsDir,
    env: {},
    log: () => {},
  });
  const live = new Map<string, TransitProvider>(opts.live ? [['in-tg-hyderabad', opts.live]] : []);
  const service = new TransitService({
    maps,
    flags: opts.f ?? flags,
    appMode,
    budgets,
    live,
    manifests: new Map(opts.live ? [['in-tg-hyderabad', manifest]] : []),
    demo: (r) => new DemoTransitProvider(r, () => Date.parse('2026-12-18T04:30:00Z')),
    now: () => Date.parse('2026-12-18T04:30:00Z'),
  });
  const session = (id: string) => maps.openSession(id, [], false, '1.1.1.1')?.sessionId ?? '';
  return { service, session };
}

// Two points either side of Delhi's centre on the demo network's east-west line.
const W: [number, number] = [delhi.center[0] - 0.15, delhi.center[1] + 0.002];
const E: [number, number] = [delhi.center[0] + 0.15, delhi.center[1] - 0.002];

describe('demo transit network', () => {
  const demo = new DemoTransitProvider(delhi, () => Date.parse('2026-12-18T04:30:00Z'));

  it('labels every name and figure as demo', async () => {
    const plan = await demo.plan({
      from: W,
      to: E,
      time: { type: 'depart', at: '2026-12-18T04:30:00Z' },
      modes: ['metro', 'bus'],
      limit: 5,
    });
    expect(plan.itineraries.length).toBeGreaterThan(0);
    expect(plan.sources[0]?.attribution).toMatch(/Simulated/);
    for (const it of plan.itineraries) {
      expect(it.fare.provenance).toBe('demo');
      expect(it.doorToDoor.totalSec.provenance).toBe('demo');
      for (const l of it.legs)
        if (l.kind === 'ride') {
          expect(l.line.name).toMatch(/^Demo /);
          expect(l.from.name).toMatch(/^Demo /);
          expect(l.departAt.provenance).toBe('demo');
        }
    }
  });

  it('times add up: leave, walk, ride, walk, arrive, with no time travel', async () => {
    const [first] = (
      await demo.plan({
        from: W,
        to: E,
        time: { type: 'depart', at: '2026-12-18T04:30:00Z' },
        modes: ['metro'],
        limit: 1,
      })
    ).itineraries;
    const it = must(first, 'itinerary');
    let t = Date.parse(it.departAt);
    expect(t).toBeGreaterThanOrEqual(Date.parse('2026-12-18T04:30:00Z'));
    for (const l of it.legs) {
      const dep = Date.parse(l.kind === 'walk' ? l.departAt : must(l.departAt.value));
      const arr = Date.parse(l.kind === 'walk' ? l.arriveAt : must(l.arriveAt.value));
      expect(dep).toBeGreaterThanOrEqual(t - 1);
      expect(arr).toBeGreaterThan(dep);
      t = arr;
    }
    expect(Math.abs(t - Date.parse(it.arriveAt))).toBeLessThan(1000);
    const d = it.doorToDoor;
    expect(d.totalSec.value).toBe(
      must(d.walkSec.value) +
        must(d.inStationSec.value) +
        must(d.ticketingSec.value) +
        must(d.waitSec.value) +
        must(d.rideSec.value),
    );
    // Ride geometry runs from the boarding stop to the alighting stop.
    const ride = must(it.legs.find((l) => l.kind === 'ride'));
    const pts = decodePolyline(ride.geometry.polyline, 6);
    expect(haversine(must(pts[0]), ride.from.location)).toBeLessThan(5);
  });

  it('runs no trains at night: the first ride is at or after 05:30 IST', async () => {
    const plan = await demo.plan({
      from: W,
      to: E,
      // 02:00 IST on the 18th
      time: { type: 'depart', at: '2026-12-17T20:30:00Z' },
      modes: ['metro'],
      limit: 3,
    });
    expect(plan.itineraries.length).toBeGreaterThan(0);
    for (const it of plan.itineraries) {
      const first = it.legs.find((l) => l.kind === 'ride');
      // 05:30 IST = 00:00 UTC
      if (first?.kind === 'ride')
        expect(Date.parse(must(first.departAt.value))).toBeGreaterThanOrEqual(
          Date.parse('2026-12-18T00:00:00Z'),
        );
    }
  });
});

describe('transit service', () => {
  it('Live mode: a region without built timetables says so, never demo data', async () => {
    const { service, session } = setup('live');
    const r = await service.plan(session('in-dl-delhi'), {
      from: W,
      to: E,
      time: { type: 'now' },
      modes: ['metro'],
    });
    expect(r).toMatchObject({ coverage: 'no-timetables', itineraries: [] });
    expect(r.mode).not.toBe('demo');
  });

  it('Live mode: regions not listed as live are off, even though the default says demo', async () => {
    const { service, session } = setup('live');
    const bengaluru = must(regions.find((x) => x.id === 'in-ka-bengaluru'));
    const r = await service.plan(session('in-ka-bengaluru'), {
      from: bengaluru.center,
      to: [bengaluru.center[0] + 0.05, bengaluru.center[1]],
      time: { type: 'now' },
      modes: ['metro'],
    });
    expect(r).toMatchObject({ mode: 'off', coverage: 'no-timetables', itineraries: [] });
  });

  it('Demo mode: the labelled demo network fills in where timetables are missing', async () => {
    const { service, session } = setup('demo');
    const r = await service.plan(session('in-dl-delhi'), {
      from: W,
      to: E,
      time: { type: 'now' },
      modes: ['metro', 'bus'],
    });
    expect(r.mode).toBe('demo');
    expect(r.itineraries.length).toBeGreaterThan(0);
    expect(r.itineraries.every((i) => i.fare.provenance === 'demo')).toBe(true);
  });

  it('Live mode with an engine: asks it and reports the oldest timetable date', async () => {
    const calls: unknown[] = [];
    const live: TransitProvider = {
      plan: async (req) => {
        calls.push(req);
        return { itineraries: [], sources: sourcesFrom(manifest) };
      },
    };
    const { service, session } = setup('live', { live });
    const r = await service.plan(session('in-tg-hyderabad'), {
      from: hyd.center,
      to: [hyd.center[0] + 0.05, hyd.center[1]],
      time: { type: 'now' },
      modes: ['metro'],
    });
    expect(calls).toHaveLength(1);
    expect(r).toMatchObject({ mode: 'live', coverage: 'timetables', timetableDate: '2026-11-01' });
    expect(calls[0]).toMatchObject({ time: { type: 'depart', at: '2026-12-18T04:30:00.000Z' } });
  });

  it('names operators whose published timetable has ended', () => {
    const feed = must(manifest.feeds[0]);
    const ended = { ...feed, status: 'expired' as const, serviceTo: '2025-12-31' };
    expect(missingFrom(manifest)).toEqual([]);
    expect(
      missingFrom({ ...manifest, feeds: [{ ...ended, publisher: 'Some Metro, via Some Portal' }] }),
    ).toEqual([{ operator: 'Some Metro', endedOn: '2025-12-31' }]);
  });

  it('refuses points outside the region', async () => {
    const { service, session } = setup('demo');
    await expect(
      service.plan(session('in-dl-delhi'), {
        from: W,
        to: [72.8, 19.0],
        time: { type: 'now' },
        modes: ['metro'],
      }),
    ).rejects.toMatchObject({ code: 'outside-region' });
  });

  it('reads OTP_URLS and MOTIS_URLS', () => {
    expect([
      ...parseEngineUrls(' in-dl-ncr=http://a:8080/ , in-tg-hyderabad=http://b:8081,bad'),
    ]).toEqual([
      ['in-dl-ncr', 'http://a:8080'],
      ['in-tg-hyderabad', 'http://b:8081'],
    ]);
  });
});

const FIXTURE_SOURCE = {
  id: 'FIX',
  publisher: 'Engine test fixture',
  attribution: 'Test only',
  licence: 'Test only',
  url: 'https://example.invalid',
  feedDate: '2026-12-01',
};
const otpFixture = () =>
  new OtpTransitProvider({
    url: process.env.OTP_FIXTURE_URL ?? 'http://otp.test',
    sources: [FIXTURE_SOURCE],
    faresInFeed: { FIX: true },
  });
const FIXTURE_REQ = {
  from: [78.379, 17.444] as [number, number],
  to: [78.496, 17.4372] as [number, number],
  time: { type: 'depart' as const, at: '2026-12-18T10:00:00+05:30' },
  modes: ['metro' as const],
  limit: 3,
};

describe('OpenTripPlanner adapter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('maps a recorded engine answer: scheduled times, official fare, estimated allowances', async () => {
    const recorded = readFileSync(join(root, 'apps/api/fixtures/otp-plan-fixture.json'), 'utf8');
    const fetchMock = vi.fn(async () => new Response(recorded, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const plan = await otpFixture().plan(FIXTURE_REQ);
    const sent = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(sent.variables).toMatchObject({
      dateTime: { earliestDeparture: '2026-12-18T10:00:00+05:30' },
      first: 3,
      modes: { transit: { transit: [{ mode: 'SUBWAY' }, { mode: 'MONORAIL' }] } },
    });
    const it0 = must(plan.itineraries[0]);
    expect(it0.legs.map((l) => l.kind)).toEqual(['walk', 'ride', 'walk']);
    const ride = must(it0.legs[1]);
    expect(ride.kind === 'ride' && ride.line).toMatchObject({
      name: 'Fixture Line',
      color: '#7C3AED',
    });
    expect(ride.kind === 'ride' && ride.departAt.provenance).toBe('scheduled');
    expect(it0.fare).toMatchObject({ value: 20, provenance: 'official' });
    expect(it0.doorToDoor.inStationSec).toMatchObject({ value: 240, provenance: 'estimated' });
    expect(it0.doorToDoor.ticketingSec).toMatchObject({ value: 120, provenance: 'estimated' });
    expect(it0.doorToDoor.totalSec.provenance).toBe('estimated');
    expect(plan.sources.map((x) => x.id)).toEqual(['FIX']);
  });

  it('counts one ticket once when it covers rides on two lines', async () => {
    const recorded = JSON.parse(
      readFileSync(join(root, 'apps/api/fixtures/otp-plan-fixture.json'), 'utf8'),
    ) as { data: { planConnection: { edges: { node: { legs: Record<string, unknown>[] } }[] } } };
    const node = must(recorded.data.planConnection.edges[0]).node;
    const [walkIn, ride, walkOut] = node.legs;
    const ticket = (r: Record<string, unknown>) => ({
      ...r,
      fareProducts: (r.fareProducts as { product: unknown }[]).map((f) => ({
        ...f,
        id: 'ticket-1',
      })),
    });
    node.legs = [must(walkIn), ticket(must(ride)), ticket(must(ride)), must(walkOut)];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(recorded), { status: 200 })),
    );
    const [it0] = (await otpFixture().plan(FIXTURE_REQ)).itineraries;
    const rides = must(it0).legs.filter((l) => l.kind === 'ride');
    expect(rides.map((r) => r.kind === 'ride' && (r.fareIncluded ?? r.fare?.value))).toEqual([
      20,
      true,
    ]);
    expect(must(it0).fare).toMatchObject({ value: 20, provenance: 'official' });
  });

  it('shows "fare not available" when the feed has no fares', async () => {
    const recorded = readFileSync(join(root, 'apps/api/fixtures/otp-plan-fixture.json'), 'utf8');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(recorded, { status: 200 })),
    );
    const otp = new OtpTransitProvider({
      url: 'http://otp.test',
      sources: [FIXTURE_SOURCE],
      faresInFeed: { FIX: false },
    });
    const [it0] = (await otp.plan(FIXTURE_REQ)).itineraries;
    expect(must(it0).fare).toMatchObject({ value: null, provenance: 'unavailable' });
  });

  it.skipIf(!process.env.OTP_FIXTURE_URL)(
    'answers from a running engine (OTP_FIXTURE_URL)',
    async () => {
      const plan = await otpFixture().plan(FIXTURE_REQ);
      expect(plan.itineraries.length).toBeGreaterThan(0);
      expect(must(plan.itineraries[0]).fare.value).toBe(20);
    },
  );

  it('turns an engine failure into provider-down', async () => {
    const otp = new OtpTransitProvider({
      url: 'http://127.0.0.1:9',
      sources: sourcesFrom(manifest),
      faresInFeed: { hmrl: true },
      timeoutMs: 500,
    });
    await expect(
      otp.plan({
        from: hyd.center,
        to: hyd.center,
        time: { type: 'depart', at: '2026-12-18T04:30:00Z' },
        modes: ['metro'],
        limit: 3,
      }),
    ).rejects.toMatchObject({ code: 'provider-down' });
  });
});

describe('MOTIS adapter', () => {
  afterEach(() => vi.unstubAllGlobals());

  const motis = () =>
    new MotisTransitProvider({
      url: 'http://motis.test',
      sources: [FIXTURE_SOURCE],
      faresInFeed: {},
    });
  interface Recorded {
    itineraries: { startTime: string; endTime: string }[];
  }
  const recorded = () =>
    JSON.parse(
      readFileSync(join(root, 'apps/api/fixtures/motis-plan-fixture.json'), 'utf8'),
    ) as Recorded;
  const answer = (body: unknown, status = 200) => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('maps a recorded answer with the same labels as OpenTripPlanner', async () => {
    const fetchMock = answer(recorded());
    const plan = await motis().plan(FIXTURE_REQ);
    const sent = new URL((fetchMock.mock.calls[0] as unknown as [string])[0]).searchParams;
    expect(sent.get('fromPlace')).toBe('17.444,78.379');
    expect(sent.get('time')).toBe('2026-12-18T04:30:00.000Z');
    expect(sent.get('transitModes')).toBe('SUBWAY,TRAM');
    expect(sent.get('maxPreTransitTime')).toBe('2700');

    const it0 = must(plan.itineraries[0]);
    // The engine leaves at 10:01 and reaches the train as it departs. ScarRide leaves 6 min
    // earlier: 2 for the ticket and 4 in the station.
    expect(it0.departAt).toBe('2026-12-18T09:55:00+05:30');
    expect(it0.legs.map((l) => l.kind)).toEqual(['walk', 'ride', 'walk']);
    const ride = must(it0.legs[1]);
    expect(ride).toMatchObject({
      mode: 'metro',
      line: { name: 'Fixture Line', color: '#7C3AED' },
      from: { id: 'FIX:S1' },
      departAt: { value: '2026-12-18T10:10:00+05:30', provenance: 'scheduled' },
      geometry: { precision: 6 },
    });
    expect(it0.fare).toMatchObject({ value: null, provenance: 'unavailable' });
    expect(it0.doorToDoor.walkSec.value).toBe(780);
    expect(it0.doorToDoor.rideSec.value).toBe(840);
    expect(it0.doorToDoor.waitSec.value).toBe(0);
    expect(plan.sources.map((x) => x.id)).toEqual(['FIX']);
  });

  it('never offers the next morning as an answer to "leave this evening"', async () => {
    const body = recorded();
    const last = must(body.itineraries.at(-1));
    last.startTime = '2026-12-19T00:35:00Z';
    last.endTime = '2026-12-19T01:02:00Z';
    answer(body);
    expect((await motis().plan(FIXTURE_REQ)).itineraries).toHaveLength(body.itineraries.length - 1);
  });

  it('turns an engine failure into provider-down', async () => {
    answer({ error: 'no timetable' }, 400);
    await expect(motis().plan(FIXTURE_REQ)).rejects.toMatchObject({ code: 'provider-down' });
  });
});

describe('pages about well-known trips', () => {
  it('use the next working day at 10:00 in India', () => {
    const at = (iso: string) => typicalTime(Date.parse(iso));
    // Friday evening → Saturday; Saturday → Monday, because Sunday is skipped.
    expect(at('2026-12-18T14:00:00Z')).toBe('2026-12-19T04:30:00.000Z');
    expect(at('2026-12-19T06:00:00Z')).toBe('2026-12-21T04:30:00.000Z');
    // 23:00 UTC on Sunday is already Monday in India.
    expect(at('2026-12-20T23:00:00Z')).toBe('2026-12-22T04:30:00.000Z');
  });
});
