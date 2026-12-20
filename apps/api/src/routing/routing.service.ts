import {
  inBBox,
  RoutingError,
  type LngLat,
  type MapProfile,
  type Place,
  type ReplayPosition,
  type PlacesProvider,
  type RoadRoute,
  type RouteRequest,
  type RoutingProvider,
  type Sourced,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import type { Budgets, Region } from '@scarride/config';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import { nowIso } from './http.js';
import type { TollService } from './tolls.js';

export interface RoutingDeps {
  maps: MapPlatformService;
  tolls: TollService;
  budgets: Budgets;
  routers: Partial<Record<MapProfile, RoutingProvider>>;
  places: Partial<Record<MapProfile, PlacesProvider>>;
  /** Flooded or closed points on the way (alerts). */
  avoid?: (
    regionId: string,
    at: number,
    replay: ReplayPosition | undefined,
    trip: { from: LngLat; to: LngLat },
  ) => Promise<LngLat[]>;
  now?: () => number;
}

/** A route plus how it compares with the fastest one. */
export interface RouteOption extends RoadRoute {
  fastest: boolean;
  tollFree: boolean;
}

export interface RoutesResult {
  profile: MapProfile;
  regionId: string;
  trafficAware: boolean;
  options: RouteOption[];
  /** How many flooded or closed points these routes keep away from. */
  avoided?: number;
  /** "Toll-free adds 9 min, saves ₹85" (brief §5.3). Present when the fastest route uses tolls. */
  tollFreeComparison?:
    | {
        tollFreeId: string;
        extraMinutes: number;
        saves: Sourced<number>;
      }
    | { tollFreeId: null; reason: 'no-toll-free-route' };
}

/** Points may sit a little outside the pack (e.g. an airport at the edge). */
const BBOX_MARGIN = 0.02;

export class RoutingService {
  private readonly searchLimiter: RateLimiter;
  private readonly routeLimiter: RateLimiter;
  private readonly now: () => number;

  constructor(private readonly deps: RoutingDeps) {
    this.searchLimiter = new RateLimiter(
      deps.budgets.rateLimits.placeSearchesPerMinutePerIp,
      60_000,
    );
    this.routeLimiter = new RateLimiter(deps.budgets.rateLimits.routesPerMinutePerIp, 60_000);
    this.now = deps.now ?? Date.now;
  }

  allowSearch(ip: string) {
    return this.searchLimiter.allow(ip, this.now());
  }
  allowRoute(ip: string) {
    return this.routeLimiter.allow(ip, this.now());
  }

  /** The session's profile and region; Google calls also need budget left. */
  private context(sessionId: string, googleMetric: string) {
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    if (s.profile === 'G' && !this.deps.maps.spendGoogle(googleMetric)) {
      // Never answer a Google map with open-map data: the browser must switch maps.
      throw new RoutingError(
        'profile-unavailable',
        'Google is over its monthly cap or switched off',
      );
    }
    return s;
  }

  private placesFor(profile: MapProfile): PlacesProvider {
    const p = this.deps.places[profile];
    if (!p) throw new RoutingError('profile-unavailable', `No place search for profile ${profile}`);
    return p;
  }

  async search(
    sessionId: string,
    q: string,
    opts: { lang: string; near?: LngLat; sessionToken: string },
  ) {
    const s = this.context(sessionId, 'placesAutocomplete');
    const res = await this.placesFor(s.profile).search(q, {
      ...opts,
      bbox: this.padded(s.region),
      limit: 8,
    });
    return { profile: res.profile, ...res.data };
  }

  async details(
    sessionId: string,
    id: string,
    opts: { lang: string; sessionToken: string },
  ): Promise<{ profile: MapProfile; place: Place | null }> {
    const s = this.context(sessionId, 'placeDetails');
    const res = await this.placesFor(s.profile).details(id, opts);
    return { profile: res.profile, place: res.data };
  }

  async reverse(
    sessionId: string,
    at: LngLat,
    lang: string,
  ): Promise<{ profile: MapProfile; place: Place | null }> {
    const s = this.context(sessionId, 'geocoding');
    if (!inBBox(at, this.padded(s.region)))
      throw new RoutingError('outside-region', 'This point is outside the area this map covers');
    const res = await this.placesFor(s.profile).reverse(at, { lang });
    return { profile: res.profile, place: res.data };
  }

  private padded(r: Region): [number, number, number, number] {
    const [w, s, e, n] = r.bbox;
    return [w - BBOX_MARGIN, s - BBOX_MARGIN, e + BBOX_MARGIN, n + BBOX_MARGIN];
  }

  async routes(
    sessionId: string,
    asked: RouteRequest & { replay?: ReplayPosition | undefined },
  ): Promise<RoutesResult> {
    const { replay, ...req } = asked;
    if (req.stops.length < 2 || req.stops.length > 5)
      throw new RoutingError('too-many-stops', 'Use From, To and up to 3 stops');
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    const box = this.padded(s.region);
    if (!req.stops.every((p) => inBBox(p, box))) {
      throw new RoutingError('outside-region', `Every stop must be in or near ${s.region.name.en}`);
    }
    const router = this.deps.routers[s.profile];
    if (!router)
      throw new RoutingError('profile-unavailable', `No routing for profile ${s.profile}`);
    if (s.profile === 'G' && !this.deps.maps.spendGoogle('routes')) {
      throw new RoutingError(
        'profile-unavailable',
        'Google is over its monthly cap or switched off',
      );
    }

    const asOf = nowIso();
    const withTolls = (rs: RoadRoute[]) =>
      s.profile === 'O'
        ? rs.map((r) => this.deps.tolls.apply(r, s.region.id, req.mode, req.lang, asOf))
        : rs;

    // Only our own road engine can keep away from a point.
    const [first, last] = [req.stops[0], req.stops.at(-1)];
    const avoid =
      s.profile === 'O' && first && last && this.deps.avoid
        ? await this.deps.avoid(
            s.region.id,
            req.time.type === 'now' ? this.now() : Date.parse(req.time.at),
            replay,
            { from: first, to: last },
          )
        : [];
    let avoided = avoid.length;
    const find = async (r: RouteRequest) => {
      if (!avoided) return (await router.route(r)).data;
      try {
        return (await router.route({ ...r, avoid })).data;
      } catch (err) {
        // No way around it: the ordinary way, and the alert stays on the screen.
        if (!(err instanceof RoutingError) || err.code !== 'no-route') throw err;
        avoided = 0;
        return (await router.route(r)).data;
      }
    };
    const main = withTolls(await find(req));
    let all = main;
    const fastest0 = [...main].sort((a, b) => (a.duration.value ?? 0) - (b.duration.value ?? 0))[0];
    let comparison: RoutesResult['tollFreeComparison'];

    // Toll-free alternative (brief §5.3): only worth a second request when the best route uses tolls.
    if (!req.avoidTolls && req.mode !== 'walk' && fastest0?.usesTolls) {
      let free: RoadRoute | undefined = main.find((r) => !r.usesTolls);
      if (!free) {
        if (s.profile === 'G' && !this.deps.maps.spendGoogle('routes')) {
          free = undefined;
        } else {
          try {
            free = withTolls(await find({ ...req, avoidTolls: true })).find((r) => !r.usesTolls);
            if (free) {
              free = { ...free, id: `${free.id}-tollfree` };
              all = [...main, free];
            }
          } catch (err) {
            if (!(err instanceof RoutingError) || err.code !== 'no-route') throw err;
          }
        }
      }
      if (free) {
        const extraMinutes = Math.round(
          ((free.duration.value ?? 0) - (fastest0.duration.value ?? 0)) / 60,
        );
        const saves: Sourced<number> =
          fastest0.tolls.value === null || free.tolls.value === null
            ? { value: null, provenance: 'unavailable', source: 'Toll fee not available', asOf }
            : {
                value: fastest0.tolls.value - free.tolls.value,
                provenance: fastest0.tolls.provenance,
                source: fastest0.tolls.source,
                asOf: fastest0.tolls.asOf,
                ...(fastest0.tolls.method ? { method: fastest0.tolls.method } : {}),
              };
        comparison = { tollFreeId: free.id, extraMinutes, saves };
      } else {
        comparison = { tollFreeId: null, reason: 'no-toll-free-route' };
      }
    }

    const sorted = [...all].sort((a, b) => (a.duration.value ?? 0) - (b.duration.value ?? 0));
    const fastestId = sorted[0]?.id;
    return {
      profile: s.profile,
      regionId: s.region.id,
      trafficAware: router.hasLiveTraffic && req.mode !== 'walk',
      options: sorted.map((r) => ({ ...r, fastest: r.id === fastestId, tollFree: !r.usesTolls })),
      ...(avoided ? { avoided } : {}),
      ...(comparison ? { tollFreeComparison: comparison } : {}),
    };
  }
}
