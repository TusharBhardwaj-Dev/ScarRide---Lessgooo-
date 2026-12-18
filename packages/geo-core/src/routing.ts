import type { LngLat, MapProfile, ProfileScoped } from './maps.js';
import type { Sourced } from './provenance.js';

// ---------------------------------------------------------------------------
// Places and search (brief §3.1, §5.2). Results from one profile are shown only
// on that profile's map (ADR-002).
// ---------------------------------------------------------------------------

export interface Place {
  /** Provider id, e.g. "osm:N123" or a Google place id. */
  id: string;
  name: string;
  /** Locality, city, state: helps tell similar names apart. */
  secondary?: string;
  /** Google autocomplete gives no location; call `details` to get it. */
  location?: LngLat;
  /** Coarse kind for the icon: station, airport, street, locality, poi, address. */
  kind?: string;
}

export interface PlaceSearchOptions {
  lang: string;
  /** Bias results towards this point (map centre or the user). */
  near?: LngLat;
  /** Keep results inside the region being planned. */
  bbox?: readonly [number, number, number, number];
  /** Groups a typing session for providers that bill per session (Google). */
  sessionToken: string;
  limit?: number;
}

export interface PlacesProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  search(input: string, opts: PlaceSearchOptions): Promise<ProfileScoped<P, Sourced<Place[]>>>;
  details(
    id: string,
    opts: { lang: string; sessionToken: string },
  ): Promise<ProfileScoped<P, Place | null>>;
  reverse(at: LngLat, opts: { lang: string }): Promise<ProfileScoped<P, Place | null>>;
}

// ---------------------------------------------------------------------------
// Road routing (Phase 3). Transit arrives in Phase 4 (ADR-003).
// ---------------------------------------------------------------------------

export const ROAD_MODES = ['car', 'two-wheeler', 'walk'] as const;
export type RoadMode = (typeof ROAD_MODES)[number];

export type TripTime =
  { type: 'now' } | { type: 'depart'; at: string } | { type: 'arrive'; at: string };

export interface RouteRequest {
  /** From, optional stops, To. 2 to 5 points. */
  stops: LngLat[];
  mode: RoadMode;
  time: TripTime;
  avoidTolls: boolean;
  lang: string;
}

export interface TollPlazaCrossing {
  id: string;
  name: string;
  location: LngLat;
  /** Car, single journey, in rupees. 'official' with a source link, or 'unavailable'. */
  fee: Sourced<number>;
}

export interface RouteStep {
  instruction: string;
  distanceM: number;
  durationSec: number;
  toll?: boolean;
}

export interface RoadRoute {
  id: string;
  /** Short description, e.g. "via NH 48". */
  summary: string;
  distanceM: number;
  /** Seconds. 'live' when the provider used live traffic; 'estimated' otherwise. */
  duration: Sourced<number>;
  trafficAware: boolean;
  /** Encoded polyline. */
  geometry: { polyline: string; precision: 5 | 6 };
  usesTolls: boolean;
  tollPlazas: TollPlazaCrossing[];
  /** Total tolls in rupees: weakest label of the plaza fees; 'unavailable' if any fee is unknown. */
  tolls: Sourced<number>;
  steps: RouteStep[];
  /** For 'arrive by': when to leave. ISO time. */
  leaveAt?: string;
}

export interface RoutingProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  /** True when durations include live traffic. */
  readonly hasLiveTraffic: boolean;
  route(req: RouteRequest): Promise<ProfileScoped<P, RoadRoute[]>>;
}

export interface TransitProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  plan(
    from: LngLat,
    to: LngLat,
    opts: { departAt?: string; arriveBy?: string },
  ): Promise<ProfileScoped<P, unknown[]>>;
}

/** Errors a routing provider can raise; the API turns them into honest messages. */
export type RoutingErrorCode =
  | 'no-route'
  | 'outside-region'
  | 'too-many-stops'
  | 'provider-down'
  /** This map's profile can't answer now (e.g. Google over budget): switch maps. */
  | 'profile-unavailable'
  /** The map session is unknown or expired: ask for a new one on the same map. */
  | 'session-expired';

export class RoutingError extends Error {
  override name = 'RoutingError';
  constructor(
    readonly code: RoutingErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}
