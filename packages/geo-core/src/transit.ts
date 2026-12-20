import type { Reliability } from './community.js';
import type { CrowdLevel, ServiceState } from './replay.js';
import type { LngLat } from './maps.js';
import { combineSourced, type Sourced } from './provenance.js';

// ---------------------------------------------------------------------------
// Public transport (Phase 4, ADR-007). Timetables come from operator GTFS feeds
// in a region pack, or from the labelled demo network in Demo mode.
// ---------------------------------------------------------------------------

/** Vehicle kinds we show. "rail" = rapid/suburban rail such as Namo Bharat. */
export const TRANSIT_MODES = ['metro', 'bus', 'rail'] as const;
export type TransitMode = (typeof TRANSIT_MODES)[number];

export interface TransitPlanRequest {
  from: LngLat;
  to: LngLat;
  /** ISO time with offset. Leave now = depart at the current time. */
  time: { type: 'depart' | 'arrive'; at: string };
  modes: TransitMode[];
  /** At most this many options. */
  limit: number;
  /** Demo only: how the made-up lines run just now (replay.ts). */
  service?: ServiceState;
}

export interface TransitStopRef {
  name: string;
  location: LngLat;
  /** Feed-scoped stop id, e.g. "DMRC:1". */
  id?: string;
  /** Platform number from the operator's file, for this train. */
  platform?: string;
  /** Station code with a station guide, e.g. "AME". */
  station?: string;
  /** Street entrance this walk uses, from the operator's file. */
  entrance?: StationEntrance;
  /**
   * On a trip that needs lifts, where no single entrance could be picked: every arm of the
   * station with a lift in the operator's file.
   */
  lifts?: ListedLift[];
}

export interface ListedLift {
  arm: string;
  /** The file's position for this lift looks wrong. */
  doubt?: true;
}

export interface StationEntrance {
  /** The operator's name for one leg of the station, "A" to "F". */
  arm: string;
  kinds: ('lift' | 'escalator' | 'stairs')[];
  location: LngLat;
}

export interface TurnBack {
  /** Get off here. */
  stop: string;
  towards: string;
  /** More than one when trains leave from either. */
  platforms: string[];
}

/** For a missed stop or a train the wrong way. Parts the station guides can't answer are absent. */
export interface RideHelp {
  /** The first stop after boarding, so a rider can tell they are going the right way. */
  firstStop: string;
  /** The ride ends where the line ends, so the stop can't be missed. */
  lastStation?: true;
  missed?: TurnBack;
  wrongWay?: TurnBack;
}

/** The whole line of a ride, also past both ends, so guidance can follow a rider who goes wrong. */
export interface LineWay {
  stops: {
    name: string;
    location: LngLat;
    /** Platforms towards the end of `stops` ("ahead") and the other way. */
    platforms?: { ahead?: string[]; back?: string[] };
  }[];
  /** Where the ride starts and ends in `stops`; it always runs towards the last one. */
  board: number;
  alight: number;
  /** Seconds between each stop and the next, without the time it stands there. */
  runSec: number[];
  dwellSec: number;
  /** The last station either way. */
  towards: { ahead: string; back: string };
}

/** A made-up line: its trains run at a fixed interval. */
export interface DemoLine extends LineWay {
  everySec: number;
}

export interface TransitLine {
  /** "Yellow Line", "534", "Blue Line". */
  name: string;
  shortName?: string;
  /** "#RRGGBB" from the feed, if any. */
  color?: string;
  textColor?: string;
  operator: string;
  /** Direction shown on the vehicle, e.g. "towards Samaypur Badli". */
  headsign?: string;
}

export type TransitLeg =
  | {
      kind: 'walk';
      from: TransitStopRef;
      to: TransitStopRef;
      departAt: string;
      arriveAt: string;
      distanceM: number;
      geometry: { polyline: string; precision: 5 | 6 };
      /** On a trip that needs lifts: no way without mapped steps was found for this walk. */
      steps?: true;
    }
  | {
      kind: 'ride';
      mode: TransitMode;
      line: TransitLine;
      from: TransitStopRef;
      to: TransitStopRef;
      /** Times from the timetable ('scheduled'), the demo network ('demo') or live data. */
      departAt: Sourced<string>;
      arriveAt: Sourced<string>;
      /** Stops between boarding and alighting, in order. */
      intermediateStops: string[];
      distanceM: number;
      geometry: { polyline: string; precision: 5 | 6 };
      /** Fare for this ride alone, when the fare is per ride. */
      fare?: Sourced<number>;
      /** This ride is covered by the ticket bought for an earlier ride (one fare across lines). */
      fareIncluded?: true;
      help?: RideHelp;
      /** How late it runs. The times above already include it. Needs live or Demo data. */
      delayMin?: Sourced<number>;
      crowd?: Sourced<CrowdLevel>;
      /** Hidden until enough rides are known (R3). */
      reliability?: Sourced<Reliability>;
      /** For live guidance, where the operator's file has the whole line. */
      way?: LineWay;
      /** Only on the made-up Demo network, for the simulated rider (demo-ride.ts). */
      demoLine?: DemoLine;
    };

/** R2: where the minutes go, door to door. Each part keeps its own label. */
export interface DoorToDoor {
  walkSec: Sourced<number>;
  inStationSec: Sourced<number>;
  ticketingSec: Sourced<number>;
  waitSec: Sourced<number>;
  rideSec: Sourced<number>;
  /** Sum of the parts, with the weakest label. */
  totalSec: Sourced<number>;
}

export interface TransitItinerary {
  id: string;
  /** Leave the start point at: early enough to buy a ticket and reach the platform. */
  departAt: string;
  /** Reach the destination at. The time from departAt to here is doorToDoor.totalSec. */
  arriveAt: string;
  legs: TransitLeg[];
  transfers: number;
  walkDistanceM: number;
  /** Total fare in rupees for the whole trip; 'unavailable' when any ride's fare is unknown. */
  fare: Sourced<number>;
  doorToDoor: DoorToDoor;
  /** Planned for someone who needs lifts: metro entrances are ones with a lift. */
  lift?: true;
}

export interface TransitSource {
  id: string;
  publisher: string;
  /** Exact credit text the licence asks for. */
  attribution: string;
  licence: string;
  url: string;
  /** Feed's own last-updated or fetch date. */
  feedDate: string;
}

export interface TransitPlan {
  itineraries: TransitItinerary[];
  /** Every feed the answer used, for the source line under the results. */
  sources: TransitSource[];
}

export interface TransitProvider {
  plan(req: TransitPlanRequest): Promise<TransitPlan>;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Adds the parts of a door-to-door breakdown into a labelled total. */
export function doorToDoorTotal(parts: Omit<DoorToDoor, 'totalSec'>): DoorToDoor {
  const list = [
    parts.walkSec,
    parts.inStationSec,
    parts.ticketingSec,
    parts.waitSec,
    parts.rideSec,
  ];
  return { ...parts, totalSec: combineSourced(list, sum) };
}

/** Adds per-ride fares; unavailable if any ride lacks one. */
export function totalFare(fares: Sourced<number>[], asOf: string): Sourced<number> {
  if (fares.length === 0)
    return { value: 0, provenance: 'official', source: 'No paid rides', asOf };
  return combineSourced(fares, sum);
}
