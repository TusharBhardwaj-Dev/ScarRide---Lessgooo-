import type { LngLat } from './maps.js';
import { decodePolyline, haversine } from './polyline.js';
import type { TransitItinerary, TransitLeg } from './transit.js';

/**
 * Cuts a public transport trip into the scenes of the "Play trip" preview (Phase 5 slice 5).
 * A scene only says where the marker goes and for how long it is shown. The speed is for show:
 * nothing here claims to know where a vehicle is at a given minute.
 */

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
type Walk = Extract<TransitLeg, { kind: 'walk' }>;

export type PreviewScene = {
  /** Where the marker goes. One point means it stands still. */
  path: LngLat[];
  /** Seconds on screen, long enough to read the caption. */
  showSec: number;
} & (
  | { kind: 'start' }
  /** `to` is null for the last walk, to the destination. */
  | { kind: 'walk'; walk: Walk; to: string | null }
  | { kind: 'board'; ride: Ride; change: boolean }
  | { kind: 'ride'; ride: Ride }
  | { kind: 'arrive' }
);

/** Shorter walks than this are inside the station. */
const MIN_WALK_M = 30;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The line the map draws. Without one the marker waits at the end: no line is made up. */
function pathOf(l: TransitLeg): LngLat[] {
  const points = decodePolyline(l.geometry.polyline, l.geometry.precision);
  return points.length ? points : [l.to.location];
}

export function previewScenes(it: TransitItinerary): PreviewScene[] {
  const first = it.legs[0];
  const last = it.legs.at(-1);
  if (!first || !last) return [];
  const scenes: PreviewScene[] = [{ kind: 'start', path: pathOf(first).slice(0, 1), showSec: 1.5 }];
  let prev: Ride | undefined;
  it.legs.forEach((l, i) => {
    const next = it.legs.slice(i + 1).find((x): x is Ride => x.kind === 'ride');
    if (l.kind === 'walk') {
      // Between platforms of one station this is the change itself, not a walk to show.
      const inside = prev && next && prev.to.name === next.from.name;
      if (l.distanceM >= MIN_WALK_M && !inside)
        scenes.push({
          kind: 'walk',
          walk: l,
          to: next ? next.from.name : null,
          path: pathOf(l),
          showSec: clamp(l.distanceM / 250, 2, 4),
        });
      return;
    }
    const path = pathOf(l);
    scenes.push(
      { kind: 'board', ride: l, change: !!prev, path: path.slice(0, 1), showSec: 3 },
      {
        kind: 'ride',
        ride: l,
        path,
        showSec: clamp(2 + 0.6 * (l.intermediateStops.length + 1), 3, 10),
      },
    );
    prev = l;
  });
  scenes.push({ kind: 'arrive', path: pathOf(last).slice(-1), showSec: 0 });
  return scenes;
}

/** Returns the point at a fraction (0 to 1) of a line's length. */
export function alongLine(line: readonly LngLat[]): (fraction: number) => LngLat {
  const start = line[0];
  if (!start) throw new Error('alongLine needs at least one point');
  const upTo = [0];
  for (let i = 1; i < line.length; i++)
    upTo.push((upTo[i - 1] as number) + haversine(line[i - 1] as LngLat, line[i] as LngLat));
  const total = upTo.at(-1) as number;
  return (fraction) => {
    const want = clamp(fraction, 0, 1) * total;
    const i = upTo.findIndex((d) => d >= want);
    if (i <= 0) return start;
    const a = line[i - 1] as LngLat;
    const b = line[i] as LngLat;
    const from = upTo[i - 1] as number;
    const t = (want - from) / ((upTo[i] as number) - from);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
}
