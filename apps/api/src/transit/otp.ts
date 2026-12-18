import {
  RoutingError,
  doorToDoorTotal,
  totalFare,
  type LngLat,
  type Sourced,
  type TransitItinerary,
  type TransitLeg,
  type TransitMode,
  type TransitPlan,
  type TransitPlanRequest,
  type TransitProvider,
  type TransitSource,
} from '@scarride/geo-core';
import { fetchJson } from '../routing/http.js';
import { ALLOWANCES, allowanceMethod } from './allowances.js';

/**
 * OpenTripPlanner 2 (GTFS GraphQL API) for one region pack (ADR-007).
 * Times come from the operators' published timetables, so they are 'scheduled';
 * fares from the feed's fare files are 'official'.
 */

const OTP_MODES: Record<TransitMode, string[]> = {
  metro: ['SUBWAY', 'MONORAIL'],
  bus: ['BUS'],
  rail: ['RAIL'],
};

/** GTFS route_type families OTP reports, back to our names. */
function ourMode(otp: string): TransitMode | null {
  if (otp === 'SUBWAY' || otp === 'MONORAIL' || otp === 'TRAM') return 'metro';
  if (otp === 'BUS' || otp === 'COACH' || otp === 'TROLLEYBUS') return 'bus';
  if (otp === 'RAIL') return 'rail';
  return null;
}

export const PLAN_QUERY = `
query Plan($origin: PlanLabeledLocationInput!, $destination: PlanLabeledLocationInput!,
           $dateTime: PlanDateTimeInput!, $first: Int!, $modes: PlanModesInput!) {
  planConnection(origin: $origin, destination: $destination, dateTime: $dateTime,
                 first: $first, modes: $modes) {
    edges { node {
      start end duration numberOfTransfers walkDistance waitingTime
      legs {
        mode transitLeg distance headsign
        start { scheduledTime } end { scheduledTime }
        from { name lat lon stop { gtfsId } }
        to { name lat lon stop { gtfsId } }
        route { gtfsId shortName longName color textColor agency { name } }
        intermediateStops { name }
        legGeometry { points }
        fareProducts { product { name ... on DefaultFareProduct { price { amount currency { code } } } } }
      }
    } }
  }
}`;

interface OtpPlace {
  name: string;
  lat: number;
  lon: number;
  stop?: { gtfsId: string } | null;
}
interface OtpLeg {
  mode: string;
  transitLeg: boolean;
  distance: number;
  headsign?: string | null;
  start: { scheduledTime: string };
  end: { scheduledTime: string };
  from: OtpPlace;
  to: OtpPlace;
  route?: {
    gtfsId: string;
    shortName?: string | null;
    longName?: string | null;
    color?: string | null;
    textColor?: string | null;
    agency?: { name: string } | null;
  } | null;
  intermediateStops?: { name: string }[] | null;
  legGeometry?: { points: string } | null;
  fareProducts?: {
    product: { name: string; price?: { amount: number; currency: { code: string } } | null };
  }[];
}
interface OtpItinerary {
  start: string;
  end: string;
  duration: number;
  numberOfTransfers: number;
  walkDistance: number;
  waitingTime: number;
  legs: OtpLeg[];
}

export interface OtpOptions {
  url: string;
  /** Feeds in this graph, from the pack's transit.yaml. */
  sources: TransitSource[];
  /** Per feed id: the fares in the feed are official and complete for that operator. */
  faresInFeed: Record<string, boolean>;
  timeoutMs?: number;
  now?: () => number;
}

const place = (p: OtpPlace) => ({
  name: p.name,
  location: [p.lon, p.lat] as LngLat,
  ...(p.stop?.gtfsId ? { id: p.stop.gtfsId } : {}),
});

const hex = (c?: string | null) =>
  c && /^[0-9a-f]{6}$/i.test(c) ? `#${c.toUpperCase()}` : undefined;

export class OtpTransitProvider implements TransitProvider {
  constructor(private readonly opts: OtpOptions) {}

  async plan(req: TransitPlanRequest): Promise<TransitPlan> {
    const loc = (p: LngLat, label: string) => ({
      label,
      location: { coordinate: { latitude: p[1], longitude: p[0] } },
    });
    const variables = {
      origin: loc(req.from, 'Start'),
      destination: loc(req.to, 'Destination'),
      dateTime:
        req.time.type === 'depart'
          ? { earliestDeparture: req.time.at }
          : { latestArrival: req.time.at },
      first: req.limit,
      modes: {
        transit: { transit: req.modes.flatMap((m) => OTP_MODES[m].map((mode) => ({ mode }))) },
      },
    };
    const { status, body } = await fetchJson(`${this.opts.url}/otp/gtfs/v1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: PLAN_QUERY, variables }),
      timeoutMs: this.opts.timeoutMs ?? 8000,
    });
    const b = body as {
      data?: { planConnection?: { edges: { node: OtpItinerary }[] } };
      errors?: { message: string }[];
    };
    if (status !== 200 || b.errors?.length || !b.data?.planConnection) {
      throw new RoutingError(
        'provider-down',
        `Transit engine: ${b.errors?.[0]?.message ?? `HTTP ${status}`}`,
      );
    }
    const asOf = new Date((this.opts.now ?? Date.now)()).toISOString();
    const itineraries = b.data.planConnection.edges
      .map((e, i) => this.itinerary(e.node, i, asOf))
      // Walking-only answers are already covered by the walk route (Phase 3).
      .filter((it): it is TransitItinerary => it !== null);
    const used = new Set(
      itineraries.flatMap((it) =>
        it.legs.flatMap((l) => (l.kind === 'ride' && l.from.id ? [l.from.id.split(':')[0]] : [])),
      ),
    );
    return { itineraries, sources: this.opts.sources.filter((s) => used.has(s.id)) };
  }

  private itinerary(it: OtpItinerary, index: number, asOf: string): TransitItinerary | null {
    const legs: TransitLeg[] = [];
    const rideFares: Sourced<number>[] = [];
    let rideSec = 0;
    let walkSec = 0;
    let metroEntries = 0;
    for (const l of it.legs) {
      const geometry = { polyline: l.legGeometry?.points ?? '', precision: 5 as const };
      const durSec = (Date.parse(l.end.scheduledTime) - Date.parse(l.start.scheduledTime)) / 1000;
      if (!l.transitLeg) {
        walkSec += durSec;
        legs.push({
          kind: 'walk',
          from: place(l.from),
          to: place(l.to),
          departAt: l.start.scheduledTime,
          arriveAt: l.end.scheduledTime,
          distanceM: Math.round(l.distance),
          geometry,
        });
        continue;
      }
      const mode = ourMode(l.mode);
      if (!mode || !l.route) return null;
      rideSec += durSec;
      if (mode !== 'bus') metroEntries++;
      const feedId = l.route.gtfsId.split(':')[0] ?? '';
      const source = this.opts.sources.find((s) => s.id === feedId);
      const sched = (v: string): Sourced<string> => ({
        value: v,
        provenance: 'scheduled',
        source: source?.publisher ?? feedId,
        asOf: source?.feedDate ?? asOf,
      });
      const fare = this.fare(l, feedId, source, asOf);
      rideFares.push(fare);
      legs.push({
        kind: 'ride',
        mode,
        line: {
          name: l.route.longName || l.route.shortName || 'Line',
          ...(l.route.shortName ? { shortName: l.route.shortName } : {}),
          ...(hex(l.route.color) ? { color: hex(l.route.color) } : {}),
          ...(hex(l.route.textColor) ? { textColor: hex(l.route.textColor) } : {}),
          operator: l.route.agency?.name ?? source?.publisher ?? feedId,
          ...(l.headsign ? { headsign: l.headsign } : {}),
        },
        from: place(l.from),
        to: place(l.to),
        departAt: sched(l.start.scheduledTime),
        arriveAt: sched(l.end.scheduledTime),
        intermediateStops: (l.intermediateStops ?? []).map((s) => s.name),
        distanceM: Math.round(l.distance),
        geometry,
        fare,
      });
    }
    if (!legs.some((l) => l.kind === 'ride')) return null;

    const feedDates = this.opts.sources.map((s) => s.feedDate).sort();
    const timetable = (v: number): Sourced<number> => ({
      value: Math.round(v),
      provenance: 'scheduled',
      source: 'Operator timetables',
      asOf: feedDates[0] ?? asOf,
    });
    const allowance = (v: number, kind: 'inStation' | 'ticketing'): Sourced<number> => ({
      value: v,
      provenance: 'estimated',
      source: 'ScarRide door-to-door allowance',
      asOf,
      method: allowanceMethod(kind),
    });
    return {
      id: `otp-${index}-${Date.parse(it.start)}`,
      departAt: it.start,
      arriveAt: it.end,
      legs,
      transfers: it.numberOfTransfers,
      walkDistanceM: Math.round(it.walkDistance),
      fare: totalFare(rideFares, asOf),
      doorToDoor: doorToDoorTotal({
        walkSec: timetable(walkSec),
        inStationSec: allowance(metroEntries * ALLOWANCES.inStationSecPerStationRide, 'inStation'),
        ticketingSec: allowance(metroEntries > 0 ? ALLOWANCES.ticketingSec : 0, 'ticketing'),
        waitSec: timetable(it.waitingTime),
        rideSec: timetable(rideSec),
      }),
    };
  }

  private fare(
    l: OtpLeg,
    feedId: string,
    source: TransitSource | undefined,
    asOf: string,
  ): Sourced<number> {
    const price = (l.fareProducts ?? [])
      .map((f) => f.product.price)
      .find((p) => p?.currency.code === 'INR');
    if (price && this.opts.faresInFeed[feedId]) {
      return {
        value: price.amount,
        provenance: 'official',
        source: `${source?.publisher ?? feedId} fare table`,
        asOf: source?.feedDate ?? asOf,
      };
    }
    return {
      value: null,
      provenance: 'unavailable',
      source: 'Fare not in the operator feed',
      asOf,
    };
  }
}
