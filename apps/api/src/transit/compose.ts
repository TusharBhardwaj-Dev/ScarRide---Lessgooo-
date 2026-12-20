import {
  allowanceMethod,
  type Sourced,
  timeTrip,
  totalFare,
  type TransitItinerary,
  type TransitLeg,
  type TransitMode,
  type TransitPlan,
  type TransitSource,
  type TransitStopRef,
} from '@scarride/geo-core';
import type { FareTable } from '@scarride/config';
import { FareBook } from './fares.js';
import type { StationBook } from './stations.js';

/**
 * Turns an engine's answer into ScarRide itineraries. Shared by every engine adapter, so
 * labels, fares and the door-to-door parts are the same whichever engine a region uses.
 */

export interface EnginePlace {
  name: string;
  lat: number;
  lon: number;
  stop?: { gtfsId: string } | null;
}
export interface EngineLeg {
  mode: string;
  transitLeg: boolean;
  distance: number;
  headsign?: string | null;
  start: { scheduledTime: string };
  end: { scheduledTime: string };
  from: EnginePlace;
  to: EnginePlace;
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
    /** The same id on several legs means one ticket covers all of them. */
    id: string;
    product: { name: string; price?: { amount: number; currency: { code: string } } | null };
  }[];
}
export interface EngineItinerary {
  start: string;
  end: string;
  duration: number;
  numberOfTransfers: number;
  walkDistance: number;
  waitingTime: number;
  legs: EngineLeg[];
}

/** What an adapter needs to know about the region's feeds, from the pack's transit.yaml. */
export interface FeedOptions {
  /** Feeds in use. */
  sources: TransitSource[];
  /** Per feed id: the fares in the feed are official and complete for that operator. */
  faresInFeed: Record<string, boolean>;
  /** Per feed id: why its fares are not shown, when the file has fares but they are wrong. */
  fareGaps?: Record<string, string>;
  /** Operators' own fare tables. A feed with one never uses the engine's fares. */
  fareTables?: FareTable[];
  /** The pack's station guides: platform numbers, and help after a missed stop. */
  stations?: StationBook;
}

interface ComposerOptions extends FeedOptions {
  /** Prefix of itinerary ids. */
  engine: string;
  /** Precision of the engine's encoded line shapes. */
  precision: 5 | 6;
  /** The engine's mode name in our words; null when we do not cover it. */
  mode: (engineMode: string) => TransitMode | null;
}

const hex = (c?: string | null) =>
  c && /^[0-9a-f]{6}$/i.test(c) ? `#${c.toUpperCase()}` : undefined;

export class ItineraryComposer {
  private readonly fareBook: FareBook;

  constructor(private readonly opts: ComposerOptions) {
    this.fareBook = new FareBook(opts.fareTables ?? []);
  }

  private place(p: EnginePlace): TransitStopRef {
    return {
      name: p.name,
      location: [p.lon, p.lat],
      ...(p.stop?.gtfsId
        ? { id: p.stop.gtfsId, ...this.opts.stations?.platform(p.stop.gtfsId) }
        : {}),
    };
  }

  plan(answers: EngineItinerary[], asOf: string): TransitPlan {
    const itineraries = answers
      .map((a, i) => this.itinerary(a, i, asOf))
      // Walking-only answers are already covered by the walk route (Phase 3).
      .filter((it): it is TransitItinerary => it !== null);
    const used = new Set(
      itineraries.flatMap((it) =>
        it.legs.flatMap((l) => (l.kind === 'ride' && l.from.id ? [l.from.id.split(':')[0]] : [])),
      ),
    );
    return { itineraries, sources: this.opts.sources.filter((s) => used.has(s.id)) };
  }

  /** Null when the answer has no ride, or a ride in a mode we do not cover. */
  private itinerary(it: EngineItinerary, index: number, asOf: string): TransitItinerary | null {
    const legs: TransitLeg[] = [];
    const ticketsSeen = new Set<string>();
    const rideFares: Sourced<number>[] = [];
    const tickets = this.fareBook.tickets(
      it.legs.filter((l) => l.transitLeg),
      asOf,
    );
    for (const l of it.legs) {
      const geometry = { polyline: l.legGeometry?.points ?? '', precision: this.opts.precision };
      if (!l.transitLeg) {
        legs.push({
          kind: 'walk',
          from: this.place(l.from),
          to: this.place(l.to),
          departAt: l.start.scheduledTime,
          arriveAt: l.end.scheduledTime,
          distanceM: Math.round(l.distance),
          geometry,
        });
        continue;
      }
      const mode = this.opts.mode(l.mode);
      if (!mode || !l.route) return null;
      const feedId = l.route.gtfsId.split(':')[0] ?? '';
      const source = this.opts.sources.find((s) => s.id === feedId);
      const sched = (v: string): Sourced<string> => ({
        value: v,
        provenance: 'scheduled',
        source: source?.publisher ?? feedId,
        asOf: source?.feedDate ?? asOf,
      });
      // A fare the engine attaches to several rides (one ticket across lines) counts once.
      const use = (l.fareProducts ?? []).find((f) => f.product.price?.currency.code === 'INR');
      const ticket = tickets.get(l);
      const included = ticket ? ticket === 'included' : !!use?.id && ticketsSeen.has(use.id);
      if (use?.id) ticketsSeen.add(use.id);
      const fare = included
        ? undefined
        : ticket && ticket !== 'included'
          ? ticket
          : this.fare(l, feedId, source, asOf);
      if (fare) rideFares.push(fare);
      const name = l.route.longName || l.route.shortName || 'Line';
      const from = this.place(l.from);
      const to = this.place(l.to);
      const help = this.opts.stations?.help(name, from, to);
      const way = this.opts.stations?.way(name, from, to);
      legs.push({
        kind: 'ride',
        mode,
        line: {
          name,
          ...(l.route.shortName ? { shortName: l.route.shortName } : {}),
          ...(hex(l.route.color) ? { color: hex(l.route.color) } : {}),
          ...(hex(l.route.textColor) ? { textColor: hex(l.route.textColor) } : {}),
          operator: l.route.agency?.name ?? source?.publisher ?? feedId,
          ...(l.headsign ? { headsign: l.headsign } : {}),
        },
        from,
        to,
        departAt: sched(l.start.scheduledTime),
        arriveAt: sched(l.end.scheduledTime),
        intermediateStops: (l.intermediateStops ?? []).map((s) => s.name),
        distanceM: Math.round(l.distance),
        geometry,
        ...(fare ? { fare } : { fareIncluded: true as const }),
        ...(help ? { help } : {}),
        ...(way ? { way } : {}),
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
      id: `${this.opts.engine}-${index}-${Date.parse(it.start)}`,
      ...timeTrip(legs, (part, v) =>
        part === 'inStationSec'
          ? allowance(v, 'inStation')
          : part === 'ticketingSec'
            ? allowance(v, 'ticketing')
            : part === 'walkSec'
              ? {
                  ...timetable(v),
                  provenance: 'estimated',
                  source: 'Walking paths on OpenStreetMap',
                }
              : timetable(v),
      ),
      transfers: it.numberOfTransfers,
      fare: totalFare(rideFares, asOf),
    };
  }

  private fare(
    l: EngineLeg,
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
      source: this.opts.fareGaps?.[feedId] ?? 'Fare not in the operator feed',
      asOf,
    };
  }
}
