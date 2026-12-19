import { ALLOWANCES } from './allowances.js';
import { ist, retime } from './times.js';
import type { TransitItinerary, TransitLeg } from './transit.js';

/**
 * Finds the next trains for a saved metro trip on the phone itself, with no connection (R9).
 *
 * It keeps the trip as planned (same stations, lines and changes) and only looks up new
 * trains. The file comes from infra/transit/timetable.mjs.
 */

export interface OfflineTimetable {
  format: 1;
  /** Pack folder the file belongs to, e.g. "in-tg-hyderabad". */
  area: string;
  feed: string;
  publisher: string;
  attribution: string;
  /** Date of the operator's file. */
  feedDate: string;
  /** First and last date it has trains for. */
  from: string;
  to: string;
  /** Service id -> the weekdays it runs (Monday first) and its dates. */
  services: Record<string, { days: number[]; from: string; to: string }>;
  /** A line and direction with its stations in order: [station code, platform]. */
  patterns: { line: string; to: string; stops: [string, string][] }[];
  /** Trains on a pattern: arrive and depart at each stop, in seconds after the first one leaves. */
  runs: { p: number; times: number[]; starts: Record<string, number[]> }[];
}

type Ride = Extract<TransitLeg, { kind: 'ride' }>;

interface Train {
  departMs: number;
  arriveMs: number;
  to: string;
  fromPlatform: string;
  toPlatform: string;
}

const DAY_MS = 86_400_000;
/**
 * Between getting off and the next train, on top of the walk. Where the trip lists no walk, the
 * change still takes time inside the station, so the in-station allowance stands in for it.
 * Checked against the live planner: it refuses the same changes.
 */
export const CHANGE_SEC = 120;
/** Days to look ahead, so that a trip after the last train finds the next morning's. */
const DAYS_AHEAD = 2;

/** Calendar date in India at a moment, "2026-12-19". */
export const istDate = (ms: number) => ist(ms).slice(0, 10);

/** True once the file has no trains left to offer. */
export const timetableEnded = (tt: Pick<OfflineTimetable, 'to'>, nowMs: number) =>
  tt.to < istDate(nowMs);

/** Trains of a line between two stations, leaving at or after a moment, soonest first. */
function trains(tt: OfflineTimetable, ride: Ride, afterMs: number): Train[] {
  const from = ride.from.station;
  const to = ride.to.station;
  if (!from || !to) return [];
  const out: Train[] = [];
  for (const run of tt.runs) {
    const pattern = tt.patterns[run.p];
    if (pattern?.line !== ride.line.name) continue;
    const a = pattern.stops.findIndex(([s]) => s === from);
    const b = pattern.stops.findIndex(([s]) => s === to);
    const board = pattern.stops[a];
    const alight = pattern.stops[b];
    const departs = run.times[a * 2 + 1];
    const arrives = run.times[b * 2];
    if (!board || !alight || a >= b || departs === undefined || arrives === undefined) continue;
    // The day before too: its last trains run after midnight.
    for (let d = -1; d <= DAYS_AHEAD; d++) {
      const date = istDate(afterMs + d * DAY_MS);
      const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
      const midnight = Date.parse(`${date}T00:00:00+05:30`);
      for (const [id, starts] of Object.entries(run.starts)) {
        const s = tt.services[id];
        if (!s?.days[weekday] || date < s.from || date > s.to) continue;
        for (const start of starts) {
          const departMs = midnight + (start + departs) * 1000;
          if (departMs < afterMs) continue;
          out.push({
            departMs,
            arriveMs: midnight + (start + arrives) * 1000,
            to: pattern.to,
            fromPlatform: board[1],
            toPlatform: alight[1],
          });
        }
      }
    }
  }
  return out.sort((x, y) => x.departMs - y.departMs || x.arriveMs - y.arriveMs);
}

const walkSec = (legs: TransitLeg[]) =>
  legs.reduce(
    (n, l) =>
      n + (l.kind === 'walk' ? (Date.parse(l.arriveAt) - Date.parse(l.departAt)) / 1000 : 0),
    0,
  );

/**
 * The saved trip again on the next trains, soonest first. Empty when none run in the next days
 * or the file has ended; null when the timetable cannot answer for this trip at all.
 */
export function nextTrips(
  it: TransitItinerary,
  tt: OfflineTimetable,
  opts: {
    afterMs: number;
    /** The rider is at the first station, so the walk there is done. */
    atStation?: boolean;
    limit: number;
  },
): TransitItinerary[] | null {
  const at = it.legs.flatMap((l, i) => (l.kind === 'ride' ? [i] : []));
  const rides = at.map((i) => it.legs[i] as Ride);
  const first = rides[0];
  if (!first || at[0] === undefined) return null;
  for (const r of rides) {
    const known = tt.patterns.some((p) => {
      const a = p.stops.findIndex(([s]) => s === r.from.station);
      return (
        p.line === r.line.name && a >= 0 && p.stops.some(([s], i) => i > a && s === r.to.station)
      );
    });
    if (r.mode !== 'metro' || !known) return null;
  }

  const lead = opts.atStation
    ? 0
    : walkSec(it.legs.slice(0, at[0])) +
      ALLOWANCES.inStationSecPerStationRide +
      ALLOWANCES.ticketingSec;
  const readyMs = opts.afterMs + lead * 1000;
  const later = rides.map((r, n) => (n === 0 ? [] : trains(tt, r, readyMs)));

  const found: { trains: Train[]; arriveMs: number }[] = [];
  for (const train of trains(tt, first, readyMs)) {
    const chain = [train];
    for (let n = 1; n < rides.length; n++) {
      const prev = chain[n - 1] as Train;
      const walk = walkSec(it.legs.slice((at[n - 1] ?? 0) + 1, at[n]));
      const ready =
        prev.arriveMs + ((walk || ALLOWANCES.inStationSecPerStationRide) + CHANGE_SEC) * 1000;
      const next = later[n]?.find((x) => x.departMs >= ready);
      if (!next) break;
      chain.push(next);
    }
    if (chain.length < rides.length) break;
    const arriveMs = (chain.at(-1) as Train).arriveMs;
    const last = found.at(-1);
    // Leaving later for the same arrival is better than waiting at the change.
    if (last && last.arriveMs >= arriveMs) found.pop();
    else if (found.length === opts.limit) break;
    found.push({ trains: chain, arriveMs });
  }

  return found.map(({ trains: chain }) => {
    const legs = [...it.legs];
    chain.forEach((train, n) => {
      const ride = rides[n] as Ride;
      const time = (label: Ride['departAt'], ms: number): Ride['departAt'] => ({
        ...label,
        value: ist(ms),
        source: tt.publisher,
        asOf: tt.feedDate,
      });
      legs[at[n] as number] = {
        ...ride,
        line: { ...ride.line, headsign: train.to },
        from: platformOf(ride.from, train.fromPlatform),
        to: platformOf(ride.to, train.toPlatform),
        departAt: time(ride.departAt, train.departMs),
        arriveAt: time(ride.arriveAt, train.arriveMs),
      };
    });
    return { ...retime(it, legs), id: `next-${(chain[0] as Train).departMs}` };
  });
}

function platformOf(stop: Ride['from'], platform: string): Ride['from'] {
  if (stop.platform === platform) return stop;
  // The stop id names the other platform, so it no longer applies.
  const moved = { ...stop, platform };
  delete moved.id;
  return moved;
}
