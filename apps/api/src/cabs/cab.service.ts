import {
  resolveCapability,
  type AppMode,
  type Budgets,
  type CityLimits,
  type FareCard,
  type Flags,
} from '@scarride/config';
import {
  cityAt,
  inBBox,
  RoutingError,
  type CabProvider,
  type CabQuote,
  type CabTrip,
  type FareRule,
  type LngLat,
  type Provenance,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import type { MapPlatformService } from '../maps/map-platform.service.js';
import { DEMO_BASE, DemoCabNetwork } from './demo-cabs.js';
import { RateCardProvider } from './rate-card.js';

export interface CabResult {
  regionId: string;
  /** Where the ride starts: its city's fares apply. Null when outside every city we know. */
  cityId: string | null;
  /** Ends in another city, where drivers may refuse to go or ask for more. */
  leavesCity: boolean;
  /** Whether companies quote here: a real partner, the demo network, or nobody. */
  quotes: 'live' | 'demo' | 'off';
  /** Whether an authority's fares are known for this city. */
  notifiedFares: boolean;
  trip: CabTrip;
  /** Lowest price first; a price that isn't known goes last. */
  options: CabQuote[];
  /** Auto fare for reaching a station, where one is known. */
  feeder?: { rule: FareRule; provenance: Provenance };
}

export interface CabDeps {
  maps: MapPlatformService;
  flags: Flags;
  appMode: AppMode;
  budgets: Budgets;
  cards: FareCard[];
  /** City limits of shared areas. */
  limits: Map<string, CityLimits>;
  /** Signed partners, by city. None today. */
  partners?: Map<string, CabProvider[]>;
  now?: () => number;
}

const MARGIN = 0.02;

const ruleOf = ({ minimum, perKm, perKmAc, waitingPerMin, night, taxPct }: FareCard): FareRule => ({
  minimum,
  perKm,
  perKmAc,
  waitingPerMin,
  night,
  taxPct,
});

export class CabService {
  private readonly limiter: RateLimiter;
  private readonly now: () => number;
  constructor(private readonly deps: CabDeps) {
    this.limiter = new RateLimiter(deps.budgets.rateLimits.routesPerMinutePerIp, 60_000);
    this.now = deps.now ?? Date.now;
  }

  allow(ip: string) {
    return this.limiter.allow(ip, this.now());
  }

  /** The city a place is in. An area with one city has no limits file: that city it is. */
  cityOf(sessionId: string, at: LngLat): string | null {
    const { id, area } = this.region(sessionId);
    const limits = this.deps.limits.get(area);
    return limits ? cityAt(at, limits) : id;
  }

  cardsFor(cityId: string | null): FareCard[] {
    return this.deps.cards.filter((c) => cityId !== null && c.regions.includes(cityId));
  }

  demoNetwork(cityId: string | null) {
    return new DemoCabNetwork(this.cardsFor(cityId));
  }

  /** The city of a map session, or a "start again" error. */
  region(sessionId: string) {
    const s = this.deps.maps.lookupSession(sessionId);
    if (!s) throw new RoutingError('session-expired', 'Unknown or expired map session');
    return s.region;
  }

  async quotes(sessionId: string, trip: CabTrip): Promise<CabResult> {
    const region = this.region(sessionId);
    const [w, s, e, n] = region.bbox;
    const box: [number, number, number, number] = [w - MARGIN, s - MARGIN, e + MARGIN, n + MARGIN];
    if (!inBBox(trip.from, box) || !inBBox(trip.to, box))
      throw new RoutingError('outside-region', `Both places must be in or near ${region.name.en}`);
    const { mode } = resolveCapability(this.deps.flags, 'cabQuotes', this.deps.appMode, region.id);
    const cityId = this.cityOf(sessionId, trip.from);
    const leavesCity = this.cityOf(sessionId, trip.to) !== cityId;
    const cards = this.cardsFor(cityId);
    const partners = mode === 'live' ? (this.deps.partners?.get(region.id) ?? []) : [];
    const providers: CabProvider[] = [
      new RateCardProvider(cards),
      ...(mode === 'demo' ? [this.demoNetwork(cityId)] : partners),
    ];
    // One company that fails must not hide the others.
    const answers = await Promise.allSettled(providers.map((p) => p.quotes(trip)));
    const options = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []));
    const auto = cards.find((c) => c.vehicle === 'auto');
    const feeder: CabResult['feeder'] = auto
      ? { rule: ruleOf(auto), provenance: 'estimated' }
      : mode === 'demo'
        ? { rule: DEMO_BASE.auto, provenance: 'demo' }
        : undefined;
    const price = (q: CabQuote) => q.fare.value?.low ?? Infinity;
    return {
      regionId: region.id,
      cityId,
      leavesCity,
      quotes: mode === 'live' && !partners.length ? 'off' : mode,
      notifiedFares: cards.length > 0,
      trip,
      options: options.sort((a, b) => price(a) - price(b)),
      // At the far end another city's fares would apply.
      ...(feeder && !leavesCity ? { feeder } : {}),
    };
  }
}
