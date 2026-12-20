import type { LngLat } from './maps.js';
import { haversine } from './polyline.js';
import type { Sourced } from './provenance.js';
import type { RoadRoute } from './routing.js';
import type { TransitItinerary } from './transit.js';

// ---------------------------------------------------------------------------
// Railway stations, long-distance trains and park-and-ride (Phase 7, ADR-011).
// ---------------------------------------------------------------------------

/** A railway station from OpenStreetMap (packs/<area>/osm-places.json). */
export interface RailStation {
  id: string;
  name: { en: string; hi?: string | undefined };
  /** Indian Railways station code, e.g. "SC". */
  code?: string | undefined;
  at: LngLat;
  halt?: true | undefined;
}

/** A public car park within a short walk of a station, from OpenStreetMap. */
export interface StationParking {
  id: string;
  at: LngLat;
  station: string;
  stationM: number;
  name?: string | undefined;
  /** Marked as the station's own, not just one nearby. */
  forStation: boolean;
  fee: 'free' | 'charged' | 'unknown';
  capacity?: number | undefined;
}

/** Nearest first, with the distance in a straight line. */
export function nearestStations(at: LngLat, stations: readonly RailStation[], limit = 5) {
  return stations
    .map((s) => ({ ...s, meters: Math.round(haversine(at, s.at)) }))
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit);
}

/** One class of a long-distance train. */
export interface TrainClass {
  code: 'GEN' | 'SL' | '3A' | '2A' | 'CC';
  fare: Sourced<number>;
  /** Free seats; below 0 is a waiting list. */
  seats: Sourced<number>;
}
export interface LongTrain {
  number: string;
  name: string;
  from: { code: string; name: string; platform: Sourced<string> };
  to: { code: string; name: string };
  departAt: Sourced<string>;
  arriveAt: Sourced<string>;
  stops: number;
  classes: TrainClass[];
}
export interface TrainSearch {
  from: string;
  to: string;
  /** India date, "2026-12-21". */
  date: string;
}
/** A licensed timetable, or the labelled demo one. Live mode has none today. */
export interface RailProvider {
  readonly id: string;
  stations(): { code: string; name: string }[];
  trains(q: TrainSearch): Promise<LongTrain[]>;
}

/** Drive to a car park at a station, then go on by public transport. */
export interface ParkRide {
  id: string;
  lot: StationParking;
  lotFrom: 'osm' | 'demo';
  fee: Sourced<number>;
  drive: Pick<RoadRoute, 'id' | 'distanceM' | 'duration' | 'geometry' | 'tolls' | 'usesTolls'>;
  /** Parking and walking to the station. */
  parkMin: Sourced<number>;
  itinerary: TransitItinerary;
  /** From setting off by car to arriving. */
  totalMin: Sourced<number>;
}

/** Minutes to park, lock up and walk to the station. An assumption, not a measurement. */
export const PARK_MIN = 6;

/**
 * Car parks worth trying: not at the start, clearly nearer to the goal, and not far off the way.
 * One per station, the least detour first.
 */
export function parkRideLots(
  from: LngLat,
  to: LngLat,
  lots: readonly StationParking[],
  limit = 3,
): StationParking[] {
  const direct = haversine(from, to);
  const best = new Map<string, { lot: StationParking; score: number }>();
  for (const lot of lots) {
    const drive = haversine(from, lot.at);
    const rest = haversine(lot.at, to);
    if (drive < 800 || rest < 2000 || rest > direct * 0.9 || drive + rest > direct * 1.4) continue;
    // A station's own car park is the safer choice over one that just happens to be near.
    const score = drive + rest + (lot.forStation ? 0 : 1500) + lot.stationM;
    const old = best.get(lot.station);
    if (!old || score < old.score) best.set(lot.station, { lot, score });
  }
  return [...best.values()]
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.lot);
}
