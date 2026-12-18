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

// Provider interfaces (brief §3.1) live in routing.ts (places, roads, tolls) and
// arrive by phase: transit in Phase 4.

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
