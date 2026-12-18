import type { LngLat } from './maps.js';
import { haversine } from './polyline.js';

// ---------------------------------------------------------------------------
// Test rides (Phase 5 plan §4-5). Recorded on the tester's own phone, never sent anywhere
// by the app. The tester chooses whether to hand over a file, and it is trimmed first.
// ---------------------------------------------------------------------------

export interface RidePoint {
  /** Milliseconds since 1970, from the position itself. */
  t: number;
  at: LngLat;
  /** Metres, as the phone reports it. */
  accuracyM: number;
  speed: number | null;
  heading: number | null;
}

/** What the tester taps, so tracking can later be compared with what really happened. */
export const RIDE_MARKS = [
  'entrance',
  'platform',
  'train-left',
  'station-stop',
  'got-off',
  'exit',
] as const;
export type RideMark = (typeof RIDE_MARKS)[number];

export interface RideEvent {
  t: number;
  kind: RideMark | 'screen-off' | 'screen-on' | 'gps-error' | 'resumed';
  note?: string;
}

export interface RideLog {
  format: 'scarride-ride/1';
  id: string;
  /** One of the planned test rides, or "other". */
  ride: string;
  startedAt: number;
  endedAt: number | null;
  /** Browser and what it supports. No name, number or account. */
  phone: Record<string, string | boolean | number | null>;
  points: RidePoint[];
  events: RideEvent[];
}

/** Without an entrance or exit mark, this much of the way at each end is removed. */
export const TRIM_M = 200;

/**
 * Removes the tester's way to and from the metro, which could show where they live.
 * Everything before "at the entrance" and after "at the exit" goes; when a mark is missing,
 * the first or last 200 m goes instead.
 */
export function trimRide(log: RideLog): RideLog {
  const { points, events } = log;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return log;
  const latest = <T>(xs: readonly T[], test: (x: T) => boolean) => [...xs].reverse().find(test);
  const entrance = events.find((e) => e.kind === 'entrance')?.t;
  const exit = latest(events, (e) => e.kind === 'exit')?.t;
  const from = entrance ?? points.find((p) => haversine(p.at, first.at) > TRIM_M)?.t ?? Infinity;
  const to = exit ?? latest(points, (p) => haversine(p.at, last.at) > TRIM_M)?.t ?? -Infinity;
  const inside = (x: { t: number }) => x.t >= from && x.t <= to;
  const kept = points.filter(inside);
  return {
    ...log,
    startedAt: kept[0]?.t ?? log.startedAt,
    endedAt: kept[kept.length - 1]?.t ?? log.endedAt,
    points: kept,
    events: events.filter(inside),
  };
}
