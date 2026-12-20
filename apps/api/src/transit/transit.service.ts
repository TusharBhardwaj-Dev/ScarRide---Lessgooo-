import {
  inBBox,
  RoutingError,
  type LngLat,
  type MapProfile,
  type TransitItinerary,
  type TransitMode,
  type TransitProvider,
  type TransitSource,
  type ReplayPosition,
  type ServiceState,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import {
  resolveCapability,
  type AppMode,
  type Budgets,
  type Flags,
  type PackStations,
  type Region,
  type TicketRules,
  type TimetableFile,
  type TransitManifest,
} from '@scarride/config';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import type { Walker } from '../routing/walker.js';
import { demoLift } from './demo-transit.js';
import { useEntrances } from './entrances.js';
import type { StationBook } from './stations.js';

/**
 * Public transport answers for a map session's region (ADR-007).
 * - live: the region's engine (OpenTripPlanner or MOTIS) on official feeds
 * - demo: the labelled demo network (APP_MODE=demo only; flags downgrade it otherwise)
 * - off or no timetables: an honest "not available"
 */

export type TransitCoverage =
  /** Timetables are loaded and the engine answered. */
  | 'timetables'
  /** No official timetables for this region yet. */
  | 'no-timetables'
  /** Google map session: our routes need open-map place data (ADR-007 §4). */
  | 'open-map-only';

export interface TransitResult {
  regionId: string;
  mode: 'live' | 'demo' | 'off';
  coverage: TransitCoverage;
  itineraries: TransitItinerary[];
  sources: TransitSource[];
  /** Oldest feed date among the sources, so the page can show "timetable dated …". */
  timetableDate?: string;
  /** Operators left out because their published timetable has ended, so riders are told. */
  missing?: { operator: string; endedOn: string }[];
  /** The operators' ticket rules, for the trip guide. */
  tickets?: TicketRules[];
  /** Only when lifts were asked for: whether this city has any lift information. */
  lifts?: 'entrances' | 'no-data';
}

export interface TransitDeps {
  maps: MapPlatformService;
  flags: Flags;
  appMode: AppMode;
  budgets: Budgets;
  /** Live engines per region, built from packs that have a transit.yaml. */
  live: Map<string, TransitProvider>;
  manifests: Map<string, TransitManifest>;
  /** Station guides per region, from packs that have a stations.yaml. */
  stations?: Map<string, PackStations>;
  /** The same guides, ready for looking things up. */
  books?: Map<string, StationBook>;
  walker?: Walker;
  tickets?: Map<string, TicketRules[]>;
  /** Timetables phones may save, from packs that have a timetable.json. */
  timetables?: Map<string, TimetableFile>;
  demo: (region: Region) => TransitProvider;
  /** How the Demo lines run at a point of a scenario; nothing in Live mode. */
  service?: (p: ReplayPosition | undefined) => ServiceState | undefined;
  now?: () => number;
}

const BBOX_MARGIN = 0.02;

export function sourcesFrom(m: TransitManifest): TransitSource[] {
  return m.feeds
    .filter((f) => f.status === 'in use')
    .map((f) => ({
      id: f.id,
      publisher: f.publisher,
      attribution: f.attribution,
      licence: f.licence,
      url: f.url,
      feedDate: f.feedDate ?? f.fetchedOn,
    }));
}

export function missingFrom(m: TransitManifest | undefined) {
  return (m?.feeds ?? []).flatMap((f) =>
    f.status === 'expired' && f.serviceTo
      ? [{ operator: f.publisher.split(', via ')[0] ?? f.publisher, endedOn: f.serviceTo }]
      : [],
  );
}

/** The feeds with stops in a city: all of them when the pack is for that city alone. */
export function feedsFor(m: TransitManifest | undefined, regionId: string) {
  return (m?.feeds ?? []).filter((f) => !f.cities || (f.cities[regionId] ?? 0) > 0);
}

/** Most options shown for one trip. */
const LIMIT = 5;
/** Asked of a live engine, because options that can no longer be reached in time are dropped. */
const ASK = LIMIT + 3;
/** A minute either way is not worth losing an option for. */
const SLACK_MS = 60_000;

interface PlanRequest {
  from: LngLat;
  to: LngLat;
  time: { type: 'now' } | { type: 'depart' | 'arrive'; at: string };
  modes: TransitMode[];
  lift?: boolean;
  replay?: ReplayPosition | undefined;
}

export class TransitService {
  private readonly limiter: RateLimiter;
  private readonly now: () => number;
  private readonly demoCache = new Map<string, TransitProvider>();

  constructor(private readonly deps: TransitDeps) {
    this.limiter = new RateLimiter(deps.budgets.rateLimits.routesPerMinutePerIp, 60_000);
    this.now = deps.now ?? Date.now;
  }

  allow(ip: string) {
    return this.limiter.allow(ip, this.now());
  }

  stationGuides(regionId: string): PackStations | undefined {
    return this.deps.stations?.get(regionId);
  }

  /** Only where the real timetable is what riders see: never beside the demo network. */
  timetable(regionId: string): TimetableFile | undefined {
    return this.status(regionId).mode === 'live' ? this.deps.timetables?.get(regionId) : undefined;
  }

  /** What a region offers, for the planner and the Coverage page. */
  status(regionId: string) {
    const mode = resolveCapability(
      this.deps.flags,
      'transitRouting',
      this.deps.appMode,
      regionId,
    ).mode;
    const manifest = this.deps.manifests.get(regionId);
    const hasLive = mode === 'live' && this.deps.live.has(regionId);
    // A demo deployment shows the labelled demo network where real timetables are missing.
    const effective = !hasLive && this.deps.appMode === 'demo' && mode !== 'off' ? 'demo' : mode;
    return {
      mode: effective,
      coverage: (hasLive || effective === 'demo'
        ? 'timetables'
        : 'no-timetables') as TransitCoverage,
      manifest,
    };
  }

  async plan(sessionId: string, req: PlanRequest): Promise<TransitResult> {
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    return this.planIn(s.region, s.profile, req);
  }

  /** The same without a map session, for pages our own server makes. */
  async planIn(region: Region, profile: MapProfile, req: PlanRequest): Promise<TransitResult> {
    const s = { region, profile };
    const [w, so, e, n] = s.region.bbox;
    const box = [w - BBOX_MARGIN, so - BBOX_MARGIN, e + BBOX_MARGIN, n + BBOX_MARGIN] as const;
    if (!inBBox(req.from, box) || !inBBox(req.to, box))
      throw new RoutingError(
        'outside-region',
        `From and To must be in or near ${s.region.name.en}`,
      );

    const { mode, coverage, manifest } = this.status(s.region.id);
    const empty = (c: TransitCoverage): TransitResult => ({
      regionId: s.region.id,
      mode,
      coverage: c,
      itineraries: [],
      sources: [],
    });
    if (coverage === 'no-timetables' || mode === 'off') return empty('no-timetables');
    // Live answers start from open-map places; a Google session's places are Google content.
    if (s.profile === 'G' && mode === 'live') return empty('open-map-only');

    const provider =
      mode === 'demo'
        ? this.demoFor(s.region)
        : (this.deps.live.get(s.region.id) as TransitProvider);
    const time =
      req.time.type === 'now'
        ? { type: 'depart' as const, at: new Date(this.now()).toISOString() }
        : req.time;
    const service = mode === 'demo' ? this.deps.service?.(req.replay) : undefined;
    const plan = await provider.plan({
      from: req.from,
      to: req.to,
      time,
      modes: req.modes,
      limit: mode === 'live' ? ASK : LIMIT,
      ...(service ? { service } : {}),
    });
    const book = this.deps.books?.get(s.region.id);
    const timed =
      mode === 'live' && book && this.deps.walker
        ? await useEntrances(plan.itineraries, book, this.deps.walker, { lift: !!req.lift })
        : mode === 'demo' && req.lift
          ? plan.itineraries.map(demoLift)
          : plan.itineraries;
    const asked = Date.parse(time.at);
    const itineraries = timed
      .filter((it) =>
        time.type === 'depart'
          ? Date.parse(it.departAt) >= asked - SLACK_MS
          : Date.parse(it.arriveAt) <= asked + SLACK_MS,
      )
      .slice(0, LIMIT);
    const used = new Set(plan.sources.map((x) => x.id));
    const tickets =
      mode === 'live'
        ? (this.deps.tickets?.get(s.region.id) ?? []).filter((r) => used.has(r.feed))
        : [];
    const missing = mode === 'live' ? missingFrom(manifest) : [];
    const dates = plan.sources.map((x) => x.feedDate).sort();
    return {
      regionId: s.region.id,
      mode,
      coverage: 'timetables',
      itineraries,
      sources: plan.sources,
      ...(mode === 'live' && dates[0] ? { timetableDate: dates[0] } : {}),
      ...(missing.length ? { missing } : {}),
      ...(tickets.length ? { tickets } : {}),
      ...(req.lift
        ? { lifts: mode === 'demo' || (book && this.deps.walker) ? 'entrances' : 'no-data' }
        : {}),
    };
  }

  private demoFor(region: Region): TransitProvider {
    let p = this.demoCache.get(region.id);
    if (!p) {
      p = this.deps.demo(region);
      this.demoCache.set(region.id, p);
    }
    return p;
  }
}
