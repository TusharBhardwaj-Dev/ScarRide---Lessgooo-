import {
  RoutingError,
  type LngLat,
  type TransitMode,
  type TransitPlan,
  type TransitPlanRequest,
  type TransitProvider,
} from '@scarride/geo-core';
import { fetchJson } from '../routing/http.js';
import {
  ItineraryComposer,
  type EngineItinerary,
  type EnginePlace,
  type FeedOptions,
} from './compose.js';

/**
 * MOTIS 2 (REST API) for one region pack (ADR-007): used where OpenTripPlanner misses the
 * speed gate. MOTIS fares are experimental, so this adapter never reads fares.
 */

/** RAIL is spelled out because MOTIS's own RAIL group also contains SUBWAY. */
const MOTIS_MODES: Record<TransitMode, string[]> = {
  metro: ['SUBWAY', 'TRAM'],
  bus: ['BUS', 'COACH'],
  rail: ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'SUBURBAN'],
};
const ourMode = (m: string): TransitMode | null =>
  (Object.keys(MOTIS_MODES) as TransitMode[]).find((k) => MOTIS_MODES[k].includes(m)) ?? null;

/** Longest walk to the first stop or from the last one. Same as OpenTripPlanner's default. */
const MAX_WALK_SEC = 45 * 60;
const WALK_SPEED_MPS = 1.25;
/**
 * MOTIS keeps looking until it has enough options, even into the next day. A bus tomorrow
 * morning is not an answer to "leave at 20:15", so later (or much earlier) ones are dropped.
 */
export const MAX_SHIFT_MS = 3 * 3600_000;

interface MotisPlace {
  name: string;
  lat: number;
  lon: number;
  stopId?: string;
}
interface MotisLeg {
  mode: string;
  from: MotisPlace;
  to: MotisPlace;
  duration: number;
  distance?: number;
  scheduledStartTime: string;
  scheduledEndTime: string;
  headsign?: string;
  routeId?: string;
  routeShortName?: string;
  routeLongName?: string;
  routeColor?: string;
  routeTextColor?: string;
  agencyName?: string;
  intermediateStops?: MotisPlace[];
  legGeometry?: { points: string };
}
interface MotisItinerary {
  startTime: string;
  endTime: string;
  duration: number;
  transfers: number;
  legs: MotisLeg[];
}

export interface MotisOptions extends FeedOptions {
  url: string;
  timeoutMs?: number;
  now?: () => number;
}

/** MOTIS answers in UTC; the rest of the app uses India time with its offset. */
const ist = (iso: string) =>
  new Date(Date.parse(iso) + 330 * 60_000).toISOString().replace(/\.\d+Z$/, '+05:30');

export class MotisTransitProvider implements TransitProvider {
  private readonly composer: ItineraryComposer;

  constructor(private readonly opts: MotisOptions) {
    this.composer = new ItineraryComposer({
      ...opts,
      engine: 'motis',
      precision: 6,
      mode: ourMode,
    });
  }

  async plan(req: TransitPlanRequest): Promise<TransitPlan> {
    const at = Date.parse(req.time.at);
    const arriveBy = req.time.type !== 'depart';
    const latLng = (p: LngLat) => `${p[1]},${p[0]}`;
    const query = new URLSearchParams({
      fromPlace: latLng(req.from),
      toPlace: latLng(req.to),
      time: new Date(at).toISOString(),
      arriveBy: String(arriveBy),
      numItineraries: String(req.limit),
      transitModes: req.modes.flatMap((m) => MOTIS_MODES[m]).join(','),
      // Walking the whole way is the walk route's job (Phase 3).
      directModes: '',
      maxPreTransitTime: String(MAX_WALK_SEC),
      maxPostTransitTime: String(MAX_WALK_SEC),
      pedestrianSpeed: String(WALK_SPEED_MPS),
    });
    const { status, body } = await fetchJson(`${this.opts.url}/api/v5/plan?${query}`, {
      timeoutMs: this.opts.timeoutMs ?? 8000,
    });
    const b = body as { itineraries?: MotisItinerary[]; error?: string } | null;
    if (status !== 200 || !b?.itineraries)
      throw new RoutingError('provider-down', `Transit engine: ${b?.error ?? `HTTP ${status}`}`);

    const near = b.itineraries
      .filter((it) =>
        arriveBy
          ? at - Date.parse(it.endTime) <= MAX_SHIFT_MS
          : Date.parse(it.startTime) - at <= MAX_SHIFT_MS,
      )
      .sort((x, y) =>
        arriveBy
          ? Date.parse(y.startTime) - Date.parse(x.startTime)
          : Date.parse(x.endTime) - Date.parse(y.endTime),
      )
      .slice(0, req.limit);
    return this.composer.plan(
      near.map((it) => this.toEngine(it)),
      new Date((this.opts.now ?? Date.now)()).toISOString(),
    );
  }

  /** MOTIS ids are "<feed>_<id>"; ours are "<feed>:<id>". */
  private scoped(id: string | undefined): string | undefined {
    const feed = this.opts.sources.find((s) => id?.startsWith(`${s.id}_`));
    return feed && id ? `${feed.id}:${id.slice(feed.id.length + 1)}` : undefined;
  }

  private toEngine(it: MotisItinerary): EngineItinerary {
    const place = (p: MotisPlace): EnginePlace => {
      const gtfsId = this.scoped(p.stopId);
      return { name: p.name, lat: p.lat, lon: p.lon, ...(gtfsId ? { stop: { gtfsId } } : {}) };
    };
    let walkDistance = 0;
    let movingSec = 0;
    const legs = it.legs.map((l) => {
      const transitLeg = l.mode !== 'WALK';
      if (!transitLeg) walkDistance += l.distance ?? 0;
      movingSec += (Date.parse(l.scheduledEndTime) - Date.parse(l.scheduledStartTime)) / 1000;
      return {
        mode: l.mode,
        transitLeg,
        distance: l.distance ?? 0,
        headsign: l.headsign ?? null,
        start: { scheduledTime: ist(l.scheduledStartTime) },
        end: { scheduledTime: ist(l.scheduledEndTime) },
        from: place(l.from),
        to: place(l.to),
        route: transitLeg
          ? {
              gtfsId: this.scoped(l.routeId) ?? this.scoped(l.from.stopId) ?? '',
              shortName: l.routeShortName ?? null,
              longName: l.routeLongName ?? null,
              color: l.routeColor ?? null,
              textColor: l.routeTextColor ?? null,
              agency: l.agencyName ? { name: l.agencyName } : null,
            }
          : null,
        intermediateStops: l.intermediateStops ?? [],
        legGeometry: l.legGeometry ?? null,
      };
    });
    return {
      start: ist(it.startTime),
      end: ist(it.endTime),
      duration: it.duration,
      numberOfTransfers: it.transfers,
      walkDistance,
      waitingTime: Math.max(0, it.duration - movingSec),
      legs,
    };
  }
}
