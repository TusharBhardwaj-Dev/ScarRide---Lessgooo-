import type { Sourced } from './provenance.js';

/**
 * Map profiles (ADR-002). One profile serves a map session end to end.
 *  G = Google Maps Platform, O = open stack (MapLibre + OSM), I = India-native (evaluation only).
 */
export const MAP_PROFILES = ['G', 'O', 'I'] as const;
export type MapProfile = (typeof MAP_PROFILES)[number];

export function isMapProfile(v: unknown): v is MapProfile {
  return typeof v === 'string' && (MAP_PROFILES as readonly string[]).includes(v);
}

/** [longitude, latitude] */
export type LngLat = readonly [number, number];
/** [west, south, east, north] */
export type BBox = readonly [number, number, number, number];

/**
 * A value that came from one map profile. Renderers accept only their own
 * profile's values, so Google content can never be drawn on another map (ADR-002 §2).
 */
export interface ProfileScoped<P extends MapProfile, T> {
  readonly profile: P;
  readonly data: T;
}

export function scoped<P extends MapProfile, T>(profile: P, data: T): ProfileScoped<P, T> {
  return { profile, data };
}

export class ProfileMismatchError extends Error {
  override name = 'ProfileMismatchError';
}

/** Runtime double-check for values crossing untyped boundaries (JSON, postMessage). */
export function assertProfile<P extends MapProfile, T>(
  expected: P,
  value: ProfileScoped<MapProfile, T>,
): ProfileScoped<P, T> {
  if (value.profile !== expected) {
    throw new ProfileMismatchError(
      `Value from profile ${value.profile} cannot be used on a ${expected} map`,
    );
  }
  return value as ProfileScoped<P, T>;
}

// ---------------------------------------------------------------------------
// Provider interfaces (brief §3.1). UI and journey logic depend only on these.
// Implementations arrive by phase: geocoding/places/routing/traffic/tolls in
// Phase 3, transit in Phase 4.
// ---------------------------------------------------------------------------

export interface Place {
  id: string;
  name: string;
  address?: string;
  location: LngLat;
}

export interface GeocodingProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  geocode(
    query: string,
    opts: { lang: string; near?: LngLat },
  ): Promise<ProfileScoped<P, Sourced<Place[]>>>;
  reverse(at: LngLat, opts: { lang: string }): Promise<ProfileScoped<P, Sourced<Place | null>>>;
}

export interface PlacesProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  autocomplete(
    input: string,
    opts: { lang: string; near?: LngLat; sessionToken: string },
  ): Promise<ProfileScoped<P, Sourced<Place[]>>>;
}

export type RoadMode = 'walk' | 'cycle' | 'car' | 'motorcycle' | 'auto' | 'cab' | 'bike-taxi';

export interface RoadRoute {
  durationSec: Sourced<number>;
  distanceM: number;
  /** Encoded polyline (precision 5). */
  geometry: string;
  tollPlazas: string[];
}

export interface RoutingProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  route(
    from: LngLat,
    to: LngLat,
    opts: { mode: RoadMode; departAt?: string; avoidTolls?: boolean },
  ): Promise<ProfileScoped<P, RoadRoute[]>>;
}

export interface TransitProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  plan(
    from: LngLat,
    to: LngLat,
    opts: { departAt?: string; arriveBy?: string },
  ): Promise<ProfileScoped<P, unknown[]>>;
}

export interface TrafficProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  /** null when this profile has no live traffic (Profile O). */
  readonly hasLiveTraffic: boolean;
}

export interface TollProvider<P extends MapProfile = MapProfile> {
  readonly profile: P;
  tollsFor(route: RoadRoute): Promise<ProfileScoped<P, Sourced<number>>>;
}

/** Why a map failed; reported to the API so its circuit breaker can act. */
export type MapFailureReason =
  'script-load' | 'auth' | 'style' | 'tiles' | 'webgl' | 'timeout' | 'unknown';

/** Renderer contract. Container is a DOM element in the browser; kept generic here. */
export interface MapRenderer<P extends MapProfile = MapProfile, Container = unknown> {
  readonly profile: P;
  mount(
    container: Container,
    opts: { center: LngLat; zoom: number; bounds?: BBox; theme: 'light' | 'dark'; lang: string },
  ): Promise<void>;
  setTheme(theme: 'light' | 'dark'): void;
  destroy(): void;
  onFailure(cb: (reason: MapFailureReason, detail?: string) => void): void;
}
