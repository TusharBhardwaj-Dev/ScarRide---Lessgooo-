import { haversine } from './polyline.js';
import type { LngLat } from './maps.js';
import type { TransitItinerary } from './transit.js';

// ---------------------------------------------------------------------------
// Reliability score (R3)
// ---------------------------------------------------------------------------

export const BANDS = ['morning', 'day', 'evening', 'night'] as const;
export type Band = (typeof BANDS)[number];

/** Morning 7 to 11, day 11 to 17, evening 17 to 21, India time. */
export function bandOf(at: number): Band {
  const h = Math.floor(at / 3_600_000 + 5.5) % 24;
  return h >= 7 && h < 11
    ? 'morning'
    : h >= 11 && h < 17
      ? 'day'
      : h >= 17 && h < 21
        ? 'evening'
        : 'night';
}

/** One finished ride, given with consent. No person and no exact time are in it. */
export interface RideRecord {
  line: string;
  band: Band;
  lateMin: number;
}

export interface Reliability {
  verdict: 'usually-on-time' | 'sometimes-late' | 'often-late';
  /** Share of rides at most 5 minutes late, 0 to 1. */
  onTime: number;
  /** Typical delay of the late ones, minutes. */
  typicalLateMin: number;
  rides: number;
}

/** Fewer rides than this say nothing, so the score stays hidden. */
export const RELIABILITY_MIN_RIDES = 30;
const LATE_MIN = 5;

export function reliability(
  records: readonly RideRecord[],
  line: string,
  band: Band,
): Reliability | null {
  const own = records.filter((r) => r.line === line && r.band === band);
  if (own.length < RELIABILITY_MIN_RIDES) return null;
  const late = own
    .map((r) => r.lateMin)
    .filter((m) => m > LATE_MIN)
    .sort((a, b) => a - b);
  const onTime = 1 - late.length / own.length;
  return {
    verdict: onTime >= 0.85 ? 'usually-on-time' : onTime >= 0.6 ? 'sometimes-late' : 'often-late',
    onTime: Math.round(onTime * 100) / 100,
    typicalLateMin: late[Math.floor(late.length / 2)] ?? 0,
    rides: own.length,
  };
}

// ---------------------------------------------------------------------------
// Meet in the middle (R10)
// ---------------------------------------------------------------------------

export interface MeetPoint {
  id: string;
  name: { en: string; hi?: string };
  at: LngLat;
}

/** Points worth checking: those that are nearly fair by straight line. */
export function meetCandidates(
  origins: readonly LngLat[],
  points: readonly MeetPoint[],
  limit = 5,
): MeetPoint[] {
  const APART_M = 1500;
  const out: MeetPoint[] = [];
  const scored = points
    .map((p) => {
      const d = origins.map((o) => haversine(o, p.at));
      return { p, cost: Math.max(...d) + d.reduce((a, x) => a + x, 0) / (2 * d.length) };
    })
    .sort((a, b) => a.cost - b.cost);
  for (const { p } of scored) {
    if (out.length === limit) break;
    if (out.every((q) => haversine(p.at, q.at) > APART_M)) out.push(p);
  }
  return out;
}

/**
 * Fair first: the longest trip counts fully, the average half, and each rupee of the dearest trip
 * 6 seconds. Nobody should travel much longer than the others.
 */
export function meetScore(minutes: readonly number[], rupees: readonly (number | null)[]): number {
  const mean = minutes.reduce((a, x) => a + x, 0) / minutes.length;
  const dearest = Math.max(0, ...rupees.map((r) => r ?? 0));
  return Math.max(...minutes) + mean / 2 + dearest / 10;
}

// ---------------------------------------------------------------------------
// Sharing a trip (R18)
// ---------------------------------------------------------------------------

export interface SharedLeg {
  /** Line name, or '' for a walk. */
  line: string;
  color?: string;
  from: string;
  to: string;
  departAt: string;
  arriveAt: string;
}
export interface SharedTrip {
  v: 1;
  from: string;
  to: string;
  departAt: string;
  arriveAt: string;
  legs: SharedLeg[];
  demo: boolean;
  /** The link stops showing the trip after this. */
  expires: string;
}

/** A shared link works until two hours after the planned arrival. */
const SHARE_AFTER_MS = 2 * 3_600_000;

export function shareTrip(
  it: TransitItinerary,
  names: { from: string; to: string },
  demo: boolean,
): SharedTrip {
  return {
    v: 1,
    ...names,
    departAt: it.departAt,
    arriveAt: it.arriveAt,
    legs: it.legs.flatMap((l, i): SharedLeg[] => {
      if (l.kind === 'walk')
        return l.distanceM < 30
          ? []
          : [
              {
                line: '',
                from: l.from.name,
                // The last walk ends at the place that was asked for.
                to: i === it.legs.length - 1 ? names.to : l.to.name,
                departAt: l.departAt,
                arriveAt: l.arriveAt,
              },
            ];
      return [
        {
          line: l.line.shortName ?? l.line.name,
          ...(l.line.color ? { color: l.line.color } : {}),
          from: l.from.name,
          to: l.to.name,
          departAt: l.departAt.value ?? it.departAt,
          arriveAt: l.arriveAt.value ?? it.arriveAt,
        },
      ];
    }),
    demo,
    expires: new Date(Date.parse(it.arriveAt) + SHARE_AFTER_MS).toISOString(),
  };
}

const str = (x: unknown, max = 120): x is string => typeof x === 'string' && x.length <= max;
const time = (x: unknown): x is string => str(x, 40) && !Number.isNaN(Date.parse(x));

/** A link can be edited by anyone, so everything in it is checked before it is shown. */
export function readSharedTrip(raw: unknown): SharedTrip | null {
  const t = raw as Partial<SharedTrip> | null;
  if (typeof t !== 'object' || t === null || t.v !== 1) return null;
  if (!str(t.from) || !str(t.to) || typeof t.demo !== 'boolean') return null;
  if (!time(t.departAt) || !time(t.arriveAt) || !time(t.expires)) return null;
  if (!Array.isArray(t.legs) || t.legs.length > 20) return null;
  const legs: SharedLeg[] = [];
  for (const l of t.legs as Partial<SharedLeg>[]) {
    if (typeof l !== 'object' || l === null) return null;
    if (!str(l.line, 60) || !str(l.from) || !str(l.to) || !time(l.departAt) || !time(l.arriveAt))
      return null;
    const color = str(l.color, 9) && /^#[0-9a-f]{6}$/i.test(l.color) ? { color: l.color } : {};
    legs.push({
      line: l.line,
      from: l.from,
      to: l.to,
      departAt: l.departAt,
      arriveAt: l.arriveAt,
      ...color,
    });
  }
  // Nobody can make a link that outlives its trip.
  const latest = Date.parse(t.arriveAt) + SHARE_AFTER_MS;
  return {
    v: 1,
    from: t.from,
    to: t.to,
    departAt: t.departAt,
    arriveAt: t.arriveAt,
    legs,
    demo: t.demo,
    expires: new Date(Math.min(latest, Date.parse(t.expires))).toISOString(),
  };
}

/** Where the trip should be by its timetable. Not where the person is. */
export function sharedPosition(
  t: SharedTrip,
  now: number,
): { state: 'before' | 'after' | 'expired' } | { state: 'on'; leg: number; waiting: boolean } {
  if (now > Date.parse(t.expires)) return { state: 'expired' };
  if (now < Date.parse(t.departAt)) return { state: 'before' };
  if (now >= Date.parse(t.arriveAt)) return { state: 'after' };
  const leg = t.legs.findIndex((l) => now < Date.parse(l.arriveAt));
  if (leg < 0) return { state: 'after' };
  return { state: 'on', leg, waiting: now < Date.parse(t.legs[leg]?.departAt ?? t.departAt) };
}
