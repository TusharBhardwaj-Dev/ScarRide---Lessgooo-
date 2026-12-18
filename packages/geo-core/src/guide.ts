import type { Sourced } from './provenance.js';
import type {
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
  | { kind: 'enter'; station: string; stationId?: string; walk?: Walk; entrance?: StationEntrance }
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
    }
  | { kind: 'exit'; station: string; stationId?: string; entrance?: StationEntrance }
  | { kind: 'walk'; walk: Walk };

export interface Walk {
  distanceM: number;
  sec: number;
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
    ? { distanceM: l.distanceM, sec: (Date.parse(l.arriveAt) - Date.parse(l.departAt)) / 1000 }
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
  });
  if (walkOut) steps.push({ kind: 'walk', walk: walkOut });
  return steps;
}
