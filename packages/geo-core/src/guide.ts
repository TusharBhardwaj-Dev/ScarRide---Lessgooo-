import type { Sourced } from './provenance.js';
import type {
  ListedLift,
  RideHelp,
  StationEntrance,
  TransitItinerary,
  TransitLeg,
  TransitLine,
} from './transit.js';

/**
 * Turns a metro trip into the plain steps a first-time rider follows (Phase 5, R1).
 * The words are the app's; this only decides what happens, in order, from the trip itself.
 */

type Ride = Extract<TransitLeg, { kind: 'ride' }>;

export type GuideStep =
  | {
      kind: 'enter';
      station: string;
      stationId?: string;
      walk?: Walk;
      entrance?: StationEntrance;
      lifts?: ListedLift[];
    }
  | { kind: 'ticket'; to: string; fare: Sourced<number> }
  | { kind: 'platform'; board: Board }
  | {
      kind: 'ride';
      line: TransitLine;
      /** Every stop after boarding; the last one is where to get off. */
      stops: string[];
      arriveAt: Sourced<string>;
      help?: RideHelp;
    }
  | {
      kind: 'change';
      station: string;
      board: Board;
      /** Set when the next train leaves from a different station, reached on foot. */
      walkTo?: { station: string; distanceM: number };
      /** Minutes between getting off and the next train. */
      minutes: number;
      /** The rider needs a lift here. */
      lift?: true;
    }
  | {
      kind: 'exit';
      station: string;
      stationId?: string;
      entrance?: StationEntrance;
      lifts?: ListedLift[];
    }
  | { kind: 'walk'; walk: Walk };

export interface Walk {
  distanceM: number;
  sec: number;
  /** The way has steps, on a trip that needs lifts. */
  steps?: true;
}
export interface Board {
  station: string;
  platform: string;
  line: TransitLine;
  departAt: Sourced<string>;
}

/** Shorter walks than this are inside the station. */
const MIN_WALK_M = 30;

const walkOf = (l: TransitLeg | undefined): Walk | undefined =>
  l?.kind === 'walk' && l.distanceM >= MIN_WALK_M
    ? {
        distanceM: l.distanceM,
        sec: (Date.parse(l.arriveAt) - Date.parse(l.departAt)) / 1000,
        ...(l.steps ? { steps: true } : {}),
      }
    : undefined;

/**
 * Null unless every ride is a metro ride with a known platform: the guide never leaves a gap
 * for a first-time rider to guess at.
 */
export function guideSteps(it: TransitItinerary): GuideStep[] | null {
  const rides = it.legs.flatMap((l, i) => (l.kind === 'ride' ? [{ ride: l, i }] : []));
  const first = rides[0];
  const last = rides.at(-1);
  if (!first || !last) return null;
  const boards = new Map<Ride, Board>();
  for (const { ride } of rides) {
    if (ride.mode !== 'metro' || !ride.from.platform) return null;
    boards.set(ride, {
      station: ride.from.name,
      platform: ride.from.platform,
      line: ride.line,
      departAt: ride.departAt,
    });
  }

  const before = it.legs[first.i - 1];
  const after = it.legs[last.i + 1];
  const walkIn = walkOf(before);
  const walkOut = walkOf(after);
  const entrance = before?.kind === 'walk' ? before.to.entrance : undefined;
  const exit = after?.kind === 'walk' ? after.from.entrance : undefined;
  const id = (station: string | undefined) => (station ? { stationId: station } : {});

  const steps: GuideStep[] = [
    {
      kind: 'enter',
      station: first.ride.from.name,
      ...id(first.ride.from.station),
      ...(walkIn ? { walk: walkIn } : {}),
      ...(entrance ? { entrance } : {}),
      ...(first.ride.from.lifts ? { lifts: first.ride.from.lifts } : {}),
    },
    { kind: 'ticket', to: last.ride.to.name, fare: it.fare },
  ];
  rides.forEach(({ ride, i }, n) => {
    const board = boards.get(ride) as Board;
    const prev = rides[n - 1]?.ride;
    if (!prev) steps.push({ kind: 'platform', board });
    else {
      const between = it.legs[i - 1];
      const moved =
        prev.to.name !== ride.from.name
          ? {
              walkTo: {
                station: ride.from.name,
                distanceM: between?.kind === 'walk' ? between.distanceM : 0,
              },
            }
          : {};
      steps.push({
        kind: 'change',
        station: prev.to.name,
        board,
        ...moved,
        minutes: Math.floor(
          (Date.parse(ride.departAt.value ?? '') - Date.parse(prev.arriveAt.value ?? '')) / 60_000,
        ),
        ...(it.lift ? { lift: true } : {}),
      });
    }
    steps.push({
      kind: 'ride',
      line: ride.line,
      stops: [...ride.intermediateStops, ride.to.name],
      arriveAt: ride.arriveAt,
      ...(ride.help ? { help: ride.help } : {}),
    });
  });
  steps.push({
    kind: 'exit',
    station: last.ride.to.name,
    ...id(last.ride.to.station),
    ...(exit ? { entrance: exit } : {}),
    ...(last.ride.to.lifts ? { lifts: last.ride.to.lifts } : {}),
  });
  if (walkOut) steps.push({ kind: 'walk', walk: walkOut });
  return steps;
}

export interface LiftEnd {
  way: 'in' | 'out';
  station: string;
  /** The arm whose lift the walk uses. */
  arm?: string;
  /** Otherwise every lift in the operator's file; empty when it lists none. */
  lifts?: ListedLift[];
  /** The walk has steps that could not be avoided. */
  steps?: true;
}

/** Where a trip that needs lifts goes into and out of the metro. Empty for other trips. */
export function liftEnds(it: TransitItinerary): LiftEnd[] {
  if (!it.lift) return [];
  const end = (way: 'in' | 'out', i: number): LiftEnd[] => {
    const ride = it.legs[i];
    if (ride?.kind !== 'ride' || ride.mode !== 'metro') return [];
    const stop = way === 'in' ? ride.from : ride.to;
    const walk = it.legs[way === 'in' ? i - 1 : i + 1];
    const arm =
      walk?.kind === 'walk' ? (way === 'in' ? walk.to : walk.from).entrance?.arm : undefined;
    return [
      {
        way,
        station: stop.name,
        ...(arm ? { arm } : { lifts: stop.lifts ?? [] }),
        ...(walk?.kind === 'walk' && walk.steps ? { steps: true as const } : {}),
      },
    ];
  };
  const isRide = (l: TransitLeg) => l.kind === 'ride';
  return [...end('in', it.legs.findIndex(isRide)), ...end('out', it.legs.findLastIndex(isRide))];
}
