import {
  feederAuto,
  moneyFor,
  rankOptions,
  type CabKind,
  type Feeder,
  type Provenance,
  type Ranked,
} from '@scarride/geo-core';
import type { CabResult, ParkRideResult, RoutesResult, TransitResult } from './api';

/**
 * One list of every way to make a trip (brief §6.3): own vehicle, cab or auto, public transport,
 * and public transport with an auto to the station. A way whose price isn't known is listed but
 * never ranked as cheap.
 */
export interface Way {
  id: string;
  kind: 'car' | 'cab' | 'transit' | 'transit-auto' | 'park';
  /** The matching option in its own result list. */
  optionId: string;
  minutes: number;
  minutesFrom: Provenance;
  /** Null when not known: a toll, a fare, or the running cost of an own car. */
  fare: { low: number; high: number } | null;
  fareFrom: Provenance;
  changes?: number;
  walkM?: number;
  lines?: string[];
  company?: string;
  cabKind?: CabKind;
  /** The wait for a vehicle is in the time. */
  withPickup?: true;
  feeder?: Feeder;
  /** The station to park at. */
  station?: string;
  ranked: Ranked;
}

const worst = (a: Provenance, b: Provenance): Provenance => {
  const order: Provenance[] = ['live', 'official', 'scheduled', 'estimated', 'demo', 'unavailable'];
  return order.indexOf(a) > order.indexOf(b) ? a : b;
};

export function waysToGo(
  found: {
    road: RoutesResult | null;
    transit: TransitResult | null;
    cabs: CabResult | null;
    park: ParkRideResult | null;
  },
  opts: { valueOfHour: number; runningCost: number | null; at: number },
): Way[] {
  const ways: Omit<Way, 'ranked'>[] = [];
  const road = found.road?.options[0];
  if (road && road.duration.value !== null) {
    const tolls = road.tolls.provenance === 'unavailable' ? null : road.tolls.value;
    // Tolls alone would make driving look almost free.
    const cost =
      opts.runningCost === null ? null : moneyFor(tolls, road.distanceM, opts.runningCost);
    ways.push({
      id: 'car',
      kind: 'car',
      optionId: road.id,
      minutes: road.duration.value / 60,
      minutesFrom: road.duration.provenance,
      fare: cost === null ? null : { low: Math.round(cost), high: Math.round(cost) },
      fareFrom: cost === null ? 'unavailable' : 'estimated',
    });
    for (const q of found.cabs?.options ?? []) {
      const pickup = q.pickupMin.value;
      ways.push({
        id: `cab-${q.id}`,
        kind: 'cab',
        optionId: q.id,
        minutes: road.duration.value / 60 + (pickup ?? 0),
        minutesFrom:
          pickup === null
            ? road.duration.provenance
            : worst(road.duration.provenance, q.pickupMin.provenance),
        fare: q.fare.value,
        fareFrom: q.fare.provenance,
        ...(q.basis ? {} : { company: q.provider.name }),
        cabKind: q.kind,
        ...(pickup === null ? {} : { withPickup: true as const }),
      });
    }
  }
  for (const it of found.transit?.itineraries ?? []) {
    const minutes = (it.doorToDoor.totalSec.value ?? 0) / 60;
    const base = {
      optionId: it.id,
      changes: it.transfers,
      lines: it.legs.flatMap((l) => (l.kind === 'ride' ? [l.line.shortName ?? l.line.name] : [])),
    };
    const fare = it.fare.value;
    ways.push({
      ...base,
      id: `transit-${it.id}`,
      kind: 'transit',
      minutes,
      minutesFrom: it.doorToDoor.totalSec.provenance,
      fare: fare === null ? null : { low: fare, high: fare },
      fareFrom: it.fare.provenance,
      walkM: it.walkDistanceM,
    });
    const rule = found.cabs?.feeder;
    const feeder = rule && feederAuto(it.legs, rule.rule, opts.at);
    if (rule && feeder && !it.lift)
      ways.push({
        ...base,
        id: `auto-${it.id}`,
        kind: 'transit-auto',
        minutes: minutes - feeder.savesMin,
        minutesFrom: worst(it.doorToDoor.totalSec.provenance, 'estimated'),
        fare: fare === null ? null : { low: fare + feeder.fare.low, high: fare + feeder.fare.high },
        fareFrom: worst(it.fare.provenance, rule.provenance),
        feeder,
      });
  }
  for (const p of found.park?.options ?? []) {
    if (p.totalMin.value === null) continue;
    // Like for an own car: without a running cost, the drive would look free.
    const parts = [
      opts.runningCost === null
        ? null
        : moneyFor(
            p.drive.usesTolls ? p.drive.tolls.value : 0,
            p.drive.distanceM,
            opts.runningCost,
          ),
      p.fee.value,
      p.itinerary.fare.value,
    ];
    const cost = parts.reduce((a, x) => (a === null || x === null ? null : a + x), 0);
    ways.push({
      id: p.id,
      kind: 'park',
      optionId: p.id,
      minutes: p.totalMin.value,
      minutesFrom: p.totalMin.provenance,
      fare: cost === null ? null : { low: Math.round(cost), high: Math.round(cost) },
      fareFrom: cost === null ? 'unavailable' : worst(p.fee.provenance, 'estimated'),
      changes: p.itinerary.transfers,
      walkM: p.itinerary.walkDistanceM + p.lot.stationM,
      lines: p.itinerary.legs.flatMap((l) =>
        l.kind === 'ride' ? [l.line.shortName ?? l.line.name] : [],
      ),
      station: p.lot.station,
    });
  }
  const ranks = new Map(
    rankOptions(
      ways.map((w) => ({
        id: w.id,
        minutes: w.minutes,
        money: w.fare && (w.fare.low + w.fare.high) / 2,
      })),
      { valueOfHour: opts.valueOfHour },
    ).map((r) => [r.id, r]),
  );
  return ways.map((w) => ({
    ...w,
    ranked: ranks.get(w.id) ?? { id: w.id, rank: null, costToYou: null },
  }));
}

export type WaySort = 'best' | 'cheapest' | 'fastest' | 'changes' | 'walking';
export function sortWays(ways: Way[], by: WaySort): Way[] {
  const money = (w: Way) => (w.fare ? (w.fare.low + w.fare.high) / 2 : Infinity);
  const key: Record<WaySort, (w: Way) => number> = {
    best: (w) => w.ranked.rank ?? Infinity,
    cheapest: money,
    fastest: (w) => w.minutes,
    changes: (w) => w.changes ?? 0,
    walking: (w) => w.walkM ?? 0,
  };
  const diff = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  return [...ways].sort((a, b) => diff(key[by](a), key[by](b)) || a.minutes - b.minutes);
}
