import type { TicketRules, TimetableFile } from '@scarride/config';
import type { OfflineTimetable, TransitItinerary, TransitSource } from '@scarride/geo-core';
import type { ChosenPlace } from '@/components/trip/PlaceInput';
import { database } from '../idb';

/**
 * Saved trips and timetables (Phase 5, R9). They live in this browser only: no account, and
 * nothing about a saved trip is sent to a server.
 */
const run = database('sr-trips', ['trips', 'timetables']);

export interface SavedTrip {
  id: string;
  savedAt: number;
  regionId: string;
  regionName: { en: string; hi: string };
  mode: 'live' | 'demo';
  from: ChosenPlace;
  to: ChosenPlace;
  it: TransitItinerary;
  sources: TransitSource[];
  tickets?: TicketRules[] | undefined;
  /** The train picked last on the Saved trips page. */
  chosen?: Choice;
}
export interface Choice {
  it: TransitItinerary;
  /** Picked while already at the first station. */
  atStation: boolean;
}

/** A timetable as the API lists it; id is the city. */
export interface TimetableOffer extends TimetableFile {
  id: string;
}
export interface SavedTimetable {
  /** Pack folder; neighbouring cities share one. */
  id: string;
  mark: string;
  bytes: number;
  savedAt: number;
  /** Last time the server confirmed that this is the current file. */
  checkedAt: number;
  data: OfflineTimetable;
}

/** The same trip saved twice is one saved trip. */
export const tripKey = (t: Pick<SavedTrip, 'regionId' | 'from' | 'to' | 'it'>) =>
  [
    t.regionId,
    t.from.location,
    t.to.location,
    t.it.departAt,
    ...(t.it.lift ? ['lift'] : []),
    ...t.it.legs.flatMap((l) => (l.kind === 'ride' ? [l.line.name, l.departAt.value] : [])),
  ].join('|');

export const listTrips = async () =>
  ((await run('trips', 'readonly', (s) => s.getAll())) as SavedTrip[]).sort(
    (a, b) => b.savedAt - a.savedAt,
  );
export const countTrips = () => run('trips', 'readonly', (s) => s.count());
export const putTrip = (t: SavedTrip) => run('trips', 'readwrite', (s) => s.put(t));
export const deleteTrip = (id: string) => run('trips', 'readwrite', (s) => s.delete(id));

export const listTimetables = () =>
  run('timetables', 'readonly', (s) => s.getAll()) as Promise<SavedTimetable[]>;
export const deleteTimetable = (id: string) => run('timetables', 'readwrite', (s) => s.delete(id));
const putTimetable = (t: SavedTimetable) => run('timetables', 'readwrite', (s) => s.put(t));

export async function timetableOffers(apiUrl: string): Promise<TimetableOffer[]> {
  const res = await fetch(`${apiUrl}/v1/transit/timetables`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`timetables: ${res.status}`);
  return ((await res.json()) as { regions: TimetableOffer[] }).regions;
}

/** Puts the current file on the phone, or only notes the check when it is there already. */
export async function saveTimetable(apiUrl: string, offer: TimetableOffer): Promise<void> {
  const now = Date.now();
  const have = (await listTimetables()).find((t) => t.id === offer.area);
  if (have?.mark === offer.mark) {
    await putTimetable({ ...have, checkedAt: now });
    return;
  }
  const res = await fetch(`${apiUrl}/packs/${offer.path}`);
  if (!res.ok) throw new Error(`timetable: ${res.status}`);
  const data = (await res.json()) as OfflineTimetable;
  if (data.format !== 1 || data.area !== offer.area) throw new Error('timetable: wrong file');
  const { area, mark, bytes } = offer;
  await putTimetable({ id: area, mark, bytes, savedAt: now, checkedAt: now, data });
}

/** Only a trip by metro alone can be looked up again on the phone. */
export const metroOnly = (it: TransitItinerary) =>
  it.legs.every((l) => l.kind === 'walk' || l.mode === 'metro');

/** Hand-over to the planner on the home page; never in the address bar. */
export const PLAN_AGAIN = 'sr-plan-again';
export type PlanAgain = Pick<SavedTrip, 'regionId' | 'from' | 'to'> & {
  lift?: boolean;
  /** Public transport when left out; "all" compares every way. */
  mode?: 'all' | 'transit';
};
