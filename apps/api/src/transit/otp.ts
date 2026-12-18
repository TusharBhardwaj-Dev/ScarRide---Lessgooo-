import {
  RoutingError,
  type LngLat,
  type TransitMode,
  type TransitPlan,
  type TransitPlanRequest,
  type TransitProvider,
} from '@scarride/geo-core';
import { fetchJson } from '../routing/http.js';
import { ItineraryComposer, type EngineItinerary, type FeedOptions } from './compose.js';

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
        fareProducts { id product { name ... on DefaultFareProduct { price { amount currency { code } } } } }
      }
    } }
  }
}`;

export interface OtpOptions extends FeedOptions {
  url: string;
  timeoutMs?: number;
  now?: () => number;
}

export class OtpTransitProvider implements TransitProvider {
  private readonly composer: ItineraryComposer;

  constructor(private readonly opts: OtpOptions) {
    this.composer = new ItineraryComposer({ ...opts, engine: 'otp', precision: 5, mode: ourMode });
  }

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
      data?: { planConnection?: { edges: { node: EngineItinerary }[] } };
      errors?: { message: string }[];
    };
    if (status !== 200 || b.errors?.length || !b.data?.planConnection) {
      throw new RoutingError(
        'provider-down',
        `Transit engine: ${b.errors?.[0]?.message ?? `HTTP ${status}`}`,
      );
    }
    const asOf = new Date((this.opts.now ?? Date.now)()).toISOString();
    return this.composer.plan(
      b.data.planConnection.edges.map((e) => e.node),
      asOf,
    );
  }
}
