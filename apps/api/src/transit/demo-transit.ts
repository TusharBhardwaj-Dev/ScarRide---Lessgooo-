import {
  doorToDoorTotal,
  encodePolyline,
  haversine,
  totalFare,
  type LngLat,
  type Sourced,
  type TransitItinerary,
  type TransitLeg,
  type TransitMode,
  type TransitPlan,
  type TransitPlanRequest,
  type TransitProvider,
} from '@scarride/geo-core';
import type { Region } from '@scarride/config';
import { ALLOWANCES } from './allowances.js';

/**
 * Demo network (ADR-004, ADR-007): two made-up metro lines crossing at the region
 * centre and one made-up bus route, with a regular timetable. Every name says
 * "Demo" and every figure is labelled 'demo'. Only built when APP_MODE=demo.
 */

const DEMO_SOURCE = 'ScarRide demo network (simulated)';
const METHOD = '/trust#demo-mode';
const WALK_MPS = 4.5 / 3.6;
/** Straight-line distance understates real walking paths. */
const WALK_DETOUR = 1.25;
const STATIONS_PER_LINE = 11;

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

function buildLines(region: Region): DemoLine[] {
  const [w, s, e, n] = region.bbox;
  const [cx, cy] = region.center;
  // Keep the made-up lines inside the middle 70 % of the region.
  const hx = ((e - w) / 2) * 0.7;
  const hy = ((n - s) / 2) * 0.7;
  const line = (
    id: string,
    name: string,
    mode: TransitMode,
    color: string,
    from: LngLat,
    to: LngLat,
    speedKmh: number,
    headwayMin: number,
  ): DemoLine => ({
    id,
    name,
    shortName: id,
    mode,
    color,
    speedMps: speedKmh / 3.6,
    headwayMin,
    stations: Array.from({ length: STATIONS_PER_LINE }, (_, i) => {
      const t = i / (STATIONS_PER_LINE - 1);
      return {
        name: `Demo ${id}${i + 1}`,
        at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as LngLat,
      };
    }),
  });
  return [
    line('A', 'Demo Line A', 'metro', '#B45309', [cx - hx, cy], [cx + hx, cy], 34, 6),
    line('B', 'Demo Line B', 'metro', '#1D4ED8', [cx, cy - hy], [cx, cy + hy], 34, 6),
    line('C', 'Demo Bus C', 'bus', '#047857', [cx - hx, cy - hy], [cx + hx, cy + hy], 18, 12),
  ];
}

function station(l: DemoLine, i: number) {
  const st = l.stations[i];
  if (!st) throw new Error(`Demo line ${l.id} has no station ${i}`);
  return st;
}

const nearest = (l: DemoLine, p: LngLat) =>
  l.stations.map((st, i) => ({ i, d: haversine(p, st.at) })).reduce((a, b) => (b.d < a.d ? b : a));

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

interface Hop {
  line: DemoLine;
  from: number;
  to: number;
}

export class DemoTransitProvider implements TransitProvider {
  private readonly lines: DemoLine[];
  constructor(
    region: Region,
    private readonly now: () => number = Date.now,
  ) {
    this.lines = buildLines(region);
  }

  /** The demo network as GeoJSON-ready lines, for tests and the map legend. */
  network() {
    return this.lines;
  }

  async plan(req: TransitPlanRequest): Promise<TransitPlan> {
    const asOf = new Date(this.now()).toISOString();
    const lines = this.lines.filter((l) => req.modes.includes(l.mode));
    const candidates: Hop[][] = [];
    for (const l of lines) {
      const a = nearest(l, req.from);
      const b = nearest(l, req.to);
      if (a.i !== b.i) candidates.push([{ line: l, from: a.i, to: b.i }]);
    }
    // One change at the centre, where lines A and B cross (station 6 on both).
    const [A, B] = [lines.find((l) => l.id === 'A'), lines.find((l) => l.id === 'B')];
    const mid = Math.floor(STATIONS_PER_LINE / 2);
    if (A && B) {
      for (const [p, q] of [
        [A, B],
        [B, A],
      ] as const) {
        const a = nearest(p, req.from);
        const b = nearest(q, req.to);
        if (a.i !== mid && b.i !== mid)
          candidates.push([
            { line: p, from: a.i, to: mid },
            { line: q, from: mid, to: b.i },
          ]);
      }
    }

    const start =
      req.time.type === 'depart' ? Date.parse(req.time.at) : Date.parse(req.time.at) - 2 * 3600_000;
    const itineraries = candidates
      .map((hops, k) => this.itinerary(`demo-${k}`, hops, req, start, asOf))
      .filter((x): x is TransitItinerary => x !== null)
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
    let walkM = 0;
    let waitMs = 0;
    let rideMs = 0;
    const fares: Sourced<number>[] = [];
    const iso = (ms: number) => new Date(ms).toISOString();
    const walk = (from: { name: string; at: LngLat }, to: { name: string; at: LngLat }) => {
      const m = haversine(from.at, to.at) * WALK_DETOUR;
      const ms = (m / WALK_MPS) * 1000;
      legs.push({
        kind: 'walk',
        from: { name: from.name, location: from.at },
        to: { name: to.name, location: to.at },
        departAt: iso(t),
        arriveAt: iso(t + ms),
        distanceM: Math.round(m),
        geometry: { polyline: encodePolyline([from.at, to.at], 6), precision: 6 },
      });
      walkM += m;
      t += ms;
    };

    const first = hops[0];
    if (!first) return null;
    walk({ name: 'Start', at: req.from }, station(first.line, first.from));
    for (const h of hops) {
      const dep = nextDeparture(t, h.line.headwayMin);
      if (dep === null) return null;
      waitMs += dep - t;
      const step = h.from < h.to ? 1 : -1;
      const path: { name: string; at: LngLat }[] = [];
      for (let i = h.from; i !== h.to + step; i += step) path.push(station(h.line, i));
      let m = 0;
      path.reduce((prev, cur) => ((m += haversine(prev.at, cur.at)), cur));
      const board = station(h.line, h.from);
      const alight = station(h.line, h.to);
      const ms = (m / h.line.speedMps) * 1000 + (path.length - 2) * 30_000;
      rideMs += ms;
      const fare = demo(demoFare(m), asOf);
      fares.push(fare);
      const terminus = station(h.line, step > 0 ? STATIONS_PER_LINE - 1 : 0);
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
        from: { name: board.name, location: board.at },
        to: { name: alight.name, location: alight.at },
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
      });
      t = dep + ms;
    }
    const last = hops[hops.length - 1] ?? first;
    walk(station(last.line, last.to), { name: 'Destination', at: req.to });

    // Departure is when you leave the start point; the first wait is absorbed by leaving later.
    const firstRide = legs.find((l) => l.kind === 'ride');
    const firstWalk = legs[0];
    if (firstWalk?.kind !== 'walk' || firstRide?.kind !== 'ride') return null;
    const leaveShift =
      Date.parse(firstRide.departAt.value ?? firstWalk.arriveAt) - Date.parse(firstWalk.arriveAt);
    waitMs -= leaveShift;
    const departAt = Date.parse(firstWalk.departAt) + leaveShift;
    legs[0] = {
      ...firstWalk,
      departAt: iso(departAt),
      arriveAt: iso(Date.parse(firstWalk.arriveAt) + leaveShift),
    };
    const metroRides = hops.filter((h) => h.line.mode === 'metro').length;
    return {
      id,
      departAt: iso(departAt),
      arriveAt: iso(t),
      legs,
      transfers: hops.length - 1,
      walkDistanceM: Math.round(walkM),
      fare: totalFare(fares, asOf),
      doorToDoor: doorToDoorTotal({
        walkSec: demo(Math.round(walkM / WALK_MPS), asOf),
        inStationSec: demo(metroRides * ALLOWANCES.inStationSecPerStationRide, asOf),
        ticketingSec: demo(metroRides > 0 ? ALLOWANCES.ticketingSec : 0, asOf),
        waitSec: demo(Math.round(waitMs / 1000), asOf),
        rideSec: demo(Math.round(rideMs / 1000), asOf),
      }),
    };
  }
}
