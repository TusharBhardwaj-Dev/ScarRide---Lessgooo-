import type { LngLat } from './maps.js';
import { decodePolyline, haversine } from './polyline.js';
import { linePath, pointAt, seeded, wayOf, type Fix } from './track.js';
import type { LineWay, TransitItinerary, TransitLeg } from './transit.js';

/**
 * A made-up rider whose phone gives made-up positions, to test live guidance and to show it in
 * Demo mode. The tracker gets only `fixes`; `truth` is for judging it afterwards.
 *
 * The error figures are assumptions (docs/field-test/simulated-test.md). No published figures
 * for phones inside metro trains were found, and nobody has measured them for ScarRide.
 */

export const GPS_PROFILES = ['good', 'train', 'poor', 'tunnel', 'screen-off'] as const;
export type GpsProfile = (typeof GPS_PROFILES)[number];
export const SIM_SCENARIOS = ['plan', 'missed', 'wrong-train'] as const;
export type SimScenario = (typeof SIM_SCENARIOS)[number];

interface Noise {
  /** Typical (median) error in metres: on the move, at a station, on the street. */
  moving: number;
  station: number;
  street: number;
  /** Times the real error that the phone claims. */
  claims: number;
  /** Seconds between positions. */
  every: [number, number];
  /** Share of the time without positions, and how long one gap lasts. */
  missing: number;
  gap: [number, number];
  /** Chance that a position is a false jump. */
  jump: number;
}

const NOISE: Record<'good' | 'train' | 'poor', Noise> = {
  good: {
    moving: 10,
    station: 12,
    street: 6,
    claims: 1,
    every: [1, 1],
    missing: 0.01,
    gap: [5, 10],
    jump: 0,
  },
  train: {
    moving: 25,
    station: 45,
    street: 8,
    claims: 1,
    every: [1, 3],
    missing: 0.1,
    gap: [10, 20],
    jump: 0.001,
  },
  poor: {
    moving: 60,
    station: 80,
    street: 20,
    claims: 0.6,
    every: [2, 8],
    missing: 0.4,
    gap: [15, 90],
    jump: 0.02,
  },
};

export interface TruthEvent {
  t: number;
  kind: 'left' | 'arrived' | 'off';
  /** Which train of the trip. */
  train: number;
  /** Index in the line's stops. */
  stop: number;
  /** False while going the wrong way, or back after a missed stop. */
  planned: boolean;
}

export interface SimulatedRide {
  from: number;
  to: number;
  fixes: Fix[];
  /** The page sleeps: no positions and no clock. */
  asleep: [number, number][];
  truth: { events: TruthEvent[]; at: (t: number) => LngLat };
}

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
interface Piece {
  t0: number;
  t1: number;
  place: 'street' | 'station' | 'train';
  at: (f: number) => LngLat;
}

/** Null when the trip cannot go wrong that way, for example where the line ends. */
export function simulateRide(
  it: TransitItinerary,
  opts: { scenario: SimScenario; profile: GpsProfile; seed: number },
): SimulatedRide | null {
  const { scenario, profile, seed } = opts;
  const rand = seeded(seed);
  const between = (a: number, b: number) => a + rand() * (b - a);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

  const rides = it.legs.flatMap((l) => {
    const way = l.kind === 'ride' ? wayOf(l) : undefined;
    return l.kind === 'ride' && way ? [{ ride: l as Ride, way, ...linePath(l as Ride, way) }] : [];
  });
  const first = rides[0];
  if (!first || rides.length !== it.legs.filter((l) => l.kind === 'ride').length) return null;
  if (scenario === 'missed' && first.way.alight >= first.way.stops.length - 1) return null;
  if (scenario === 'wrong-train' && first.way.board < 1) return null;

  const pieces: Piece[] = [];
  const events: TruthEvent[] = [];
  let t = Date.parse(it.departAt);
  const from = t;
  const add = (sec: number, place: Piece['place'], at: Piece['at']) => {
    pieces.push({ t0: t, t1: t + sec * 1000, place, at });
    t += sec * 1000;
  };
  const walk = (l: TransitLeg | undefined, pace: number) => {
    if (l?.kind !== 'walk') return;
    const points = decodePolyline(l.geometry.polyline, l.geometry.precision);
    if (points.length < 2) return;
    let s = 0;
    const path = points.map((p, i) => {
      const prev = points[i - 1];
      if (prev) s += haversine(prev, p);
      return { p, s };
    });
    const sec = ((Date.parse(l.arriveAt) - Date.parse(l.departAt)) / 1000) * pace;
    add(Math.max(1, sec), 'street', (f) => pointAt(path, f * s));
  };

  /** On foot inside a station, or over to the next one. */
  const stroll = (to: LngLat) => {
    const start = pieces.at(-1)?.at(1);
    if (!start) return;
    const m = haversine(start, to);
    add(Math.max(10, m / between(0.8, 1.3)), 'station', (f) => [
      start[0] + f * (to[0] - start[0]),
      start[1] + f * (to[1] - start[1]),
    ]);
  };

  walk(it.legs[0], between(0.85, 1.05));
  rides.forEach((r, n) => {
    const { way, s, path } = r;
    // Trains never stop at exactly the point in the file.
    const halt = s.map((v) => v + between(-40, 40));
    const spot = (i: number) => pointAt(path, halt[i] ?? 0);
    const wait = (i: number, until: number) =>
      add(Math.max(5, (until - t) / 1000), 'station', () => spot(i));
    const travel = (a: number, b: number, planned: boolean) => {
      const step = a < b ? 1 : -1;
      for (let i = a; i !== b; i += step) {
        events.push({ t, kind: 'left', train: n, stop: i, planned });
        const k = Math.min(i, i + step);
        const start = halt[i] ?? 0;
        const end = halt[i + step] ?? 0;
        const dwell = Math.max(0, between(20, 45));
        // Times in the operator's file include the stop.
        const stand = way.dwellSec ? 0 : 25;
        const run = Math.max(30, ((way.runSec[k] ?? 60) - stand) * between(0.92, 1.2));
        // Speeds up, runs, slows down, each train a little differently.
        const ramp = between(0.12, 0.32);
        const peak = 1 / (1 - ramp);
        const way01 = (f: number) =>
          f < ramp
            ? (peak * f * f) / (2 * ramp)
            : f > 1 - ramp
              ? 1 - (peak * (1 - f) ** 2) / (2 * ramp)
              : peak * (f - ramp / 2);
        // Now and then a train is held between two stations.
        const held = rand() < 0.04 ? between(20, 90) : 0;
        if (held) {
          const mid = between(0.35, 0.65);
          add(run * mid, 'train', (f) => pointAt(path, start + way01(f * mid) * (end - start)));
          const here = pointAt(path, start + way01(mid) * (end - start));
          add(held, 'train', () => here);
          add(run * (1 - mid), 'train', (f) =>
            pointAt(path, start + way01(mid + f * (1 - mid)) * (end - start)),
          );
        } else add(run, 'train', (f) => pointAt(path, start + way01(f) * (end - start)));
        events.push({ t, kind: 'arrived', train: n, stop: i + step, planned });
        if (i + step !== b) add(dwell, 'station', () => spot(i + step));
      }
    };
    const off = (i: number, planned: boolean) => {
      events.push({ t, kind: 'off', train: n, stop: i, planned });
    };

    const planned = Date.parse(r.ride.departAt.value ?? '');
    const every = 'everySec' in way ? (way as LineWay & { everySec: number }).everySec : 360;
    // Trains run on time to five minutes late; a train that was missed is followed by the next.
    let leaves = planned + between(0, rand() < 0.2 ? 300 : 60) * 1000;
    stroll(spot(way.board));
    const ready = t + (n ? between(30, 120) : 30) * 1000;
    while (leaves < ready) leaves += every * 1000;
    wait(way.board, leaves);

    if (n === 0 && scenario === 'wrong-train') {
      travel(way.board, way.board - 1, false);
      off(way.board - 1, false);
      wait(way.board - 1, t + between(90, 360) * 1000);
      travel(way.board - 1, way.alight, true);
    } else {
      travel(way.board, way.alight, true);
    }
    if (n === 0 && scenario === 'missed') {
      add(between(20, 45), 'station', () => spot(way.alight));
      travel(way.alight, way.alight + 1, false);
      off(way.alight + 1, false);
      wait(way.alight + 1, t + between(90, 360) * 1000);
      travel(way.alight + 1, way.alight, false);
    }
    off(way.alight, true);
    if (n === rides.length - 1) add(between(20, 90), 'station', () => spot(way.alight));
  });
  const out = it.legs.at(-1);
  if (out?.kind === 'walk') {
    const door = decodePolyline(out.geometry.polyline, out.geometry.precision)[0];
    if (door) stroll(door);
  }
  walk(out, between(0.95, 1.2));
  const last = pieces.at(-1);
  add(60, 'street', () => last?.at(1) ?? first.ride.to.location);
  const to = t;

  const pieceAt = (when: number) => pieces.find((p) => when < p.t1) ?? (pieces.at(-1) as Piece);
  const truthAt = (when: number): LngLat => {
    const p = pieceAt(when);
    return p.at(Math.min(1, Math.max(0, (when - p.t0) / (p.t1 - p.t0))));
  };

  const noise = NOISE[profile === 'good' || profile === 'poor' ? profile : 'train'];
  const asleep: [number, number][] = [];
  if (profile === 'screen-off') {
    for (let i = 0; i < 2; i++) {
      const start = between(from + 60_000, to - 300_000);
      asleep.push([start, start + between(60, 240) * 1000]);
    }
  }
  const lefts = events.filter((e) => e.kind === 'left');
  const under: [number, number] | null =
    profile === 'tunnel' ? [(lefts[0]?.t ?? 0) - 120_000, events.at(-1)?.t ?? 0] : null;

  const fixes: Fix[] = [];
  let ex = 0;
  let ey = 0;
  let prev = from;
  let gapUntil = 0;
  for (let at = from; at < to; at += between(...noise.every) * 1000) {
    const p = pieceAt(at);
    const typical =
      p.place === 'street' ? noise.street : p.place === 'station' ? noise.station : noise.moving;
    // Errors drift: they stay alike for about half a minute.
    const keep = Math.exp(-(at - prev) / 30_000);
    const sd = typical / 1.18;
    ex = ex * keep + normal() * sd * Math.sqrt(1 - keep * keep || 1e-9);
    ey = ey * keep + normal() * sd * Math.sqrt(1 - keep * keep || 1e-9);
    const step = (at - prev) / 1000;
    prev = at;
    if (at < gapUntil) continue;
    if (p.place !== 'street') {
      const mean = (noise.gap[0] + noise.gap[1]) / 2;
      if (rand() < (noise.missing / (1 - noise.missing)) * (step / mean)) {
        gapUntil = at + between(...noise.gap) * 1000;
        continue;
      }
    }
    if (under && at >= under[0] && at <= under[1]) continue;
    if (asleep.some(([a, b]) => at >= a && at <= b)) continue;
    const jump = p.place !== 'street' && rand() < noise.jump;
    const [far, turn] = jump ? [between(200, 800), between(0, 2 * Math.PI)] : [0, 0];
    const [x, y] = truthAt(at);
    const mx = ex + normal() * 3 + far * Math.cos(turn);
    const my = ey + normal() * 3 + far * Math.sin(turn);
    fixes.push({
      t: Math.round(at),
      at: [x + mx / (Math.cos((y * Math.PI) / 180) * 111_320), y + my / 110_540],
      accuracyM: Math.round(Math.max(4, typical * 1.4 * noise.claims * Math.exp(normal() * 0.25))),
    });
  }
  return { from, to, fixes, asleep, truth: { events, at: truthAt } };
}
