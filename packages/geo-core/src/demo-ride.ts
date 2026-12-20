import type { Board } from './guide.js';
import type { LngLat } from './maps.js';
import { decodePolyline } from './polyline.js';
import { ist } from './times.js';
import type {
  DemoLine,
  StationEntrance,
  TransitItinerary,
  TransitLeg,
  TransitLine,
  TurnBack,
} from './transit.js';

/**
 * A made-up rider on the made-up Demo network (Phase 5 slice 9). It shows what guidance says
 * along the way, also when something goes wrong.
 *
 * This is a script, not a tracker: it knows where the rider is because it put them there.
 * Working that out from a real phone's GPS is slice 7, and waits for the first outing. It can't
 * play a real trip: only rides of the Demo network carry the `demoLine` it needs.
 */

export const RIDE_SCENARIOS = ['plan', 'missed', 'signal', 'wrong-train'] as const;
export type RideScenario = (typeof RIDE_SCENARIOS)[number];

export type RidePrompt =
  | { kind: 'walk'; station: string; distanceM: number; entrance?: StationEntrance }
  /** `ticketTo` before the first train only. */
  | { kind: 'wait'; board: Board; ticketTo?: string }
  | { kind: 'ride'; next: string; left: number; alight: string }
  | { kind: 'next-stop'; station: string }
  /** `change` when another train follows. */
  | { kind: 'get-off'; station: string; change: boolean }
  | { kind: 'missed'; station: string; back: TurnBack }
  | { kind: 'wrong-way'; back: TurnBack }
  /** On some other line. Live guidance only. */
  | { kind: 'off-line'; line: string; station: string }
  /** No position for too long to say where the train is. Live guidance only. */
  | { kind: 'check-signs'; station: string; about: string | null }
  | { kind: 'exit'; station: string; distanceM: number; entrance?: StationEntrance }
  /** How much later than planned. */
  | { kind: 'arrive'; lateSec: number };

/** Prompts a rider must act on at once. */
export const isUrgent = (p: RidePrompt) =>
  ['next-stop', 'get-off', 'missed', 'wrong-way', 'off-line'].includes(p.kind);

export interface RideMoment {
  prompt: RidePrompt;
  /** Simulated time when it starts. */
  at: string;
  /** Without a signal, the timetable says where the train should be. */
  position: 'gps' | 'timetable';
  /** Where the marker goes. One point means it stands still. */
  path: LngLat[];
  /** Seconds on screen. The speed is for show. */
  showSec: number;
  /** The stops of the ride under way, from boarding to getting off. */
  ride?: { line: TransitLine; stops: string[]; /** Index of the last stop reached. */ at: number };
}

type Ride = Extract<TransitLeg, { kind: 'ride' }>;
type Walk = Extract<TransitLeg, { kind: 'walk' }>;
type DemoRide = Ride & { demoLine: DemoLine };

/** Getting off and reaching another platform of the same station. */
const CHANGE_SEC = 120;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const ms = (iso: string | null) => Date.parse(iso ?? '');

/** Null for anything but a metro trip on the Demo network. */
export function demoRide(it: TransitItinerary, scenario: RideScenario): RideMoment[] | null {
  const rides = it.legs.filter((l): l is Ride => l.kind === 'ride');
  const ok = (r: Ride): r is DemoRide =>
    r.mode === 'metro' &&
    !!r.demoLine &&
    !!r.from.platform &&
    !!r.help?.missed &&
    !!r.help.wrongWay &&
    r.departAt.provenance === 'demo';
  const first = it.legs[0];
  const last = it.legs.at(-1);
  if (!rides.length || !rides.every(ok) || first?.kind !== 'walk' || last?.kind !== 'walk')
    return null;

  const out: RideMoment[] = [];
  let t = ms(it.departAt);
  const add = (m: Omit<RideMoment, 'at' | 'position'> & { lost?: boolean }, sec: number) => {
    const { lost, ...rest } = m;
    out.push({ ...rest, at: ist(t), position: lost ? 'timetable' : 'gps' });
    t += sec * 1000;
  };
  const walk = (l: Walk, prompt: RidePrompt) =>
    add(
      { prompt, path: decodePolyline(l.geometry.polyline, l.geometry.precision), showSec: 3.5 },
      (ms(l.arriveAt) - ms(l.departAt)) / 1000,
    );
  const entranceOf = (e: StationEntrance | undefined) => (e ? { entrance: e } : {});

  walk(first, {
    kind: 'walk',
    station: first.to.name,
    distanceM: first.distanceM,
    ...entranceOf(first.to.entrance),
  });

  // The signal goes on the longest ride, where there is most to see.
  const longest = rides.reduce((a, b) =>
    b.intermediateStops.length > a.intermediateStops.length ? b : a,
  );

  rides.forEach((ride, n) => {
    const { stops, board, alight, runSec, dwellSec, everySec } = ride.demoLine;
    const name = (i: number) => stops[i]?.name ?? '';
    const point = (i: number) => (stops[i] as DemoLine['stops'][number]).location;
    const help = ride.help as { missed: TurnBack; wrongWay: TurnBack };
    const run = (i: number) => runSec[i] ?? 0;

    /** When the next train the right way leaves a stop, `ready` being the earliest to catch it. */
    const departure = (i: number, ready: number) => {
      let base = ms(ride.departAt.value);
      for (let k = board; k < i; k++) base += (run(k) + dwellSec) * 1000;
      for (let k = i; k < board; k++) base -= (run(k) + dwellSec) * 1000;
      const every = everySec * 1000;
      return base + Math.ceil((ready - base) / every) * every;
    };
    /** Stands on the platform until the train leaves. */
    const wait = (i: number, leaves: number, platform: string, towards: string | undefined) =>
      add(
        {
          prompt: {
            kind: 'wait',
            board: {
              station: name(i),
              platform,
              line: { ...ride.line, ...(towards ? { headsign: towards } : {}) },
              departAt: { ...ride.departAt, value: ist(leaves) },
            },
            ...(out.length === 1 ? { ticketTo: rides.at(-1)?.to.name ?? '' } : {}),
          },
          path: [point(i)],
          showSec: 4.5,
        },
        (leaves - t) / 1000,
      );
    /** Rides from one stop to another, saying at each what comes next. */
    const travel = (from: number, to: number, lostFrom = Infinity) => {
      const step = from < to ? 1 : -1;
      const count = Math.abs(to - from);
      const names = Array.from({ length: count + 1 }, (_, k) => name(from + k * step));
      for (let k = 0; k < count; k++) {
        const i = from + k * step;
        const left = count - k;
        add(
          {
            prompt:
              left === 1
                ? { kind: 'next-stop', station: name(to) }
                : { kind: 'ride', next: name(i + step), left, alight: name(to) },
            path: [point(i), point(i + step)],
            showSec: left === 1 ? 4 : clamp(10 / count, 1.2, 3),
            ride: { line: ride.line, stops: names, at: k },
            lost: k >= lostFrom,
          },
          run(Math.min(i, i + step)) + (left === 1 ? 0 : dwellSec),
        );
      }
    };
    /** `stays` when the rider doesn't get off, and the train stands there as usual. */
    const getOff = (stays = false) =>
      add(
        {
          prompt: { kind: 'get-off', station: name(alight), change: n < rides.length - 1 },
          path: [point(alight)],
          showSec: 3.5,
        },
        stays ? dwellSec : 0,
      );

    // The first train is the planned one: the plan already leaves time for a ticket.
    const leaves = n ? departure(board, t + CHANGE_SEC * 1000) : ms(ride.departAt.value);
    wait(board, leaves, ride.from.platform ?? '', ride.line.headsign);

    if (n === 0 && scenario === 'wrong-train') {
      add(
        {
          prompt: { kind: 'wrong-way', back: help.wrongWay },
          path: [point(board), point(board - 1)],
          showSec: 6,
        },
        run(board - 1),
      );
      const { platforms, towards } = help.wrongWay;
      wait(board - 1, departure(board - 1, t + CHANGE_SEC * 1000), platforms[0] ?? '', towards);
      travel(board - 1, alight);
      return getOff();
    }

    const count = alight - board;
    travel(
      board,
      alight,
      scenario === 'signal' && ride === longest ? Math.floor(count / 3) : Infinity,
    );
    const misses = n === 0 && scenario === 'missed';
    getOff(misses);
    if (misses) {
      add(
        {
          prompt: { kind: 'missed', station: name(alight), back: help.missed },
          path: [point(alight), point(alight + 1)],
          showSec: 6,
        },
        run(alight),
      );
      const { platforms, towards } = help.missed;
      // Trains the other way run as often; their minutes are as made up as the line.
      const every = everySec * 1000;
      const ready = t + CHANGE_SEC * 1000;
      wait(alight + 1, Math.ceil(ready / every) * every, platforms[0] ?? '', towards);
      travel(alight + 1, alight);
      getOff();
    }
  });

  walk(last, {
    kind: 'exit',
    station: last.from.name,
    distanceM: last.distanceM,
    ...entranceOf(last.from.entrance),
  });
  add(
    {
      prompt: { kind: 'arrive', lateSec: Math.round((t - ms(it.arriveAt)) / 1000) },
      path: [last.to.location],
      showSec: 0,
    },
    0,
  );
  return out;
}
