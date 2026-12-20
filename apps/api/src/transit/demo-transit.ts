import {
  ALLOWANCES,
  BANDS,
  bandOf,
  encodePolyline,
  haversine,
  reliability,
  type RideRecord,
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
 * From and To: a direct metro, a bus, a metro with one change and, on longer trips,
 * a local train. Timetables are
 * regular (05:30 to 23:30 IST). Every name says "Demo" and every figure is labelled
 * 'demo'. Only used when APP_MODE=demo; it never answers in Live mode.
 */

const DEMO_SOURCE = 'ScarRide demo network (simulated)';
const METHOD = '/trust#demo-mode';
const WALK_MPS = 4.5 / 3.6;
/** Straight-line distance understates real walking paths. */
const WALK_DETOUR = 1.25;
/** About this far between demo stations. */
const STATION_SPACING_M = 1200;
/** A metro line goes on past both ends of the ride, so a stop can be missed. */
const EXTRA_STATIONS = 2;
const DWELL_SEC = 30;
/** Getting off and reaching the next platform. */
const CHANGE_SEC = 2 * 60;
/** Both lines use this name where they cross: it is one station. */
const JUNCTION = 'Demo Junction';
/** A transit option that needs a longer walk at either end is not worth showing. */
const MAX_WALK_M = 2500;
/** The demo local train runs only on trips longer than this. */
const LOCAL_TRAIN_FROM_M = 8000;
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
  /** Where the ride gets on and off. */
  board: number;
  alight: number;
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
  junction?: 'first' | 'last',
): DemoLine {
  const extra = mode === 'metro' ? EXTRA_STATIONS : 0;
  /** Stations past an end, going straight on; nearest to the end first. */
  const beyond = (end: LngLat | undefined, before: LngLat | undefined) =>
    end && before
      ? Array.from({ length: extra }, (_, i) =>
          along(before, end, 1 + ((i + 1) * STATION_SPACING_M) / haversine(before, end)),
        )
      : [];
  // Stations about every STATION_SPACING_M along the path, keeping the path's corners.
  const stations: LngLat[] = beyond(path[0], path[1]).reverse();
  path.forEach((p, k) => {
    const next = path[k + 1];
    stations.push(p);
    if (!next) return;
    const n = Math.max(1, Math.round(haversine(p, next) / STATION_SPACING_M));
    for (let i = 1; i < n; i++) stations.push(along(p, next, i / n));
  });
  const board = extra;
  const alight = stations.length - 1;
  stations.push(...beyond(path.at(-1), path.at(-2)));
  const shared = junction && (junction === 'first' ? board : alight);
  return {
    id,
    name,
    shortName: id,
    mode,
    color,
    speedMps: speedKmh / 3.6,
    headwayMin,
    stations: stations.map((at, i) => ({
      name: i === shared ? JUNCTION : `Demo ${id}${i + 1}`,
      at,
    })),
    board,
    alight,
  };
}

/** Made-up lines for one trip: each option is the lines it rides, in order. */
function tripOptions(from: LngLat, to: LngLat): DemoLine[][] {
  const d = haversine(from, to);
  // Boarding and alighting stops sit a short walk from each end.
  const walk = Math.min(700, d * 0.15);
  const s = along(from, to, walk / d, 250);
  const e = along(from, to, 1 - walk / d, -250);
  const metroA = line('A', 'Demo Line A', 'metro', '#B45309', 34, 6, [s, e]);
  const busC = line('C', 'Demo Bus C', 'bus', '#047857', 18, 12, [
    along(from, to, walk / d, -300),
    along(from, to, 0.5, 900),
    along(from, to, 1 - walk / d, 300),
  ]);
  // Metro with one change at an interchange off to one side.
  const x = along(from, to, 0.5, Math.min(2500, d * 0.25));
  const metroB1 = line('B', 'Demo Line B', 'metro', '#1D4ED8', 34, 6, [s, x], 'last');
  const metroD2 = line('D', 'Demo Line D', 'metro', '#9D174D', 34, 8, [x, e], 'first');
  const options = [[metroA], [busC], [metroB1, metroD2]];
  // A local train only pays off on a longer trip; its stations are further from the ends.
  if (d > LOCAL_TRAIN_FROM_M) {
    const ends = [along(from, to, 1100 / d, 500), along(from, to, 1 - 1100 / d, 500)];
    options.push([line('L', 'Demo Local Train', 'rail', '#4338CA', 46, 15, ends)]);
  }
  return options;
}

function station(l: DemoLine, i: number) {
  const st = l.stations[i];
  if (!st) throw new Error(`Demo line ${l.id} has no station ${i}`);
  return st;
}

/** Fare slabs by ride distance, made up for the demo. */
export function demoFare(m: number) {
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

/** Share of late rides by line and time of day, made up for the sample reliability score. */
const LATE_SHARE: Record<string, [number, number, number, number]> = {
  A: [0.08, 0.04, 0.12, 0.03],
  B: [0.1, 0.06, 0.2, 0.05],
  C: [0.45, 0.25, 0.6, 0.15],
  D: [0.12, 0.05, 0.3, 0.05],
  L: [0.25, 0.15, 0.5, 0.2],
};
const samples = new Map<string, RideRecord[]>();
function sampleRides(line: string): RideRecord[] {
  let rides = samples.get(line);
  if (!rides) {
    rides = BANDS.flatMap((band, b) =>
      Array.from({ length: 120 }, (_, i): RideRecord => {
        const late = i < 120 * (LATE_SHARE[line]?.[b] ?? 0);
        return { line, band, lateMin: late ? 6 + (i % 11) : i % 4 };
      }),
    );
    samples.set(line, rides);
  }
  return rides;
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
        : tripOptions(req.from, req.to).filter((lines) =>
            lines.every(
              (l) => req.modes.includes(l.mode) && !req.service?.cancelled.includes(l.shortName),
            ),
          );

    const at = Date.parse(req.time.at);
    const arriving = req.time.type !== 'depart';
    const itineraries = candidates
      .map((lines, k) =>
        arriving
          ? this.latest(`demo-${k}`, lines, req, at, asOf)
          : this.itinerary(`demo-${k}`, lines, req, at, asOf),
      )
      .filter((x): x is TransitItinerary => x !== null)
      .filter((x) => x.legs.every((l) => l.kind !== 'walk' || l.distanceM <= MAX_WALK_M))
      .sort((a, b) =>
        arriving
          ? Date.parse(b.departAt) - Date.parse(a.departAt)
          : Date.parse(a.arriveAt) - Date.parse(b.arriveAt),
      )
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

  /** The last departure that is still there in time. */
  private latest(
    id: string,
    lines: DemoLine[],
    req: TransitPlanRequest,
    by: number,
    asOf: string,
  ): TransitItinerary | null {
    const STEP = 3 * 60_000;
    const first = this.itinerary(id, lines, req, by - 2 * 3600_000, asOf);
    const spare = first ? by - Date.parse(first.arriveAt) : -1;
    if (!first || spare < 0) return null;
    for (let wait = spare; wait > 0; wait -= STEP) {
      const it = this.itinerary(id, lines, req, by - 2 * 3600_000 + wait, asOf);
      if (it && Date.parse(it.arriveAt) <= by) return it;
    }
    return first;
  }

  private itinerary(
    id: string,
    lines: DemoLine[],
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

    const first = lines[0];
    const last = lines.at(-1);
    if (!first || !last) return null;
    walk(
      { name: 'Start', at: req.from },
      { ...station(first, first.board), metro: first.mode === 'metro' },
    );
    if (first.mode === 'metro')
      t += (ALLOWANCES.inStationSecPerStationRide + ALLOWANCES.ticketingSec) * 1000;
    for (const [n, l] of lines.entries()) {
      if (n) t += CHANGE_SEC * 1000;
      const lateMin = req.service?.delayMin[l.shortName] ?? 0;
      // Every train runs late by this much, so the next one is an earlier train of the timetable.
      const planned = nextDeparture(t - lateMin * 60_000, l.headwayMin);
      if (planned === null) return null;
      const dep = planned + lateMin * 60_000;
      const level = req.service?.crowd[l.shortName];
      const record = reliability(sampleRides(l.shortName), l.shortName, bandOf(dep));
      const metro = l.mode === 'metro';
      const path = l.stations.slice(l.board, l.alight + 1);
      const gaps = l.stations.slice(1).map((s, i) => haversine(station(l, i).at, s.at));
      const runSec = gaps.map((m) => Math.round(m / l.speedMps));
      const ridden = gaps.slice(l.board, l.alight).reduce((a, m) => a + m, 0);
      const sec =
        runSec.slice(l.board, l.alight).reduce((a, s) => a + s, 0) + (path.length - 2) * DWELL_SEC;
      const board = station(l, l.board);
      const alight = station(l, l.alight);
      const start = station(l, 0);
      const terminus = station(l, l.stations.length - 1);
      const fare = demo(demoFare(ridden), asOf);
      fares.push(fare);
      legs.push({
        kind: 'ride',
        mode: l.mode,
        line: {
          name: l.name,
          shortName: l.shortName,
          color: l.color,
          textColor: '#FFFFFF',
          operator: DEMO_SOURCE,
          headsign: terminus.name,
        },
        from: { name: board.name, location: board.at, ...(metro ? { platform: '1' } : {}) },
        to: { name: alight.name, location: alight.at, ...(metro ? { platform: '1' } : {}) },
        departAt: demo(iso(dep), asOf),
        arriveAt: demo(iso(dep + sec * 1000), asOf),
        intermediateStops: path.slice(1, -1).map((p) => p.name),
        distanceM: Math.round(ridden),
        geometry: {
          polyline: encodePolyline(
            path.map((p) => p.at),
            6,
          ),
          precision: 6,
        },
        fare,
        ...(lateMin ? { delayMin: demo(lateMin, asOf) } : {}),
        ...(level ? { crowd: demo(level, asOf) } : {}),
        ...(record ? { reliability: demo(record, asOf) } : {}),
        ...(metro
          ? {
              // Platform 1 towards the end of the line, 2 the other way, at every demo station.
              help: {
                firstStop: station(l, l.board + 1).name,
                missed: {
                  stop: station(l, l.alight + 1).name,
                  towards: start.name,
                  platforms: ['2'],
                },
                wrongWay: {
                  stop: station(l, l.board - 1).name,
                  towards: terminus.name,
                  platforms: ['1'],
                },
              },
              demoLine: {
                stops: l.stations.map((s) => ({
                  name: s.name,
                  location: s.at,
                  platforms: { ahead: ['1'], back: ['2'] },
                })),
                towards: { ahead: terminus.name, back: start.name },
                board: l.board,
                alight: l.alight,
                runSec,
                dwellSec: DWELL_SEC,
                everySec: l.headwayMin * 60,
              },
            }
          : {}),
      });
      t = dep + sec * 1000;
    }
    walk(
      { ...station(last, last.alight), metro: last.mode === 'metro' },
      { name: 'Destination', at: req.to },
    );

    return {
      id,
      ...timeTrip(legs, (_, seconds) => demo(seconds, asOf)),
      transfers: lines.length - 1,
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
