import type { AlertKind, Bilingual, Severity, TravelAlert } from './alerts.js';
import type { LngLat } from './maps.js';
import type { TransitItinerary, TransitLeg } from './transit.js';

/**
 * The realtime replay engine (brief §9.1): a scripted day on the made-up Demo network, with
 * delays, cancellations, crowds and alerts. It is a pure function of (scenario, minute), so a demo
 * can be repeated exactly, and the server keeps nothing about who is watching.
 */
export const CROWD_LEVELS = ['low', 'medium', 'high'] as const;
export type CrowdLevel = (typeof CROWD_LEVELS)[number];

interface During {
  /** Minutes after the scenario starts. Without `until` it lasts to the end. */
  from: number;
  until?: number;
}
export type ReplayEvent = During &
  (
    | { type: 'delay'; line: string; minutes: number }
    | { type: 'cancel'; line: string }
    | { type: 'crowd'; line: string; level: CrowdLevel }
    | {
        type: 'alert';
        id: string;
        kind: AlertKind;
        severity: Severity;
        title: Bilingual;
        text: Bilingual;
        lines?: string[];
        /** As a fraction of the way along the trip that is being looked at. */
        place?: { along: number; radiusM: number };
        avoid?: boolean;
      }
  );

export interface Scenario {
  id: string;
  title: Bilingual;
  about: Bilingual;
  /** "18:10", India time. */
  startAt: string;
  events: ReplayEvent[];
}

/** What the rider's phone sends along in Demo mode. */
export interface ReplayPosition {
  scenario: string;
  minute: number;
}

export interface ServiceState {
  delayMin: Record<string, number>;
  cancelled: string[];
  crowd: Record<string, CrowdLevel>;
}

const on = (e: During, minute: number) =>
  minute >= e.from && (e.until === undefined || minute < e.until);

/** How the lines run at this minute. */
export function serviceAt(s: Scenario, minute: number): ServiceState {
  const state: ServiceState = { delayMin: {}, cancelled: [], crowd: {} };
  for (const e of s.events) {
    if (!on(e, minute)) continue;
    if (e.type === 'delay') state.delayMin[e.line] = e.minutes;
    if (e.type === 'cancel') state.cancelled.push(e.line);
    if (e.type === 'crowd') state.crowd[e.line] = e.level;
  }
  return state;
}

/** The alerts at this minute. `startedAt` is when the scenario's minute 0 was, or will be. */
export function alertsAt(
  s: Scenario,
  minute: number,
  startedAt: number,
  trip?: { from: LngLat; to: LngLat },
): TravelAlert[] {
  return s.events.flatMap((e): TravelAlert[] => {
    if (e.type !== 'alert' || !on(e, minute)) return [];
    const place = e.place;
    if (place && !trip) return [];
    return [
      {
        id: `${s.id}-${e.id}`,
        kind: e.kind,
        severity: e.severity,
        title: e.title,
        text: e.text,
        from: new Date(startedAt + e.from * 60_000).toISOString(),
        until: new Date(startedAt + (e.until ?? 12 * 60) * 60_000).toISOString(),
        ...(e.lines ? { lines: e.lines } : {}),
        ...(place && trip
          ? {
              near: {
                at: [
                  trip.from[0] + (trip.to[0] - trip.from[0]) * place.along,
                  trip.from[1] + (trip.to[1] - trip.from[1]) * place.along,
                ] as const,
                radiusM: place.radiusM,
              },
            }
          : {}),
        ...(e.avoid ? { avoid: true as const } : {}),
        source: { name: 'ScarRide demo scenario (simulated)' },
        provenance: 'demo',
      },
    ];
  });
}

/** Minutes at which something changes, for a "next" button. */
export function changesOf(s: Scenario): number[] {
  const at = new Set<number>([0]);
  for (const e of s.events) {
    at.add(e.from);
    if (e.until !== undefined) at.add(e.until);
  }
  return [...at].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// What a change means for the trip someone has picked
// ---------------------------------------------------------------------------

const rides = (it: TransitItinerary) =>
  it.legs.filter((l): l is Extract<TransitLeg, { kind: 'ride' }> => l.kind === 'ride');
/** Same lines between the same stops. */
export const ridesKey = (it: TransitItinerary) =>
  rides(it)
    .map((l) => `${l.line.shortName ?? l.line.name}:${l.from.name}>${l.to.name}`)
    .join('|');

export type TripChange =
  /** Still runs, but gets there later (or earlier, below 0). */
  | { kind: 'moved'; minutes: number; now: TransitItinerary; better?: TransitItinerary }
  /** Doesn't run any more. `instead` gets there first of what is left. */
  | { kind: 'gone'; instead?: TransitItinerary };

/** A change of less than this is not worth a message. */
const WORTH_MIN = 2;
/** Another way has to be this much faster before we suggest to switch. */
const SWITCH_MIN = 4;

export function tripChange(
  chosen: TransitItinerary,
  fresh: readonly TransitItinerary[],
): TripChange | null {
  const first = [...fresh].sort((a, b) => Date.parse(a.arriveAt) - Date.parse(b.arriveAt))[0];
  const now = fresh.find((it) => ridesKey(it) === ridesKey(chosen));
  if (!now) return { kind: 'gone', ...(first ? { instead: first } : {}) };
  const minutes = Math.round((Date.parse(now.arriveAt) - Date.parse(chosen.arriveAt)) / 60_000);
  if (Math.abs(minutes) < WORTH_MIN) return null;
  const gain = first ? (Date.parse(now.arriveAt) - Date.parse(first.arriveAt)) / 60_000 : 0;
  return {
    kind: 'moved',
    minutes,
    now,
    ...(first && first !== now && gain >= SWITCH_MIN ? { better: first } : {}),
  };
}
