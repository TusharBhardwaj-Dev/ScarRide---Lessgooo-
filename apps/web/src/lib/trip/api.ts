import type { TicketRules } from '@scarride/config';
import type {
  LngLat,
  MapProfile,
  Place,
  RoadMode,
  RoadRoute,
  Sourced,
  TransitItinerary,
  TransitMode,
  TransitSource,
  TripTime,
} from '@scarride/geo-core';

export interface RouteOption extends RoadRoute {
  fastest: boolean;
  tollFree: boolean;
}

export interface RoutesResult {
  profile: MapProfile;
  regionId: string;
  trafficAware: boolean;
  options: RouteOption[];
  tollFreeComparison?:
    | { tollFreeId: string; extraMinutes: number; saves: Sourced<number> }
    | { tollFreeId: null; reason: 'no-toll-free-route' };
}

export interface SearchResult extends Sourced<Place[]> {
  profile: MapProfile;
}

/** API errors carry a stable code (see apps/api routing.controller.ts). */
export class TripApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'TripApiError';
  }
}

async function post<T>(
  apiUrl: string,
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new TripApiError('network', 'network', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { code?: string; message?: unknown };
  if (!res.ok) {
    const code = data.code ?? (res.status === 400 ? 'bad-request' : 'error');
    throw new TripApiError(
      code,
      typeof data.message === 'string' ? data.message : code,
      res.status,
    );
  }
  return data as T;
}

export const searchPlaces = (
  apiUrl: string,
  b: { sessionId: string; q: string; near?: LngLat; sessionToken: string; lang: string },
  signal?: AbortSignal,
) => post<SearchResult>(apiUrl, '/v1/places/search', b, signal);

export const placeDetails = (
  apiUrl: string,
  b: { sessionId: string; id: string; sessionToken: string; lang: string },
) => post<{ profile: MapProfile; place: Place | null }>(apiUrl, '/v1/places/details', b);

export const reversePlace = (apiUrl: string, b: { sessionId: string; at: LngLat; lang: string }) =>
  post<{ profile: MapProfile; place: Place | null }>(apiUrl, '/v1/places/reverse', b);

export const planRoutes = (
  apiUrl: string,
  b: {
    sessionId: string;
    stops: LngLat[];
    mode: RoadMode;
    time: TripTime;
    avoidTolls: boolean;
    lang: string;
  },
) => post<RoutesResult>(apiUrl, '/v1/routes', b);

export interface TransitResult {
  regionId: string;
  mode: 'live' | 'demo' | 'off';
  /** timetables: answered; no-timetables: none for this region yet; open-map-only: Google map session. */
  coverage: 'timetables' | 'no-timetables' | 'open-map-only';
  itineraries: TransitItinerary[];
  sources: TransitSource[];
  timetableDate?: string;
  /** Operators left out because their published timetable has ended. */
  missing?: { operator: string; endedOn: string }[];
  /** The operators' ticket rules, for the trip guide. */
  tickets?: TicketRules[];
  /** Only when lifts were asked for: whether this city has any lift information. */
  lifts?: 'entrances' | 'no-data';
}

export const planTransit = (
  apiUrl: string,
  b: {
    sessionId: string;
    from: LngLat;
    to: LngLat;
    time: TripTime;
    modes: TransitMode[];
    lift: boolean;
  },
) => post<TransitResult>(apiUrl, '/v1/transit/plan', b);

/** "2026-12-18T09:00" typed in a date-time field, read as India time. */
export function istInputToIso(v: string): string {
  return `${v}:00+05:30`;
}

/** Now in India time, formatted for a date-time field (minute precision). */
export function istNowInput(offsetMin = 0): string {
  const d = new Date(Date.now() + offsetMin * 60_000 + 5.5 * 3600_000);
  return d.toISOString().slice(0, 16);
}
