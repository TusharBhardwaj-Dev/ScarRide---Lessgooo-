import type { Sourced } from './provenance.js';
import {
  doorToDoorTotal,
  type DoorToDoor,
  type TransitItinerary,
  type TransitLeg,
} from './transit.js';
import { ALLOWANCES } from './allowances.js';

/**
 * Puts a trip's parts on one clock, so that the door-to-door total is exactly the time
 * between leaving and arriving (R2).
 *
 * Engines plan to the minute: they let a rider reach the street above a metro station just as
 * the train leaves. Here the ticket and in-station allowances come before the first train, so
 * "leave at" is early enough to catch it. At a change the train time is fixed, so getting
 * through the station uses up part of the gap, and only the rest counts as waiting.
 */

type Part = Exclude<keyof DoorToDoor, 'totalSec'>;
export type PartLabel = (part: Part, seconds: number) => Sourced<number>;

const IST_MS = 330 * 60_000;
/** ISO time in India time, the zone every timetable here uses. */
export const ist = (ms: number) => new Date(ms + IST_MS).toISOString().replace(/\.\d+Z$/, '+05:30');

const span = (l: TransitLeg): [number, number] =>
  l.kind === 'walk'
    ? [Date.parse(l.departAt), Date.parse(l.arriveAt)]
    : [Date.parse(l.departAt.value ?? ''), Date.parse(l.arriveAt.value ?? '')];

export function timeTrip(
  input: TransitLeg[],
  label: PartLabel,
): Pick<TransitItinerary, 'legs' | 'departAt' | 'arriveAt' | 'walkDistanceM' | 'doorToDoor'> {
  const legs = [...input];
  const sec: Record<Part, number> = {
    walkSec: 0,
    inStationSec: 0,
    ticketingSec: 0,
    waitSec: 0,
    rideSec: 0,
  };
  const at = legs.findIndex((l) => l.kind === 'ride');
  const first = legs[at];
  if (first?.kind !== 'ride') throw new Error('a trip needs at least one ride');

  let ticketPending = true;
  /** Seconds in the station and buying a ticket before this ride. */
  const before = (l: TransitLeg) => {
    if (l.kind !== 'ride' || l.mode === 'bus') return [0, 0] as const;
    const ticket = ticketPending ? ALLOWANCES.ticketingSec : 0;
    ticketPending = false;
    return [ALLOWANCES.inStationSecPerStationRide, ticket] as const;
  };

  // Backwards from the first departure to the moment of leaving.
  const [inStation, ticket] = before(first);
  sec.inStationSec += inStation;
  sec.ticketingSec += ticket;
  let t = span(first)[0] - (inStation + ticket) * 1000;
  for (let i = at - 1; i >= 0; i--) {
    const l = legs[i];
    if (l?.kind !== 'walk') continue;
    const [a, b] = span(l);
    legs[i] = { ...l, departAt: ist(t - (b - a)), arriveAt: ist(t) };
    sec.walkSec += (b - a) / 1000;
    t -= b - a;
  }
  const leave = t;

  // Forwards from the first arrival to the destination.
  sec.rideSec += (span(first)[1] - span(first)[0]) / 1000;
  t = span(first)[1];
  for (let i = at + 1; i < legs.length; i++) {
    const l = legs[i];
    if (!l) continue;
    const [a, b] = span(l);
    if (l.kind === 'walk') {
      legs[i] = { ...l, departAt: ist(t), arriveAt: ist(t + (b - a)) };
      sec.walkSec += (b - a) / 1000;
      t += b - a;
      continue;
    }
    const gap = Math.max(0, (a - t) / 1000);
    const [s, k] = before(l);
    const station = Math.min(s, gap);
    const buying = Math.min(k, gap - station);
    sec.inStationSec += station;
    sec.ticketingSec += buying;
    sec.waitSec += gap - station - buying;
    sec.rideSec += (b - a) / 1000;
    t = b;
  }

  const part = (p: Part) => label(p, Math.round(sec[p]));
  return {
    legs,
    departAt: ist(leave),
    arriveAt: ist(t),
    walkDistanceM: Math.round(legs.reduce((m, l) => m + (l.kind === 'walk' ? l.distanceM : 0), 0)),
    doorToDoor: doorToDoorTotal({
      walkSec: part('walkSec'),
      inStationSec: part('inStationSec'),
      ticketingSec: part('ticketingSec'),
      waitSec: part('waitSec'),
      rideSec: part('rideSec'),
    }),
  };
}

/** The same trip after its legs changed, keeping the label of every part. */
export function retime(it: TransitItinerary, legs: TransitLeg[]): TransitItinerary {
  return { ...it, ...timeTrip(legs, (p, value) => ({ ...it.doorToDoor[p], value })) };
}
