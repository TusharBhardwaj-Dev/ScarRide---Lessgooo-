import type { LngLat } from './maps.js';
import { haversine } from './polyline.js';

type Ring = readonly LngLat[];
/** An outer ring, then its holes. */
type Polygon = readonly Ring[];

/** The limits of neighbouring cities that share one map, in the order they are tried. */
export type CityLimit =
  | { id: string; inside: readonly Polygon[]; outside: readonly Polygon[] }
  /** Where the map has no boundary: a distance from the centre. */
  | { id: string; center: LngLat; km: number };

function inRing([x, y]: LngLat, ring: Ring): boolean {
  let inside = false;
  let prev = ring.at(-1);
  for (const p of ring) {
    if (prev) {
      const [xi, yi] = p;
      const [xj, yj] = prev;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    prev = p;
  }
  return inside;
}

const within = (at: LngLat, polygons: readonly Polygon[]) =>
  polygons.some(
    ([outer, ...holes]) => outer && inRing(at, outer) && !holes.some((h) => inRing(at, h)),
  );

/** The city a point is in; null when it is in none of them. */
export function cityAt(at: LngLat, limits: readonly CityLimit[]): string | null {
  const hit = limits.find((c) =>
    'km' in c
      ? haversine(at, c.center) <= c.km * 1000
      : within(at, c.inside) && !within(at, c.outside),
  );
  return hit?.id ?? null;
}
