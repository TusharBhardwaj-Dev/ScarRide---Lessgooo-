import type { TicketRules } from '@scarride/config';
import type {
  CabKind,
  CabQuote,
  CabTrip,
  FareRule,
  LngLat,
  LongTrain,
  Bilingual,
  ParkRide,
  RailStation,
  TrainSearch,
  MapProfile,
  MeetPoint,
  Place,
  RoadMode,
  RoadRoute,
  Sourced,
  TransitItinerary,
  TransitMode,
  Provenance,
  TransitSource,
  TravelAlert,
  TripTime,
} from '@scarride/geo-core';
import { demoNow, readReplay, replayBody } from '../demo/replay';

export interface RouteOption extends RoadRoute {
  fastest: boolean;
  tollFree: boolean;
}

export interface RoutesResult {
  profile: MapProfile;
  regionId: string;
  trafficAware: boolean;
  options: RouteOption[];
  /** How many flooded or closed points these routes keep away from. */
  avoided?: number;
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
) => post<RoutesResult>(apiUrl, '/v1/routes', { ...b, time: atDemoTime(b.time), ...replayBody() });

/** While a demo scenario runs, "now" is the scenario's time. */
export const atDemoTime = (time: TripTime): TripTime =>
  time.type === 'now' && readReplay()
    ? { type: 'depart', at: new Date(demoNow()).toISOString() }
    : time;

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
) =>
  post<TransitResult>(apiUrl, '/v1/transit/plan', {
    ...b,
    time: atDemoTime(b.time),
    ...replayBody(),
  });

/** Mirrors apps/api cab.service.ts. */
export interface CabResult {
  regionId: string;
  /** The city the ride starts in, whose fares apply; null when outside every city we know. */
  cityId: string | null;
  leavesCity: boolean;
  quotes: 'live' | 'demo' | 'off';
  notifiedFares: boolean;
  trip: CabTrip;
  options: CabQuote[];
  /** Auto fare for reaching a station, where one is known. */
  feeder?: { rule: FareRule; provenance: Provenance };
}
export const quoteCabs = (apiUrl: string, b: { sessionId: string } & CabTrip) =>
  post<CabResult>(apiUrl, '/v1/cabs/quotes', b);

export interface TicketOffer {
  offerId: string;
  seller: string;
  lines: { title: string; price: number }[];
  total: Sourced<number>;
}
export interface Ticket {
  id: string;
  kind: 'metro' | 'cab';
  seller: string;
  from: string;
  to: string;
  count: number;
  total: Sourced<number>;
  status: 'active' | 'cancelled' | 'complete';
  payment: 'paid' | 'refunded' | 'not-paid';
  code?: string;
  validTo?: string;
  vehicle?: CabKind;
  note: string;
}
export interface TicketWanted {
  kind: 'metro' | 'cab';
  from: { name: string; at: LngLat };
  to: { name: string; at: LngLat };
  ridesM: number[];
  durationSec?: number;
  at: string;
  companyId?: string;
}
export const offerTicket = (
  apiUrl: string,
  b: TicketWanted & { sessionId: string; count: number },
) => post<TicketOffer>(apiUrl, '/v1/tickets/offer', b);
export const confirmTicket = (apiUrl: string, offerId: string) =>
  post<Ticket>(apiUrl, '/v1/tickets/confirm', { offerId });
export const followTicket = (apiUrl: string, id: string, action: 'status' | 'cancel') =>
  post<Ticket>(apiUrl, `/v1/tickets/${id}/${action}`, {});

async function get<T>(apiUrl: string, path: string): Promise<T> {
  const res = await fetch(`${apiUrl}${path}`);
  if (!res.ok) throw new TripApiError('error', path, res.status);
  return (await res.json()) as T;
}
export interface RailStations {
  source: string;
  asOf: string;
  stations: RailStation[];
}
export const railStations = (apiUrl: string, region: string) =>
  get<RailStations>(apiUrl, `/v1/rail/stations?region=${encodeURIComponent(region)}`);

/** Mirrors apps/api rail.service.ts. */
export interface TrainsResult {
  mode: 'live' | 'demo' | 'off';
  stations: { code: string; name: string }[];
  trains: LongTrain[];
}
export const trainStations = (apiUrl: string) => get<TrainsResult>(apiUrl, '/v1/rail/trains');
export const findTrains = (apiUrl: string, q: TrainSearch) =>
  post<TrainsResult>(apiUrl, '/v1/rail/trains', q);

export interface ParkRideResult {
  regionId: string;
  mode: 'live' | 'demo' | 'off';
  options: ParkRide[];
  source?: string;
}
export const parkAndRide = (
  apiUrl: string,
  b: { sessionId: string; from: LngLat; to: LngLat; at: string },
) => post<ParkRideResult>(apiUrl, '/v1/transit/park-ride', { ...b, ...replayBody() });

/** Mirrors apps/api alerts.service.ts. */
export interface AlertsResult {
  mode: 'live' | 'demo' | 'off';
  alerts: TravelAlert[];
  checked: { notices: boolean; feed: string | null; reports: boolean };
}
export const listAlerts = (
  apiUrl: string,
  b: { region: string; at: string; from?: LngLat; to?: LngLat },
) => post<AlertsResult>(apiUrl, '/v1/alerts', { ...b, ...replayBody() });

export type HazardKind = 'waterlogging' | 'closure' | 'crowd';
export const reportHazard = (apiUrl: string, b: { region: string; kind: HazardKind; at: LngLat }) =>
  post<{ state: 'waiting' }>(apiUrl, '/v1/hazards', b);

export interface DemoScenario {
  id: string;
  title: Bilingual;
  about: Bilingual;
  startAt: string;
  /** Minutes at which something changes. */
  changes: number[];
}
export const demoScenarios = (apiUrl: string) => get<DemoScenario[]>(apiUrl, '/v1/demo/scenarios');

/** Puts the shared made-up organization back as it was. */
export const resetDemoServer = (apiUrl: string) => post(apiUrl, '/v1/demo/reset', {});

export interface MeetOption {
  point: MeetPoint;
  trips: TransitItinerary[];
  longestMin: number;
  shortestMin: number;
}
export interface MeetResult {
  mode: 'live' | 'demo' | 'off';
  options: MeetOption[];
}
export const findMeeting = (
  apiUrl: string,
  b: { sessionId: string; origins: LngLat[]; at: string },
) => post<MeetResult>(apiUrl, '/v1/meet', { ...b, ...replayBody() });

/** "2026-12-18T09:00" typed in a date-time field, read as India time. */
export function istInputToIso(v: string): string {
  return `${v}:00+05:30`;
}

/** Now in India time, formatted for a date-time field (minute precision). */
export function istNowInput(offsetMin = 0): string {
  const d = new Date(Date.now() + offsetMin * 60_000 + 5.5 * 3600_000);
  return d.toISOString().slice(0, 16);
}
