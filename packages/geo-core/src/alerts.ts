import { haversine } from './polyline.js';
import type { LngLat } from './maps.js';
import type { Provenance } from './provenance.js';

/**
 * Travel alerts (R6, R13): rain, waterlogging, events, strikes, closures and crowding. They come
 * from official notices, an official warning feed, riders' reports that a moderator has checked,
 * or, in Demo mode, the replay engine.
 */
export const ALERT_KINDS = [
  'weather',
  'waterlogging',
  'event',
  'closure',
  'strike',
  'crowd',
  'service',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const SEVERITIES = ['info', 'warn', 'severe'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Bilingual {
  en: string;
  hi: string;
}

export interface TravelAlert {
  id: string;
  kind: AlertKind;
  severity: Severity;
  title: Bilingual;
  text: Bilingual;
  /** When it applies. */
  from: string;
  until: string;
  /** Where. With neither `near` nor `lines` it is for the whole city. */
  near?: { at: LngLat; radiusM: number };
  /** Line names, as shown to riders. */
  lines?: string[];
  /** Roads here should be avoided (waterlogging, closure). */
  avoid?: true;
  source: { name: string; url?: string };
  provenance: Provenance;
}

const RANK: Record<Severity, number> = { severe: 0, warn: 1, info: 2 };

/** The worst first, then the newest. */
export const sortAlerts = (a: readonly TravelAlert[]) =>
  [...a].sort((x, y) => RANK[x.severity] - RANK[y.severity] || y.from.localeCompare(x.from));

export const inForce = (a: TravelAlert, from: number, until = from) =>
  Date.parse(a.from) <= until && Date.parse(a.until) >= from;

/** Shortest distance from a point to a path, in metres. */
export function distanceToPath(p: LngLat, path: readonly LngLat[]): number {
  let best = Infinity;
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 111_320;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    if (!a) continue;
    const b = path[i + 1];
    if (!b) {
      best = Math.min(best, haversine(p, a));
      continue;
    }
    const [ax, ay] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky];
    const [dx, dy] = [(b[0] - a[0]) * kx, (b[1] - a[1]) * ky];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** The alerts that matter for one trip. */
export function alertsForTrip(
  alerts: readonly TravelAlert[],
  trip: { path: readonly LngLat[]; lines: readonly string[]; from: number; until: number },
): TravelAlert[] {
  return sortAlerts(
    alerts.filter((a) => {
      if (!inForce(a, trip.from, trip.until)) return false;
      if (!a.near && !a.lines) return true;
      if (a.lines?.some((l) => trip.lines.includes(l))) return true;
      return !!a.near && distanceToPath(a.near.at, trip.path) <= a.near.radiusM;
    }),
  );
}

/** Points a road route should keep away from. */
export const toAvoid = (alerts: readonly TravelAlert[], at: number): LngLat[] =>
  alerts.flatMap((a) => (a.avoid && a.near && inForce(a, at) ? [a.near.at] : []));
