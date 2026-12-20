import type { LngLat } from './maps.js';
import type { Sourced } from './provenance.js';

/**
 * Cabs and autos (Phase 6, ADR-010). Prices are one of three things: a range worked out from
 * the fares an authority has notified (Estimated), a partner's own quote (Live, none today),
 * or the Demo Cab Network (Demo). Ride apps do not share their prices with ScarRide.
 */
export const CAB_KINDS = ['auto', 'taxi', 'cab', 'bike'] as const;
export type CabKind = (typeof CAB_KINDS)[number];

/** A notified fare, or a made-up one for the demo. */
export interface FareRule {
  minimum: { fare: number; km: number };
  perKm: number;
  /** Dearer rate for air-conditioned taxis. */
  perKmAc?: number | undefined;
  waitingPerMin?: number | undefined;
  /** India time, "23:00" to "05:00". */
  night?: { from: string; to: string; times: number } | undefined;
  taxPct?: number | undefined;
  noSurge?: true | undefined;
}

const minutesOf = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
/** Minutes after midnight in India. */
export const istMinutes = (at: number) => Math.floor((at / 60_000 + 330) % 1440);

export function isNight(rule: Pick<FareRule, 'night'>, at: number): boolean {
  if (!rule.night) return false;
  const [from, to, t] = [minutesOf(rule.night.from), minutesOf(rule.night.to), istMinutes(at)];
  return from > to ? t >= from || t < to : t >= from && t < to;
}

/** What the meter shows for a distance, without tolls and parking. */
export function meterFare(rule: FareRule, km: number, opts: { night: boolean; ac?: boolean }) {
  const perKm = opts.ac ? (rule.perKmAc ?? rule.perKm) : rule.perKm;
  const day = rule.minimum.fare + Math.max(0, km - rule.minimum.km) * perKm;
  return day * (opts.night ? (rule.night?.times ?? 1) : 1);
}

export interface FareRange {
  low: number;
  high: number;
}

/**
 * The range is our own method (/trust#cabs). Low: the meter for the planned distance with no
 * waiting. High: 10 % more distance, a quarter of the ride standing still, the dearer
 * air-conditioned rate and tax, where the notice has them.
 */
export const DETOUR = 1.1;
export const STANDING = 0.25;
export function fareRange(
  rule: FareRule,
  trip: { distanceM: number; durationSec: number; at: number },
): FareRange {
  const km = trip.distanceM / 1000;
  const night = isNight(rule, trip.at);
  const tax = 1 + (rule.taxPct ?? 0) / 100;
  const waiting = ((rule.waitingPerMin ?? 0) * STANDING * trip.durationSec) / 60;
  return {
    low: Math.round(meterFare(rule, km, { night })),
    high: Math.ceil((meterFare(rule, km * DETOUR, { night, ac: true }) + waiting) * tax),
  };
}

export interface CabTrip {
  from: LngLat;
  to: LngLat;
  distanceM: number;
  durationSec: number;
  /** When the ride starts, ISO. */
  at: string;
}

export const AVAILABILITY = ['good', 'moderate', 'low'] as const;
export type Availability = (typeof AVAILABILITY)[number];

export interface CabQuote {
  id: string;
  provider: { id: string; name: string };
  kind: CabKind;
  fare: Sourced<FareRange>;
  /** Minutes until a vehicle reaches the rider. */
  pickupMin: Sourced<number>;
  availability: Sourced<Availability>;
  /** Times the normal fare at busy moments; included in `fare`. */
  surge?: Sourced<number>;
  night?: true;
  /** Where the fare rule comes from. */
  basis?: {
    authority: string;
    effective: string;
    url: string;
    title: string;
    checkedOn: string;
    note?: string;
  };
  /** Can be booked here (the mock network in Demo mode). */
  bookable?: true;
}

/** One company or network that gives quotes. A real partner is added by writing one of these. */
export interface CabProvider {
  readonly id: string;
  quotes(trip: CabTrip): Promise<CabQuote[]>;
}

// ---------------------------------------------------------------------------
// Auto to or from the station, instead of a long walk
// ---------------------------------------------------------------------------

/** Door-to-station autos are planned at this speed, after a wait for one. Both are assumptions. */
export const FEEDER = { kmh: 15, waitMin: 5, minWalkM: 800, detour: 1.2 } as const;

export interface Feeder {
  /** Which walks are ridden instead. */
  first: boolean;
  last: boolean;
  savesMin: number;
  fare: FareRange;
}

/** Swaps long walks at either end for an auto. Null when it would not save two minutes. */
export function feederAuto(
  legs: readonly { kind: string; distanceM: number; departAt: unknown; arriveAt: unknown }[],
  rule: FareRule,
  at: number,
): Feeder | null {
  const swap = (leg: (typeof legs)[number] | undefined) => {
    if (leg?.kind !== 'walk' || leg.distanceM < FEEDER.minWalkM) return null;
    const distanceM = leg.distanceM * FEEDER.detour;
    const rideMin = (distanceM / 1000 / FEEDER.kmh) * 60;
    const walkMin =
      (Date.parse(leg.arriveAt as string) - Date.parse(leg.departAt as string)) / 60_000;
    const saves = walkMin - rideMin - FEEDER.waitMin;
    if (!(saves >= 2)) return null;
    return { saves, fare: fareRange(rule, { distanceM, durationSec: rideMin * 60, at }) };
  };
  if (!legs.some((l) => l.kind === 'ride')) return null;
  const first = swap(legs[0]);
  const last = swap(legs.at(-1));
  if (!first && !last) return null;
  const add = (k: keyof FareRange) => (first?.fare[k] ?? 0) + (last?.fare[k] ?? 0);
  return {
    first: !!first,
    last: !!last,
    savesMin: Math.round((first?.saves ?? 0) + (last?.saves ?? 0)),
    fare: { low: add('low'), high: add('high') },
  };
}
