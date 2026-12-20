import type { OsmPlaces, PackStations, Region } from '@scarride/config';
import {
  inBBox,
  meetCandidates,
  meetScore,
  RoutingError,
  type LngLat,
  type MeetPoint,
  type ReplayPosition,
  type TransitItinerary,
  type TransitMode,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import type { TransitService } from '../transit/transit.service.js';

export interface MeetOption {
  point: MeetPoint;
  /** One per friend, in the order they were given. */
  trips: TransitItinerary[];
  longestMin: number;
  shortestMin: number;
}
export interface MeetResult {
  mode: 'live' | 'demo' | 'off';
  options: MeetOption[];
}

export interface MeetDeps {
  maps: MapPlatformService;
  transit: TransitService;
  stations: Map<string, PackStations>;
  places: Map<string, OsmPlaces>;
  now?: () => number;
}

const minutes = (it: TransitItinerary) => Math.round((it.doorToDoor.totalSec.value ?? 0) / 60);

/** Finds a station that is fair for everyone to travel to (R10). */
export class MeetService {
  // Each question plans up to 20 trips.
  private readonly limiter = new RateLimiter(6, 60_000);
  private readonly now: () => number;

  constructor(private readonly deps: MeetDeps) {
    this.now = deps.now ?? Date.now;
  }

  allow(ip: string) {
    return this.limiter.allow(ip, this.now());
  }

  private points(region: Region, mode: string, origins: readonly LngLat[]): MeetPoint[] {
    if (mode === 'demo') {
      // Made-up places around the middle.
      const cx = origins.reduce((a, o) => a + o[0], 0) / origins.length;
      const cy = origins.reduce((a, o) => a + o[1], 0) / origins.length;
      return [
        ['Demo Square', 0, 0],
        ['Demo Garden', 0.025, 0.01],
        ['Demo Market', -0.02, 0.018],
      ].map(([name, dx, dy], i) => ({
        id: `demo-${i}`,
        name: { en: String(name) },
        at: [cx + Number(dx), cy + Number(dy)] as const,
      }));
    }
    const metro = this.deps.stations.get(region.id)?.stations ?? [];
    if (metro.length)
      return metro.flatMap((s) =>
        s.location ? [{ id: s.id, name: { en: s.name }, at: s.location as LngLat }] : [],
      );
    return (this.deps.places.get(region.area)?.railStations ?? []).map((s) => ({
      id: s.id,
      name: { en: s.name.en, ...(s.name.hi ? { hi: s.name.hi } : {}) },
      at: s.at as LngLat,
    }));
  }

  async find(
    sessionId: string,
    req: {
      origins: LngLat[];
      at: string;
      modes: TransitMode[];
      replay?: ReplayPosition | undefined;
    },
  ): Promise<MeetResult> {
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    const { mode, coverage } = this.deps.transit.status(s.region.id);
    if (coverage !== 'timetables' || (mode === 'live' && s.profile === 'G'))
      return { mode: 'off', options: [] };
    if (!req.origins.every((o) => inBBox(o, s.region.bbox)))
      throw new RoutingError('outside-region', 'Everyone must start in or near this city');
    const points = meetCandidates(req.origins, this.points(s.region, mode, req.origins));
    const options: MeetOption[] = [];
    // One place at a time, so that one question can't fill the engine.
    for (const point of points) {
      const plans = await Promise.allSettled(
        req.origins.map((from) =>
          this.deps.transit.plan(sessionId, {
            from,
            to: point.at,
            time: { type: 'depart', at: req.at },
            modes: req.modes,
            ...(req.replay ? { replay: req.replay } : {}),
          }),
        ),
      );
      const trips = plans.flatMap((p) => {
        const best =
          p.status === 'fulfilled'
            ? [...p.value.itineraries].sort(
                (a, b) => Date.parse(a.arriveAt) - Date.parse(b.arriveAt),
              )[0]
            : undefined;
        return best ? [best] : [];
      });
      if (trips.length !== req.origins.length) continue;
      const m = trips.map(minutes);
      options.push({ point, trips, longestMin: Math.max(...m), shortestMin: Math.min(...m) });
    }
    const score = (o: MeetOption) =>
      meetScore(
        o.trips.map(minutes),
        o.trips.map((t) => t.fare.value),
      );
    options.sort((a, b) => score(a) - score(b));
    return { mode: mode === 'demo' ? 'demo' : 'live', options: options.slice(0, 3) };
  }
}
