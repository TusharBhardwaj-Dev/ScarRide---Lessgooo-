import type { Board } from './guide.js';
import type { LngLat } from './maps.js';
import { decodePolyline, haversine } from './polyline.js';
import type { RidePrompt } from './demo-ride.js';
import type { LineWay, TransitItinerary, TransitLeg } from './transit.js';

/**
 * Live guidance (Phase 5 slice 7): works out on the phone where a metro rider is and what to
 * tell them, from GPS and the timetable.
 *
 * It keeps about a thousand possible versions of the trip side by side (still waiting, on the
 * train, past the stop, on a train the wrong way...). Time moves each of them on, every GPS
 * position makes some likelier than others, and something is only said once the likely ones
 * agree (a particle filter). Without positions they drift apart, and the rider is told to check
 * the station signs instead of being given a guess.
 *
 * Nothing leaves the phone, and only the last position is kept. Tested with simulated GPS only
 * (docs/field-test/simulated-test.md), never on a real train.
 */

export interface Fix {
  t: number;
  at: LngLat;
  accuracyM: number;
}

export interface Guidance {
  prompt: RidePrompt;
  position: 'gps' | 'timetable';
  /** Where the rider probably is, for the map. Null when that is not known well enough. */
  at: LngLat | null;
  /** The ride under way, from boarding to getting off. */
  ride?: { line: Board['line']; stops: string[]; at: number };
  /** Which train of the trip this is about, to pick up again after the page was reloaded. */
  train: number;
  /** The planned train should have left a while ago and the rider is still on the platform. */
  late?: true;
}

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
type Walk = Extract<TransitLeg, { kind: 'walk' }>;

type Path = { p: LngLat; s: number }[];
interface Line {
  ride: Ride;
  way: LineWay;
  path: Path;
  /** Metres along the path of every stop. */
  s: number[];
  /** Seconds in motion from each stop to the next. */
  runSec: number[];
  departMs: number;
}

/** What a possible rider is doing. */
type Kind = 'walk' | 'platform' | 'standing' | 'moving' | 'off' | 'out' | 'done' | 'elsewhere';
interface Rider {
  k: Kind;
  /** Which train of the trip, the stop it is at or last left, and which way it goes. */
  r: number;
  i: number;
  d: 1 | -1;
  /** Seconds spent in this state, and how long it lasts. */
  t: number;
  T: number;
  /** Seconds this train will still be held where it is, between two stations. */
  held: number;
  /**
   * Metres along the line between the mapped station and where the rider stands, here and at the
   * stop the train is going to: platforms are long and trains stop anywhere along them.
   */
  o: number;
  o2: number;
  /** Share of the running time spent speeding up, and again slowing down. */
  ramp: number;
  /** Comes from another station, on foot. */
  from?: LngLat;
  /** The phone's drifting error for this rider: metres east and north, and its variance. */
  ex: number;
  ey: number;
  ev: number;
  w: number;
  /** What it would mean for the rider, worked out when a decision is made. */
  scene?: Scene;
}

const COUNT = 800;
/** Longest step in time, in seconds. */
const STEP = 2;
/** A position older than this no longer says where a train is. */
const FRESH_MS = 12_000;
const MAX_ACCURACY_M = 400;
/** GPS errors stay alike for about this long. */
const DRIFT_SEC = 30;
/** On foot people take other ways and wander about: metres away from the drawn way. */
const WANDER_M = 50;
/** Share of positions that are plainly wrong. */
const FALSE_SHARE = 0.03;
const WIDE_M = 1200;

/**
 * How sure each thing must be before it is said. A wrong "get off" or "wrong way" does the most
 * harm, so those need the most.
 */
const SURE = {
  walk: 0.7,
  wait: 0.75,
  ride: 0.9,
  next: 0.96,
  off: 0.7,
  missed: 0.95,
  wrong: 0.95,
  exit: 0.75,
  done: 0.8,
  elsewhere: 0.97,
} as const;
type Scene = keyof typeof SURE;
const SCENES = Object.keys(SURE) as Scene[];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ms = (iso: string | null) => Date.parse(iso ?? '');

/** The line of a ride, when there is enough to follow it. */
export const wayOf = (r: Ride): LineWay | undefined => r.demoLine ?? r.way;

export function canTrack(it: TransitItinerary): boolean {
  const rides = it.legs.filter((l): l is Ride => l.kind === 'ride');
  return (
    rides.length > 0 && rides.every((r) => r.mode === 'metro' && !!r.from.platform && !!wayOf(r))
  );
}

/** Small seeded generator: the same positions always give the same guidance. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Off the train and walking, also inside a station. */
const onFoot = (p: Rider) =>
  p.k === 'walk' ||
  p.k === 'out' ||
  p.k === 'done' ||
  (p.k === 'platform' && !!p.from && p.t < p.T);

/** Nearest point of a path: metres along it and metres away from it. */
function project(path: Path, at: LngLat): { s: number; off: number } {
  const kx = Math.cos((at[1] * Math.PI) / 180) * 111_320;
  const ky = 110_540;
  let best = { s: 0, off: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i] as Path[number];
    const b = path[i + 1] as Path[number];
    const ax = (a.p[0] - at[0]) * kx;
    const ay = (a.p[1] - at[1]) * ky;
    const dx = (b.p[0] - a.p[0]) * kx;
    const dy = (b.p[1] - a.p[1]) * ky;
    const len2 = dx * dx + dy * dy;
    const f = len2 === 0 ? 0 : clamp(-(ax * dx + ay * dy) / len2, 0, 1);
    const off = Math.hypot(ax + f * dx, ay + f * dy);
    if (off < best.off) best = { s: a.s + f * (b.s - a.s), off };
  }
  return best;
}

export function pointAt(path: Path, s: number): LngLat {
  let lo = 1;
  let hi = path.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((path[mid] as Path[number]).s < s) lo = mid + 1;
    else hi = mid;
  }
  const a = path[lo - 1] as Path[number];
  const b = path[lo] as Path[number];
  const f = b.s === a.s ? 0 : clamp((s - a.s) / (b.s - a.s), 0, 1);
  return [a.p[0] + f * (b.p[0] - a.p[0]), a.p[1] + f * (b.p[1] - a.p[1])];
}

function toPath(points: LngLat[]): Path {
  let s = 0;
  return points.map((p, i) => {
    const prev = points[i - 1];
    if (prev) s += haversine(prev, p);
    return { p, s };
  });
}

/** The whole line of a ride as drawn, and how far along it every stop is. */
export function linePath(ride: Ride, way: LineWay): { path: Path; s: number[] } {
  // The ride's own drawing follows the curves; past its ends the line goes straight from
  // station to station.
  const drawn = decodePolyline(ride.geometry.polyline, ride.geometry.precision);
  const inner = way.stops.slice(way.board, way.alight + 1).map((x) => x.location);
  const path = toPath([
    ...way.stops.slice(0, way.board).map((x) => x.location),
    ...(drawn.length > 1 ? drawn : inner),
    ...way.stops.slice(way.alight + 1).map((x) => x.location),
  ]);
  let last = 0;
  const s = way.stops.map((x, i) => {
    // Stations come in order, so each is looked for beyond the one before.
    const rest = path.filter((v) => v.s >= last);
    if (i > 0)
      last = Math.max(last, project(rest.length > 1 ? rest : path.slice(-2), x.location).s);
    return last;
  });
  return { path, s };
}

/** Share of the way covered after a share of the time: speeds up, runs, slows down. */
function covered(f: number, ramp: number): number {
  const top = 1 / (1 - ramp);
  if (f < ramp) return (top * f * f) / (2 * ramp);
  if (f > 1 - ramp) return 1 - (top * (1 - f) ** 2) / (2 * ramp);
  return top * (f - ramp / 2);
}

export class RideTracker {
  private readonly lines: Line[];
  private readonly walkIn: { path: Path; sec: number; leg: Walk } | null;
  private readonly walkOut: { path: Path; sec: number; leg: Walk } | null;
  private readonly rand = seeded(20261219);
  private riders: Rider[];
  private now: number;
  private lastFix: Fix | null = null;
  private shown: { scene: Scene; r: number; i: number; unsure: boolean; since: number };
  private arrivedAt: number | null = null;

  constructor(
    private readonly it: TransitItinerary,
    now: number,
    opts: { train?: number } = {},
  ) {
    if (!canTrack(it)) throw new Error('This trip has no line to follow');
    this.lines = it.legs
      .filter((l): l is Ride => l.kind === 'ride')
      .map((ride) => {
        const way = wayOf(ride) as LineWay;
        return {
          ride,
          way,
          ...linePath(ride, way),
          // The operator's times include the stop; a made-up line gives it separately.
          runSec: way.runSec.map((x) => Math.max(25, way.dwellSec ? x : x - 25)),
          departMs: ms(ride.departAt.value),
        };
      });
    const walk = (l: TransitLeg | undefined, platform?: LngLat) => {
      if (l?.kind !== 'walk') return null;
      const points = decodePolyline(l.geometry.polyline, l.geometry.precision);
      const way = points.length > 1 ? points : [l.from.location, l.to.location];
      // The plan's walk starts at the street door; the rider starts on the platform.
      const inside = platform ? haversine(platform, way[0] as LngLat) : 0;
      const path = toPath(platform ? [platform, ...way] : way);
      const sec = Math.max(1, (ms(l.arriveAt) - ms(l.departAt)) / 1000) + inside / 1.1;
      return { path, leg: l, sec };
    };
    this.walkIn = walk(it.legs[0]);
    const end = this.lines.at(-1)?.way;
    this.walkOut = walk(it.legs.at(-1), end?.stops[end.alight]?.location);
    this.now = now;

    const r = clamp(opts.train ?? 0, 0, this.lines.length - 1);
    const i = this.line(r).way.board;
    this.riders = Array.from({ length: COUNT }, (_, n) => {
      // Someone may press Start at home, on the way or on the platform.
      const walking = !opts.train && this.walkIn && n < COUNT * 0.8;
      const base = this.rider(walking ? 'walk' : 'platform', r, i);
      return walking
        ? {
            ...base,
            T: (this.walkIn?.sec ?? 1) * this.between(0.7, 1.6),
            t: n % 4 ? 0 : this.between(0, this.walkIn?.sec ?? 0),
          }
        : { ...base, T: 0 };
    });
    this.shown = {
      scene: opts.train || !this.walkIn ? 'wait' : 'walk',
      r,
      i,
      unsure: false,
      since: now,
    };
  }

  // --- what comes in --------------------------------------------------------

  /** A new position. What it means is worked out at the next tick. */
  fix(f: Fix): void {
    if (f.accuracyM > MAX_ACCURACY_M || (this.lastFix && f.t <= this.lastFix.t)) return;
    this.advance(f.t);
    this.weigh(f);
    this.lastFix = f;
  }

  /** What to tell the rider now. Meant to be called every second or two. */
  tick(t: number): Guidance {
    this.advance(t);
    this.decide();
    return this.guidance();
  }

  /** The rider corrects the guidance. Their word counts more than GPS. */
  say(what: 'at-station' | 'on-train' | 'off-train', t: number): Guidance {
    this.advance(t);
    const { r, i } = this.shown;
    const line = this.line(r);
    const all = (make: (n: number) => Rider) => {
      this.riders = Array.from({ length: COUNT }, (_, n) => make(n));
    };
    if (what === 'at-station') all(() => ({ ...this.rider('platform', r, i), T: 0 }));
    else if (what === 'on-train') {
      const d = line.way.alight > i ? 1 : -1;
      // Just boarded, or already on the way: up to a stop and a half.
      all((n) => ({
        ...this.depart(this.rider('moving', r, i), d),
        t: n % 2 ? 0 : this.between(0, 60),
      }));
    } else {
      const scene = this.shown.scene;
      if (scene === 'missed' || scene === 'wrong')
        all(() => ({ ...this.rider('platform', r, this.turnAt()), T: 20 }));
      else all(() => this.leaveStation(r));
    }
    this.decide();
    return this.guidance();
  }

  // --- possible riders ------------------------------------------------------

  private line(r: number) {
    return this.lines[r] as Line;
  }
  private between(a: number, b: number) {
    return a + this.rand() * (b - a);
  }
  private rider(k: Kind, r: number, i: number): Rider {
    const o = this.halt();
    return {
      k,
      r,
      i,
      d: 1,
      t: 0,
      T: 0,
      held: 0,
      ramp: 0.2,
      o,
      o2: o,
      ex: 0,
      ey: 0,
      ev: 900,
      w: 1 / COUNT,
    };
  }

  private halt() {
    return this.between(-50, 50);
  }

  /** A train sets off from the rider's stop. */
  private depart(p: Rider, d: 1 | -1): Rider {
    const sec = this.line(p.r).runSec[d > 0 ? p.i : p.i - 1] ?? 60;
    return {
      ...p,
      k: 'moving',
      d,
      t: 0,
      T: sec * this.between(0.85, 1.3),
      held: 0,
      o2: this.halt(),
      ramp: this.between(0.1, 0.4),
    };
  }
  private stand(p: Rider): Rider {
    return {
      ...p,
      k: 'standing',
      t: 0,
      T: this.rand() < 0.05 ? this.between(50, 120) : this.between(15, 50),
    };
  }
  /** Off the train at the planned stop, and on to the next thing. */
  private leaveStation(r: number, p: Rider = this.rider('off', r, 0)): Rider {
    const { alight, stops } = this.line(r).way;
    const here = stops[alight]?.location;
    if (r + 1 < this.lines.length) {
      const next = {
        ...p,
        k: 'platform' as const,
        r: r + 1,
        i: this.line(r + 1).way.board,
        t: 0,
        o: this.halt(),
      };
      const T = here ? this.stroll(here, r + 1, next.i) + this.between(20, 60) : 60;
      return { ...next, T, ...(here ? { from: here } : {}) };
    }
    if (!this.walkOut) return { ...p, k: 'done', t: 0, T: Infinity };
    return { ...p, k: 'out', t: 0, T: this.walkOut.sec * this.between(0.75, 1.7) };
  }

  /** Seconds on foot inside a station, or over to another one. */
  private stroll(from: LngLat, r: number, i: number) {
    const to = this.line(r).way.stops[i]?.location ?? from;
    return 10 + haversine(from, to) / this.between(0.7, 1.5);
  }

  /** Seconds until a train takes the rider along, on average. */
  private trainEvery(line: Line, i: number) {
    if (i !== line.way.board) return 200;
    const late = (this.now - line.departMs) / 1000;
    return late < -20 ? 1500 : late < 240 ? 60 : 200;
  }

  private advance(to: number) {
    while (this.now < to) {
      const dt = Math.min(STEP, (to - this.now) / 1000);
      this.now = Math.min(to, this.now + STEP * 1000);
      const still = Math.exp(-dt / this.memory(false));
      const walking = Math.exp(-dt / this.memory(true));
      this.riders.forEach((p, n) => {
        const foot = onFoot(p);
        const keep = foot ? walking : still;
        p.ex *= keep;
        p.ey *= keep;
        p.ev *= keep * keep;
        // People and trains are never perfectly even.
        p.t += foot
          ? dt * this.between(0.3, 1.7)
          : p.k === 'moving'
            ? p.held > 0
              ? 0
              : dt * this.between(0.85, 1.15)
            : dt;
        if (p.held > 0) p.held -= dt;
        this.riders[n] = this.step(p, dt);
      });
    }
  }

  /**
   * How long an offset lasts. Wandering on foot is a bigger offset that also lasts longer, so
   * that from one second to the next every kind of rider is expected to be equally steady.
   * Otherwise the steadiest kind would win by itself, wherever the rider is.
   */
  private memory(foot: boolean) {
    return DRIFT_SEC * (foot ? 1 + WANDER_M ** 2 / this.drift : 1);
  }
  private drift = 900;

  private step(p: Rider, dt: number): Rider {
    switch (p.k) {
      case 'walk': {
        if (p.t < p.T) return p;
        const door = this.walkIn?.path.at(-1)?.p;
        return {
          ...p,
          k: 'platform',
          t: 0,
          T: door ? this.stroll(door, p.r, p.i) : 20,
          ...(door ? { from: door } : {}),
        };
      }
      case 'platform': {
        if (p.t < p.T || this.rand() > dt / this.trainEvery(this.line(p.r), p.i)) return p;
        const { way } = this.line(p.r);
        const right = way.alight > p.i ? 1 : -1;
        const other = p.i + -right;
        const wrong = this.rand() < 0.1 && other >= 0 && other < way.stops.length;
        return this.depart(p, wrong ? (-right as 1 | -1) : right);
      }
      case 'standing':
        return p.t < p.T ? p : this.depart(p, p.d);
      case 'moving': {
        if (p.t < p.T) {
          // Now and then a train is held on the way.
          if (p.held <= 0 && this.rand() < dt * 0.0012) p.held = this.between(10, 110);
          return p;
        }
        const { way } = this.line(p.r);
        const here = { ...p, i: p.i + p.d, t: 0, o: p.o2 };
        const end = here.i === 0 || here.i === way.stops.length - 1;
        if (here.i === way.alight)
          // Most riders get off here, but missing it must stay possible.
          return end || this.rand() < 0.88
            ? {
                ...here,
                k: 'off',
                // Up to the street takes longer than to the next platform.
                T: p.r + 1 < this.lines.length ? this.between(3, 45) : this.between(3, 150),
              }
            : this.stand(here);
        const away = (way.alight > here.i ? 1 : -1) !== here.d;
        if (away && (end || this.rand() < 0.7)) return { ...here, k: 'platform', T: 30 };
        return this.stand(here);
      }
      case 'off':
        if (p.t < p.T) return p;
        return this.leaveStation(p.r, p);
      case 'out':
        return p.t < p.T ? p : { ...p, k: 'done', t: 0, T: Infinity };
      default:
        return p;
    }
  }

  /** Share of a train's running time that is over. */
  private part(p: Rider) {
    return clamp(p.t / p.T, 0, 1);
  }

  private place(p: Rider): LngLat {
    const line = this.line(p.r);
    const stop = (i: number) => pointAt(line.path, (line.s[i] ?? 0) + p.o);
    switch (p.k) {
      case 'walk':
        return this.walkIn
          ? pointAt(this.walkIn.path, (p.t / p.T) * (this.walkIn.path.at(-1)?.s ?? 0))
          : stop(p.i);
      case 'out':
        return this.walkOut
          ? pointAt(this.walkOut.path, (p.t / p.T) * (this.walkOut.path.at(-1)?.s ?? 0))
          : stop(line.way.alight);
      case 'done':
        return this.walkOut?.leg.to.location ?? stop(line.way.alight);
      case 'moving': {
        const a = (line.s[p.i] ?? 0) + p.o;
        const b = (line.s[p.i + p.d] ?? a) + p.o2;
        return pointAt(line.path, a + covered(this.part(p), p.ramp) * (b - a));
      }
      case 'platform': {
        const to = stop(p.i);
        const f = p.from && p.T ? clamp(p.t / p.T, 0, 1) : 1;
        return p.from && f < 1
          ? [p.from[0] + f * (to[0] - p.from[0]), p.from[1] + f * (to[1] - p.from[1])]
          : to;
      }
      default:
        return stop(p.i);
    }
  }

  /** Makes the riders near a position likelier. */
  private weigh(f: Fix) {
    const kx = Math.cos((f.at[1] * Math.PI) / 180) * 111_320;
    const ky = 110_540;
    // Phones tend to be too sure of themselves, so their figure is stretched.
    // A station is no single point either: 30 m is the least that can be told apart.
    const drift = clamp(0.9 * f.accuracyM, 30, 250) ** 2;
    this.drift = drift;
    const noise = (6 + 0.15 * f.accuracyM) ** 2 + 15 ** 2;
    const wide = FALSE_SHARE / (Math.PI * WIDE_M ** 2);
    let sum = 0;
    let fits = 0;
    const gapSec = this.lastFix ? (f.t - this.lastFix.t) / 1000 : 60;
    const spreads = (foot: boolean) => {
      const most = (drift * this.memory(foot)) / DRIFT_SEC;
      return {
        most,
        grown: most * (1 - Math.exp((-2 * clamp(gapSec, 0.5, 600)) / this.memory(foot))),
      };
    };
    const still = spreads(false);
    const walking = spreads(true);
    for (const p of this.riders) {
      if (p.k === 'elsewhere') {
        p.w *= 1 / (2 * Math.PI * 700 ** 2);
        sum += p.w;
        continue;
      }
      const at = this.place(p);
      const x = (f.at[0] - at[0]) * kx;
      const y = (f.at[1] - at[1]) * ky;
      const { most, grown } = onFoot(p) ? walking : still;
      p.ev = Math.min(p.ev + grown, most * 1.2);
      const v = p.ev + noise;
      const dx = x - p.ex;
      const dy = y - p.ey;
      // A drifting error can follow the rider anywhere, one small step after another. More than
      // three times the usual error gets unlikelier with every second it lasts.
      const far = Math.max(0, (x * x + y * y) / most - 9);
      const off = (dx * dx + dy * dy) / (2 * v) + (far * Math.min(gapSec, 10)) / 20;
      const good = off > 30 ? 0 : ((1 - FALSE_SHARE) * Math.exp(-off)) / (2 * Math.PI * v);
      p.w *= good + wide;
      fits += p.w * (good / (good + wide));
      if (good > wide) {
        const k = p.ev / v;
        p.ex += k * dx;
        p.ey += k * dy;
        p.ev *= 1 - k;
      }
      sum += p.w;
    }
    if (!(sum > 0)) return this.lookAgain(f, 1);
    for (const p of this.riders) p.w /= sum;
    if (fits / sum < 0.3) this.misfits++;
    else this.misfits = 0;
    // One wrong position is a false jump. Several in a row mean nobody here is the rider.
    if (this.misfits >= 5) {
      this.misfits = 0;
      return this.lookAgain(f, 0.8);
    }
    const spread = 1 / this.riders.reduce((n, p) => n + p.w * p.w, 0);
    if (spread < COUNT / 2) this.resample(COUNT);
  }
  private misfits = 0;

  private resample(count: number): void {
    const out: Rider[] = [];
    let i = 0;
    let sum = this.riders[0]?.w ?? 0;
    const start = this.rand() / count;
    const total = this.riders.reduce((n, p) => n + p.w, 0);
    for (let n = 0; n < count; n++) {
      const u = (start + n / count) * total;
      while (sum < u && i < this.riders.length - 1) sum += this.riders[++i]?.w ?? 0;
      out.push({ ...(this.riders[i] as Rider), w: 1 / COUNT });
    }
    this.riders = out;
  }

  /** Puts riders where the phone says it is, wherever on the trip that can be. */
  private lookAgain(f: Fix, share: number) {
    const fresh: ((n: number) => Rider)[] = [];
    this.lines.forEach((line, r) => {
      // Someone thought to be waiting for the next train may still sit in the last one.
      if (r < this.shown.r - (this.shown.scene === 'wait' ? 1 : 0)) return;
      const { s, off } = project(line.path, f.at);
      if (off > 250 + f.accuracyM) return;
      const next = line.s.findIndex((v) => v > s);
      const i = next < 0 ? line.s.length - 2 : Math.max(0, next - 1);
      const a = line.s[i] ?? 0;
      const b = line.s[i + 1] ?? a + 1;
      const part = clamp((s - a) / Math.max(1, b - a), 0, 1);
      for (const d of [1, 1, 1, -1] as const)
        fresh.push(() => {
          const p = this.depart(this.rider('moving', r, d > 0 ? i : i + 1), d);
          return {
            ...p,
            t: p.T * clamp((d > 0 ? part : 1 - part) + this.between(-0.1, 0.1), 0, 1),
          };
        });
      const near = part < 0.5 ? i : i + 1;
      if (Math.abs((line.s[near] ?? 0) - s) < 250)
        fresh.push(() => ({ ...this.rider('platform', r, near), T: 0 }));
    });
    for (const [k, w] of [
      ['walk', this.walkIn],
      ['out', this.walkOut],
    ] as const) {
      if (!w || (k === 'walk' && this.shown.scene !== 'walk')) continue;
      const { s, off } = project(w.path, f.at);
      const end = w.path.at(-1)?.s ?? 1;
      if (off > 300) continue;
      fresh.push(() => {
        const T = w.sec * this.between(0.8, 1.5);
        const r = k === 'walk' ? 0 : this.lines.length - 1;
        return {
          ...this.rider(k, r, this.line(r).way[k === 'walk' ? 'board' : 'alight']),
          T,
          t: T * clamp(s / end, 0, 0.98),
        };
      });
    }
    fresh.push(() => this.rider('elsewhere', this.shown.r, this.shown.i));
    const keep = Math.round(COUNT * (1 - share));
    if (keep) this.resample(keep);
    else this.riders = [];
    while (this.riders.length < COUNT) {
      const make = fresh[this.riders.length % fresh.length];
      if (make) this.riders.push(make(this.riders.length));
    }
  }

  // --- what to say ----------------------------------------------------------

  private fresh() {
    return !!this.lastFix && this.now - this.lastFix.t <= FRESH_MS;
  }

  private sceneOf(p: Rider): Scene {
    const { way } = this.line(p.r);
    switch (p.k) {
      case 'walk':
        return 'walk';
      case 'platform':
        return 'wait';
      case 'off':
        return 'off';
      case 'out':
        return 'exit';
      case 'done':
        return 'done';
      case 'elsewhere':
        return 'elsewhere';
      case 'standing':
      case 'moving': {
        if (p.i === way.alight) {
          if (p.k === 'standing') return 'off';
          // Walking away along the platform looks like a train setting off.
          const line = this.line(p.r);
          const gone = haversine(this.place(p), pointAt(line.path, line.s[p.i] ?? 0));
          return gone < 180 ? 'off' : 'missed';
        }
        if ((way.alight > p.i ? 1 : -1) !== p.d) return p.d > 0 ? 'missed' : 'wrong';
        if (p.k === 'moving' && p.i + p.d === way.alight)
          return this.part(p) > 0.9 ? 'off' : 'next';
        return 'ride';
      }
    }
  }

  private odds() {
    const by = new Float64Array(SCENES.length * this.lines.length);
    let total = 0;
    for (const p of this.riders) {
      p.scene = this.sceneOf(p);
      const k = p.r * SCENES.length + SCENES.indexOf(p.scene);
      by[k] = (by[k] ?? 0) + p.w;
      total += p.w;
    }
    return (scene: Scene, r: number) =>
      (by[r * SCENES.length + SCENES.indexOf(scene)] ?? 0) / (total || 1);
  }

  private decide() {
    const p = this.odds();
    const { shown } = this;
    const to = (scene: Scene, r: number) => {
      if (shown.scene !== scene || shown.r !== r)
        this.shown = { ...shown, scene, r, unsure: false, since: this.now };
      else shown.unsure = false;
      if (scene === 'done') this.arrivedAt ??= this.now;
    };
    const end = this.walkOut?.leg.to.location;
    const out = shown.scene === 'exit' || shown.scene === 'off';
    if (out && shown.r === this.lines.length - 1 && end && this.lastFix && this.fresh()) {
      const left = haversine(this.lastFix.at, end);
      if (left < 30 + this.lastFix.accuracyM / 2) return to('done', shown.r);
    }
    if (shown.scene === 'done') return;
    const here = p(shown.scene, shown.r);
    let best: { scene: Scene; r: number; odds: number } | null = null;
    let onTrain = 0;
    for (let r = 0; r < this.lines.length; r++) {
      for (const scene of SCENES) {
        const odds = p(scene, r);
        if (['ride', 'next', 'off', 'missed', 'wrong'].includes(scene)) onTrain += odds;
        if (odds >= SURE[scene] && odds > (best?.odds ?? 0)) best = { scene, r, odds };
      }
      // "Get off" follows "next stop" without a gap when both are likely together.
      const last = p('next', r) + p('off', r);
      if (!best && last >= SURE.next)
        best = { scene: p('off', r) > 0.5 ? 'off' : 'next', r, odds: last };
    }
    if (!best && shown.scene === 'off' && this.now - shown.since > 45_000) {
      // Nobody needs "get off here" for long: the next thing to do only has to be the likeliest.
      const r = shown.r + 1;
      const [scene, at]: [Scene, number] = r < this.lines.length ? ['wait', r] : ['exit', shown.r];
      const odds = p(scene, at);
      if (odds > 0.4 && odds > here) best = { scene, r: at, odds };
    }
    if (best) to(best.scene, best.r);
    else if (here < 0.35 && !this.fresh()) shown.unsure = onTrain > 0.4;

    // The stop the rider is at, or the last one passed.
    const at = new Map<number, number>();
    for (const q of this.riders)
      if (q.r === this.shown.r && q.scene === this.shown.scene)
        at.set(q.i, (at.get(q.i) ?? 0) + q.w);
    const top = [...at].sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const all = [...at.values()].reduce((a, b) => a + b, 0);
      this.shown.i = top[0];
      if (this.shown.scene === 'ride' && !this.fresh()) this.shown.unsure ||= top[1] / all < 0.6;
    }
    if (!this.fresh() && this.shown.scene === 'ride' && here < 0.5 && !best)
      this.shown.unsure = true;
  }

  /** The next stop, where someone going the wrong way can get off. */
  private turnAt() {
    const { scene, r, i } = this.shown;
    const last = this.line(r).way.stops.length - 1;
    return clamp(i + (scene === 'missed' ? 1 : -1), 0, last);
  }

  private guidance(): Guidance {
    const { scene, r, i, unsure } = this.shown;
    const line = this.line(r);
    const { way, ride } = line;
    const name = (n: number) => way.stops[n]?.name ?? '';
    const gps = this.fresh();
    const base = { position: gps ? 'gps' : 'timetable', train: r } as const;
    const platformsAt = (n: number) =>
      way.stops[n]?.platforms?.[way.alight > n ? 'ahead' : 'back'] ?? [];
    const towardsFrom = (n: number) => (way.alight > n ? way.towards.ahead : way.towards.back);

    if (unsure)
      return {
        ...base,
        at: null,
        prompt: { kind: 'check-signs', station: name(way.alight), about: ride.arriveAt.value },
      };

    const back = () => {
      const stop = this.turnAt();
      return { stop: name(stop), towards: towardsFrom(stop), platforms: platformsAt(stop) };
    };
    const trip = () => {
      const step = way.alight > i ? 1 : -1;
      const from = step > 0 ? Math.min(i, way.board) : Math.max(i, way.alight + 1);
      const stops: string[] = [];
      for (let n = from; n !== way.alight; n += step) stops.push(name(n));
      stops.push(name(way.alight));
      return { line: ride.line, stops, at: Math.abs(i - from) };
    };

    switch (scene) {
      case 'walk': {
        const to = this.walkIn?.leg.to.entrance;
        return {
          ...base,
          at: this.middle(),
          prompt: {
            kind: 'walk',
            station: name(way.board),
            distanceM: this.walkIn?.leg.distanceM ?? 0,
            ...(to ? { entrance: to } : {}),
          },
        };
      }
      case 'wait': {
        const planned = i === way.board;
        return {
          ...base,
          at: this.middle(),
          ...(planned && this.now > line.departMs + 90_000 ? { late: true as const } : {}),
          prompt: {
            kind: 'wait',
            board: {
              station: name(i),
              platform: planned ? (ride.from.platform ?? '') : platformsAt(i).join('/'),
              line: { ...ride.line, headsign: (planned && ride.line.headsign) || towardsFrom(i) },
              departAt: planned
                ? ride.departAt
                : { ...ride.departAt, value: null, provenance: 'unavailable' },
            },
            ...(r === 0 && planned ? { ticketTo: this.lines.at(-1)?.ride.to.name ?? '' } : {}),
          },
        };
      }
      case 'ride': {
        const step = way.alight > i ? 1 : -1;
        return {
          ...base,
          at: this.middle(),
          ride: trip(),
          prompt: {
            kind: 'ride',
            next: name(i + step),
            left: Math.abs(way.alight - i),
            alight: name(way.alight),
          },
        };
      }
      case 'next':
        return {
          ...base,
          at: this.middle(),
          ride: trip(),
          prompt: { kind: 'next-stop', station: name(way.alight) },
        };
      case 'off': {
        const stops = way.stops.slice(way.board, way.alight + 1).map((x) => x.name);
        return {
          ...base,
          at: this.middle(),
          ride: { line: ride.line, stops, at: stops.length - 1 },
          prompt: { kind: 'get-off', station: name(way.alight), change: r < this.lines.length - 1 },
        };
      }
      case 'missed':
        return {
          ...base,
          at: this.middle(),
          prompt: { kind: 'missed', station: name(way.alight), back: back() },
        };
      case 'wrong':
        return { ...base, at: this.middle(), prompt: { kind: 'wrong-way', back: back() } };
      case 'elsewhere':
        return {
          ...base,
          at: this.lastFix?.at ?? null,
          prompt: { kind: 'off-line', line: ride.line.name, station: name(way.alight) },
        };
      case 'exit': {
        const from = this.walkOut?.leg.from.entrance;
        return {
          ...base,
          at: this.middle(),
          prompt: {
            kind: 'exit',
            station: name(way.alight),
            distanceM: this.walkOut?.leg.distanceM ?? 0,
            ...(from ? { entrance: from } : {}),
          },
        };
      }
      case 'done':
        return {
          ...base,
          at: this.walkOut?.leg.to.location ?? null,
          prompt: {
            kind: 'arrive',
            lateSec: Math.round(((this.arrivedAt ?? this.now) - ms(this.it.arriveAt)) / 1000),
          },
        };
    }
  }

  /** The middle of the riders that match what is shown. */
  private middle(): LngLat | null {
    let x = 0;
    let y = 0;
    let w = 0;
    for (const p of this.riders) {
      if (p.r !== this.shown.r || p.scene !== this.shown.scene) continue;
      const at = this.place(p);
      x += at[0] * p.w;
      y += at[1] * p.w;
      w += p.w;
    }
    return w ? [x / w, y / w] : (this.lastFix?.at ?? null);
  }
}
