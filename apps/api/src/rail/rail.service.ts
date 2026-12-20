import {
  resolveCapability,
  type AppMode,
  type Budgets,
  type Flags,
  type OsmPlaces,
  type Region,
} from '@scarride/config';
import {
  combineSourced,
  haversine,
  PARK_MIN,
  parkRideLots,
  RoutingError,
  type LngLat,
  type LongTrain,
  type ParkRide,
  type RailProvider,
  type ReplayPosition,
  type Sourced,
  type StationParking,
  type TrainSearch,
  type TransitMode,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import type { RoutingService } from '../routing/routing.service.js';
import type { TransitService } from '../transit/transit.service.js';
import { DemoRailProvider } from './demo-trains.js';

export interface TrainsResult {
  /** 'off': no timetable may be used, so the page says where to look instead. */
  mode: 'live' | 'demo' | 'off';
  stations: { code: string; name: string }[];
  trains: LongTrain[];
}
export interface ParkRideResult {
  regionId: string;
  mode: 'live' | 'demo' | 'off';
  options: ParkRide[];
  /** Where the car parks come from. */
  source?: string;
}

export interface RailDeps {
  maps: MapPlatformService;
  routing: RoutingService;
  transit: TransitService;
  flags: Flags;
  appMode: AppMode;
  budgets: Budgets;
  regions: readonly Region[];
  places: Map<string, OsmPlaces>;
  /** A licensed timetable. None today. */
  provider?: RailProvider;
  now?: () => number;
}

const DEMO = 'ScarRide demo network (simulated)';

export class RailService {
  private readonly limiter: RateLimiter;
  private readonly now: () => number;
  private readonly demo = new DemoRailProvider();

  constructor(private readonly deps: RailDeps) {
    this.limiter = new RateLimiter(deps.budgets.rateLimits.routesPerMinutePerIp, 60_000);
    this.now = deps.now ?? Date.now;
  }

  allow(ip: string) {
    return this.limiter.allow(ip, this.now());
  }

  /** Railway stations of a city's area. The phone works out which is nearest. */
  stations(regionId: string) {
    const region = this.deps.regions.find((r) => r.id === regionId);
    const p = region && this.deps.places.get(region.area);
    return p ? { source: p.source, asOf: p.extractedOn, stations: p.railStations } : null;
  }

  async trains(q?: TrainSearch): Promise<TrainsResult> {
    const { mode } = resolveCapability(this.deps.flags, 'trains', this.deps.appMode);
    const provider = mode === 'demo' ? this.demo : mode === 'live' ? this.deps.provider : undefined;
    if (!provider) return { mode: 'off', stations: [], trains: [] };
    return {
      mode: mode === 'demo' ? 'demo' : 'live',
      stations: provider.stations(),
      trains: q ? await provider.trains(q) : [],
    };
  }

  /** Drive to a station car park, then take public transport (R12). */
  async parkRide(
    sessionId: string,
    req: {
      from: LngLat;
      to: LngLat;
      at: string;
      mode: 'car' | 'two-wheeler';
      modes: TransitMode[];
      replay?: ReplayPosition | undefined;
    },
  ): Promise<ParkRideResult> {
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    const { mode, coverage } = this.deps.transit.status(s.region.id);
    const off: ParkRideResult = { regionId: s.region.id, mode: 'off', options: [] };
    // Car parks are open map data and may not be mixed with a Google map.
    if (coverage !== 'timetables' || (mode === 'live' && s.profile === 'G')) return off;
    const places = this.deps.places.get(s.region.area);
    const lots =
      mode === 'demo'
        ? demoLots(req.from, req.to)
        : parkRideLots(req.from, req.to, places?.parking ?? []);
    const tried = await Promise.allSettled(lots.map((lot) => this.one(sessionId, req, lot, mode)));
    const options = tried
      .flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []))
      .sort((a, b) => (a.totalMin.value ?? Infinity) - (b.totalMin.value ?? Infinity));
    return {
      regionId: s.region.id,
      mode,
      options,
      ...(mode === 'live' && places ? { source: places.source } : {}),
    };
  }

  private async one(
    sessionId: string,
    req: {
      from: LngLat;
      to: LngLat;
      at: string;
      mode: 'car' | 'two-wheeler';
      modes: TransitMode[];
      replay?: ReplayPosition | undefined;
    },
    lot: StationParking,
    mode: 'live' | 'demo' | 'off',
  ): Promise<ParkRide | null> {
    const roads = await this.deps.routing.routes(sessionId, {
      stops: [req.from, lot.at],
      mode: req.mode,
      time: { type: 'depart', at: req.at },
      avoidTolls: false,
      lang: 'en',
      replay: req.replay,
    });
    const drive = roads.options[0];
    if (!drive || drive.duration.value === null) return null;
    const asOf = new Date(this.now()).toISOString();
    const start = Date.parse(req.at);
    const parked = start + drive.duration.value * 1000 + PARK_MIN * 60_000;
    const plan = await this.deps.transit.plan(sessionId, {
      from: lot.at,
      to: req.to,
      time: { type: 'depart', at: new Date(parked).toISOString() },
      modes: req.modes,
      replay: req.replay,
    });
    const itinerary = [...plan.itineraries].sort(
      (a, b) => Date.parse(a.arriveAt) - Date.parse(b.arriveAt),
    )[0];
    // A ride is the point of parking there; a walk only is not park-and-ride.
    if (!itinerary?.legs.some((l) => l.kind === 'ride')) return null;
    const parkMin: Sourced<number> = {
      value: PARK_MIN,
      provenance: mode === 'demo' ? 'demo' : 'estimated',
      source: mode === 'demo' ? DEMO : 'ScarRide allowance',
      asOf,
    };
    const { id, distanceM, duration, geometry, tolls, usesTolls } = drive;
    return {
      id: `park-${lot.id}`,
      lot,
      lotFrom: mode === 'demo' ? 'demo' : 'osm',
      fee: parkingFee(lot, mode, asOf),
      drive: { id, distanceM, duration, geometry, tolls, usesTolls },
      parkMin,
      itinerary,
      totalMin: combineSourced([duration, parkMin, itinerary.doorToDoor.totalSec], () =>
        Math.round((Date.parse(itinerary.arriveAt) - start) / 60_000),
      ),
    };
  }
}

function parkingFee(lot: StationParking, mode: string, asOf: string): Sourced<number> {
  if (mode === 'demo') return { value: 30, provenance: 'demo', source: DEMO, asOf };
  if (lot.fee === 'free')
    return { value: 0, provenance: 'estimated', source: 'OpenStreetMap says it is free', asOf };
  return {
    value: null,
    provenance: 'unavailable',
    source: lot.fee === 'charged' ? 'OpenStreetMap: there is a fee' : 'Fee not known',
    asOf,
  };
}

/** One made-up car park, a third of the way along. */
function demoLots(from: LngLat, to: LngLat): StationParking[] {
  if (haversine(from, to) < 3000) return [];
  return [
    {
      id: 'demo',
      at: [from[0] + (to[0] - from[0]) * 0.35, from[1] + (to[1] - from[1]) * 0.35],
      station: 'Demo P1',
      stationM: 60,
      name: 'Demo car park',
      forStation: true,
      fee: 'charged',
      capacity: 120,
    },
  ];
}
