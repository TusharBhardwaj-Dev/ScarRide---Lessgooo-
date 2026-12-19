import {
  haversine,
  type LngLat,
  retime,
  type StationEntrance,
  type TransitItinerary,
  type TransitLeg,
} from '@scarride/geo-core';
import type { Walker, WalkPath } from '../routing/walker.js';
import type { StationBook } from './stations.js';

/**
 * Sends the walk at each end of a metro trip to a real street entrance.
 *
 * The timetable puts a station at one point in the middle of the tracks, so engines end the
 * walk there. This picks the entrance with the shortest walk, leaving out entrances whose
 * position looks wrong, and works out the times again. If the walking engine does not answer,
 * the trip keeps the engine's walk and names no entrance.
 *
 * For someone who needs a lift, only entrances with one count and the walk keeps off mapped
 * steps. Where none can be picked, the trip lists the station's lifts instead of sending the
 * rider to a doubtful spot.
 */

/** Closer than this to the station's own point, the rider is at the station already. */
const AT_STATION_M = 60;

type WalkLeg = Extract<TransitLeg, { kind: 'walk' }>;
interface Choice {
  entrance: StationEntrance;
  path: WalkPath;
}

async function choose(
  book: StationBook,
  walker: Walker,
  station: string,
  street: LngLat,
  way: 'in' | 'out',
  lift: boolean,
): Promise<Choice | null> {
  const options = book.entrances(station).filter((e) => !lift || e.kinds.includes('lift'));
  if (options.length === 0) return null;
  const seconds = await walker.times(
    street,
    options.map((e) => e.location),
    way === 'in' ? 'to' : 'from',
    { avoidSteps: lift },
  );
  const reachable = options.flatMap((entrance, i) => {
    const sec = seconds[i];
    return sec == null ? [] : [{ entrance, sec }];
  });
  const entrance = reachable.sort((a, b) => a.sec - b.sec)[0]?.entrance;
  if (!entrance) return null;
  const path = await walker.path(
    way === 'in' ? street : entrance.location,
    way === 'in' ? entrance.location : street,
    { avoidSteps: lift },
  );
  if (!path) return null;
  const here = options.filter((e) => e.arm === entrance.arm);
  return {
    entrance: {
      arm: entrance.arm,
      kinds: lift
        ? ['lift']
        : (['lift', 'escalator', 'stairs'] as const).filter((k) =>
            here.some((e) => e.kinds.includes(k)),
          ),
      location: entrance.location,
    },
    path,
  };
}

/** At an end of the trip where no single lift was picked, names every lift of the station. */
function listLifts(legs: TransitLeg[], book: StationBook) {
  const isRide = (l: TransitLeg) => l.kind === 'ride';
  const first = legs.findIndex(isRide);
  const last = legs.findLastIndex(isRide);
  for (const [i, end, picked] of [
    [first, 'from', legs[first - 1]?.to.entrance],
    [last, 'to', legs[last + 1]?.from.entrance],
  ] as const) {
    const ride = legs[i];
    if (picked || ride?.kind !== 'ride' || !ride[end].station) continue;
    legs[i] = { ...ride, [end]: { ...ride[end], lifts: book.lifts(ride[end].station) } };
  }
}

export async function useEntrances(
  its: TransitItinerary[],
  book: StationBook,
  walker: Walker,
  { lift = false }: { lift?: boolean } = {},
): Promise<TransitItinerary[]> {
  const seen = new Map<string, Promise<Choice | null>>();
  const pick = (station: string, street: LngLat, way: 'in' | 'out') => {
    const key = `${way}|${station}`;
    const found =
      seen.get(key) ?? choose(book, walker, station, street, way, lift).catch((): null => null);
    seen.set(key, found);
    return found;
  };
  const replace = (walk: WalkLeg, c: Choice, way: 'in' | 'out'): WalkLeg => {
    const start = Date.parse(walk.departAt);
    const end = way === 'in' ? 'to' : 'from';
    return {
      ...walk,
      [end]: { ...walk[end], entrance: c.entrance },
      distanceM: c.path.distanceM,
      arriveAt: new Date(start + c.path.sec * 1000).toISOString(),
      geometry: c.path.geometry,
      ...(c.path.steps ? { steps: true } : {}),
    };
  };

  return Promise.all(
    its.map(async (it) => {
      const legs = [...it.legs];
      const last = legs.length - 1;
      for (const [way, i, next] of [
        ['in', 0, 1],
        ['out', last, last - 1],
      ] as const) {
        const walk = legs[i];
        const ride = legs[next];
        if (walk?.kind !== 'walk' || ride?.kind !== 'ride') continue;
        const at = way === 'in' ? ride.from : ride.to;
        const street = way === 'in' ? walk.from.location : walk.to.location;
        if (!at.station || haversine(street, at.location) < AT_STATION_M) continue;
        const c = await pick(at.station, street, way);
        if (c) legs[i] = replace(walk, c, way);
      }
      if (lift) listLifts(legs, book);
      return { ...retime(it, legs), ...(lift ? { lift: true as const } : {}) };
    }),
  );
}
