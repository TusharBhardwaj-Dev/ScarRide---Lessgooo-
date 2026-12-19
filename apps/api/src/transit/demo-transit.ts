import {
  ALLOWANCES,
  encodePolyline,
  haversine,
  type LngLat,
  type Sourced,
  timeTrip,
  totalFare,
  type TransitItinerary,
  type TransitLeg,
  type TransitMode,
  type TransitPlan,
  type TransitPlanRequest,
  type TransitProvider,
  type TransitStopRef,
} from '@scarride/geo-core';
import type { Region } from '@scarride/config';

/**
 * Demo transit (ADR-004, ADR-007). For each trip it lays out made-up lines near
 * From and To: a direct metro, a bus, and a metro with one change. Timetables are
 * regular (05:30 to 23:30 IST). Every name says "Demo" and every figure is labelled
 * 'demo'. Only used when APP_MODE=demo; it never answers in Live mode.
 */

const DEMO_SOURCE = 'ScarRide demo network (simulated)';
const METHOD = '/trust#demo-mode';
const WALK_MPS = 4.5 / 3.6;
/** Straight-line distance understates real walking paths. */
const WALK_DETOUR = 1.25;
/** About this far between demo stations; always an odd count so one station sits at the centre. */
const STATION_SPACING_M = 1200;
/** A transit option that needs a longer walk at either end is not worth showing. */
const MAX_WALK_M = 2500;
/** Below this, walking is the answer. */
const MIN_TRIP_M = 2000;

interface DemoLine {
  id: string;
  name: string;
  shortName: string;
  mode: TransitMode;
  color: string;
  speedMps: number;
  headwayMin: number;
  stations: { name: string; at: LngLat }[];
}

const demo = <T>(value: T, asOf: string): Sourced<T> => ({
  value,
  provenance: 'demo',
  source: DEMO_SOURCE,
  asOf,
  method: METHOD,
});

/** Point a fraction t of the way from a to b, shifted sideways by `side` metres. */
function along(a: LngLat, b: LngLat, t: number, side = 0): LngLat {
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  if (!side) return [x, y];
  const mPerLat = 111_320;
  const mPerLng = mPerLat * Math.cos((y * Math.PI) / 180);
  const dx = (b[0] - a[0]) * mPerLng;
  const dy = (b[1] - a[1]) * mPerLat;
  const len = Math.hypot(dx, dy) || 1;
  return [x + ((-dy / len) * side) / mPerLng, y + ((dx / len) * side) / mPerLat];
}

function line(
  id: string,
  name: string,
  mode: TransitMode,
  color: string,
  speedKmh: number,
  headwayMin: number,
  path: LngLat[],
): DemoLine {
  // Stations about every STATION_SPACING_M along the path, keeping the path's corners.
  const stations: LngLat[] = [];
  path.forEach((p, k) => {
    const next = path[k + 1];
    stations.push(p);
    if (!next) return;
    const n = Math.max(1, Math.round(haversine(p, next) / STATION_SPACING_M));
    for (let i = 1; i < n; i++) stations.push(along(p, next, i / n));
  });
  return {
    id,
    name,
    shortName: id,
    mode,
    color,
    speedMps: speedKmh / 3.6,
    headwayMin,
    stations: stations.map((at, i) => ({ name: `Demo ${id}${i + 1}`, at })),
  };
}

/** Made-up lines for one trip, as rides (line, board index, alight index). */
function tripOptions(from: LngLat, to: LngLat): Hop[][] {
  const d = haversine(from, to);
  // Boarding and alighting stops sit a short walk from each end.
  const walk = Math.min(700, d * 0.15);
  const s = along(from, to, walk / d, 250);
  const e = along(from, to, 1 - walk / d, -250);
  const ride = (l: DemoLine): Hop[] => [{ line: l, from: 0, to: l.stations.length - 1 }];
  const metroA = line('A', 'Demo Line A', 'metro', '#B45309', 34, 6, [s, e]);
  const busC = line('C', 'Demo Bus C', 'bus', '#047857', 18, 12, [
    along(from, to, walk / d, -300),
    along(from, to, 0.5, 900),
    along(from, to, 1 - walk / d, 300),
  ]);
  // Metro with one change at an interchange off to one side.
  const x = along(from, to, 0.5, Math.min(2500, d * 0.25));
  const metroB1 = line('B', 'Demo Line B', 'metro', '#1D4ED8', 34, 6, [s, x]);
  const metroD2 = line('D', 'Demo Line D', 'metro', '#9D174D', 34, 8, [x, e]);
  return [
    ride(metroA),
    ride(busC),
    [
      { line: metroB1, from: 0, to: metroB1.stations.length - 1 },
      { line: metroD2, from: 0, to: metroD2.stations.length - 1 },
    ],
  ];
}

function station(l: DemoLine, i: number) {
  const st = l.stations[i];
  if (!st) throw new Error(`Demo line ${l.id} has no station ${i}`);
  return st;
}

/** Fare slabs by ride distance, made up for the demo. */
function demoFare(m: number) {
  return m < 2000 ? 10 : m < 5000 ? 20 : m < 12000 ? 30 : m < 21000 ? 40 : 50;
}

/** First departure at or after `t` on a timetable running 05:30 to 23:30 IST. */
function nextDeparture(t: number, headwayMin: number): number | null {
  const IST = 5.5 * 3600_000;
  const day = Math.floor((t + IST) / 86400_000) * 86400_000 - IST;
  const first = day + 5.5 * 3600_000;
  const last = day + 23.5 * 3600_000;
  const h = headwayMin * 60_000;
  const at = t <= first ? first : first + Math.ceil((t - first) / h) * h;
  return at <= last ? at : null;
}

interface DemoPlace {
  name: string;
  at: LngLat;
  /** A made-up street entrance is shown only at metro stations. */
  metro?: boolean;
}
const entranceOf = (p: DemoPlace) =>
  p.metro
    ? {
        entrance: {
          arm: 'A',
          kinds: ['lift', 'stairs'] as ('lift' | 'stairs')[],
          location: p.at,
        },
      }
    : {};

interface Hop {
  line: DemoLine;
  from: number;
  to: number;
}

export class DemoTransitProvider implements TransitProvider {
  constructor(
    _region: Region,
    private readonly now: () => number = Date.now,
  ) {}

  async plan(req: TransitPlanRequest): Promise<TransitPlan> {
    const asOf = new Date(this.now()).toISOString();
    // Short trips are a walk, not a transit ride.
    const candidates =
      haversine(req.from, req.to) < MIN_TRIP_M
        ? []
        : tripOptions(req.from, req.to).filter((hops) =>
            hops.every((h) => req.modes.includes(h.line.mode)),
          );

    const start =
      req.time.type === 'depart' ? Date.parse(req.time.at) : Date.parse(req.time.at) - 2 * 3600_000;
    const itineraries = candidates
      .map((hops, k) => this.itinerary(`demo-${k}`, hops, req, start, asOf))
      .filter((x): x is TransitItinerary => x !== null)
      .filter((x) => x.legs.every((l) => l.kind !== 'walk' || l.distanceM <= MAX_WALK_M))
      .filter(
        (x) => req.time.type === 'depart' || Date.parse(x.arriveAt) <= Date.parse(req.time.at),
      )
      .sort((a, b) => Date.parse(a.arriveAt) - Date.parse(b.arriveAt))
      .slice(0, req.limit);

    return {
      itineraries,
      sources: [
        {
          id: 'demo-network',
          publisher: DEMO_SOURCE,
          attribution: 'Simulated for demonstration. Not a real service.',
          licence: 'Synthetic',
          url: METHOD,
          feedDate: asOf.slice(0, 10),
        },
      ],
    };
  }

  private itinerary(
    id: string,
    hops: Hop[],
    req: TransitPlanRequest,
    start: number,
    asOf: string,
  ): TransitItinerary | null {
    const legs: TransitLeg[] = [];
    let t = start;
    const fares: Sourced<number>[] = [];
    const iso = (ms: number) => new Date(ms).toISOString();
    const walk = (from: DemoPlace, to: DemoPlace) => {
      const m = haversine(from.at, to.at) * WALK_DETOUR;
      const ms = Math.round(m / WALK_MPS) * 1000;
      legs.push({
        kind: 'walk',
        from: { name: from.name, location: from.at, ...entranceOf(from) },
        to: { name: to.name, location: to.at, ...entranceOf(to) },
        departAt: iso(t),
        arriveAt: iso(t + ms),
        distanceM: Math.round(m),
        geometry: { polyline: encodePolyline([from.at, to.at], 6), precision: 6 },
      });
      t += ms;
    };

    const first = hops[0];
    if (!first) return null;
    const metro = (h: Hop) => h.line.mode === 'metro';
    walk(
      { name: 'Start', at: req.from },
      { ...station(first.line, first.from), metro: metro(first) },
    );
    if (metro(first)) t += (ALLOWANCES.inStationSecPerStationRide + ALLOWANCES.ticketingSec) * 1000;
    for (const h of hops) {
      const dep = nextDeparture(t, h.line.headwayMin);
      if (dep === null) return null;
      const step = h.from < h.to ? 1 : -1;
      const path: { name: string; at: LngLat }[] = [];
      for (let i = h.from; i !== h.to + step; i += step) path.push(station(h.line, i));
      let m = 0;
      path.reduce((prev, cur) => ((m += haversine(prev.at, cur.at)), cur));
      const board = station(h.line, h.from);
      const alight = station(h.line, h.to);
      const ms = Math.round(m / h.line.speedMps) * 1000 + (path.length - 2) * 30_000;
      const fare = demo(demoFare(m), asOf);
      fares.push(fare);
      const terminus = station(h.line, step > 0 ? h.line.stations.length - 1 : 0);
      legs.push({
        kind: 'ride',
        mode: h.line.mode,
        line: {
          name: h.line.name,
          shortName: h.line.shortName,
          color: h.line.color,
          textColor: '#FFFFFF',
          operator: DEMO_SOURCE,
          headsign: terminus.name,
        },
        from: { name: board.name, location: board.at, ...(metro(h) ? { platform: '1' } : {}) },
        to: { name: alight.name, location: alight.at, ...(metro(h) ? { platform: '1' } : {}) },
        departAt: demo(iso(dep), asOf),
        arriveAt: demo(iso(dep + ms), asOf),
        intermediateStops: path.slice(1, -1).map((p) => p.name),
        distanceM: Math.round(m),
        geometry: {
          polyline: encodePolyline(
            path.map((p) => p.at),
            6,
          ),
          precision: 6,
        },
        fare,
        // Demo rides run from one end of a line to the other.
        ...(metro(h) && path[1]
          ? { help: { firstStop: path[1].name, lastStation: true as const } }
          : {}),
      });
      t = dep + ms;
    }
    const last = hops[hops.length - 1] ?? first;
    walk(
      { ...station(last.line, last.to), metro: metro(last) },
      { name: 'Destination', at: req.to },
    );

    return {
      id,
      ...timeTrip(legs, (_, seconds) => demo(seconds, asOf)),
      transfers: hops.length - 1,
      fare: totalFare(fares, asOf),
    };
  }
}

/** The made-up entrances all have a lift, so a trip that needs one only says so. */
export const demoLift = (it: TransitItinerary): TransitItinerary => {
  const only = (p: TransitStopRef): TransitStopRef =>
    p.entrance ? { ...p, entrance: { ...p.entrance, kinds: ['lift'] } } : p;
  return {
    ...it,
    lift: true,
    legs: it.legs.map((l) =>
      l.kind === 'walk' ? { ...l, from: only(l.from), to: only(l.to) } : l,
    ),
  };
};
