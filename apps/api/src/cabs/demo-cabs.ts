import type { FareCard } from '@scarride/config';
import {
  istMinutes,
  meterFare,
  isNight,
  type Availability,
  type CabKind,
  type CabProvider,
  type CabQuote,
  type CabTrip,
  type FareRule,
  type LngLat,
  type Sourced,
} from '@scarride/geo-core';

/**
 * Demo Cab Network (brief §9.2): made-up companies with made-up supply and demand. The same
 * place and time always give the same answer, so a demonstration can be repeated. It implements
 * the same interface a real partner would. Only used when APP_MODE=demo.
 */
const SOURCE = 'Demo Cab Network (simulated)';

interface DemoCompany {
  id: string;
  name: string;
  kind: CabKind;
  /** Times the base rate, and how many vehicles it has for its demand. */
  price: number;
  supply: number;
}
export const DEMO_COMPANIES: readonly DemoCompany[] = [
  { id: 'demo-autos', name: 'Demo Autos', kind: 'auto', price: 1, supply: 1.15 },
  { id: 'demo-mini', name: 'Demo Cabs Mini', kind: 'cab', price: 1, supply: 1 },
  { id: 'demo-comfort', name: 'Demo Cabs Comfort', kind: 'cab', price: 1.3, supply: 0.8 },
  { id: 'demo-bikes', name: 'Demo Bikes', kind: 'bike', price: 1, supply: 1.3 },
];

/** Used where the city has no notified fare for the vehicle. Invented, like everything here. */
export const DEMO_BASE: Record<CabKind, FareRule> = {
  auto: { minimum: { fare: 35, km: 2 }, perKm: 15 },
  taxi: { minimum: { fare: 60, km: 2 }, perKm: 20 },
  cab: { minimum: { fare: 90, km: 3 }, perKm: 19 },
  bike: { minimum: { fare: 25, km: 2 }, perKm: 8 },
};

/** Busier than usual, by the hour in India: the two rush hours and late evening. */
const DEMAND = [
  0.5, 0.4, 0.3, 0.3, 0.4, 0.6, 0.8, 1.1, 1.5, 1.6, 1.3, 1.0, 1.0, 1.0, 1.0, 1.1, 1.2, 1.5, 1.7,
  1.6, 1.3, 1.1, 0.9, 0.7,
];
/** Fewer drivers at night. */
const SUPPLY = [
  0.5, 0.4, 0.3, 0.3, 0.4, 0.6, 0.9, 1.1, 1.2, 1.2, 1.2, 1.1, 1.1, 1.1, 1.1, 1.1, 1.2, 1.2, 1.2,
  1.2, 1.1, 1.0, 0.8, 0.6,
];
/**
 * Fare bands at busy times. Never more than twice the normal fare, the most the central
 * government's 2025 guidelines for ride apps allow.
 */
const BANDS = [
  { over: 1.65, times: 2 },
  { over: 1.45, times: 1.6 },
  { over: 1.25, times: 1.3 },
  { over: 1.1, times: 1.15 },
] as const;

/** A steady number from 0 to 1 for a text. */
export function steady(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

const SLOT_MS = 10 * 60_000;
/** About 1 km. */
const cell = ([lng, lat]: LngLat) => `${lng.toFixed(2)},${lat.toFixed(2)}`;

/** How stretched a company is here and now: 1 is normal, more means busy. */
export function pressure(at: number, from: LngLat, company: DemoCompany): number {
  const hour = istMinutes(at) / 60;
  const i = Math.floor(hour) % 24;
  const part = hour - Math.floor(hour);
  const mix = (xs: number[]) => (xs[i] ?? 1) * (1 - part) + (xs[(i + 1) % 24] ?? 1) * part;
  const area = 0.8 + 0.4 * steady(cell(from));
  const moment = 0.9 + 0.2 * steady(`${cell(from)}|${company.id}|${Math.floor(at / SLOT_MS)}`);
  return (mix(DEMAND) / mix(SUPPLY) / company.supply) * area * moment;
}

export class DemoCabNetwork implements CabProvider {
  readonly id = 'demo-cab-network';
  constructor(private readonly cards: FareCard[]) {}

  async quotes(trip: CabTrip): Promise<CabQuote[]> {
    return this.now(trip);
  }

  now(trip: CabTrip): CabQuote[] {
    const at = Date.parse(trip.at);
    const demo = <T>(value: T): Sourced<T> => ({
      value,
      provenance: 'demo',
      source: SOURCE,
      asOf: new Date().toISOString(),
      method: '/trust#demo-mode',
    });
    return DEMO_COMPANIES.map((c) => {
      const card = this.cards.find((x) => x.vehicle === c.kind);
      const rule: FareRule = card ?? DEMO_BASE[c.kind];
      const busy = pressure(at, trip.from, c);
      const surge = rule.noSurge ? 1 : (BANDS.find((b) => busy > b.over)?.times ?? 1);
      const night = isNight(rule, at);
      const tax = 1 + (rule.taxPct ?? 5) / 100;
      const fare = Math.round(
        meterFare(rule, trip.distanceM / 1000, { night }) * c.price * surge * tax,
      );
      const wait = Math.round(
        2 + 4 * busy + 3 * steady(`${c.id}|${cell(trip.from)}|${Math.floor(at / SLOT_MS)}`),
      );
      const availability: Availability = busy > 1.45 ? 'low' : busy > 1.1 ? 'moderate' : 'good';
      return {
        id: c.id,
        provider: { id: c.id, name: c.name },
        kind: c.kind,
        fare: demo({ low: fare, high: fare }),
        pickupMin: demo(wait),
        availability: demo(availability),
        ...(surge > 1 ? { surge: demo(surge) } : {}),
        ...(night ? { night: true as const } : {}),
        bookable: true as const,
      };
    });
  }
}
