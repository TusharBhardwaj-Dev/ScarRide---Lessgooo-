import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_PROFILES, type MapFailureReason, type MapProfile } from '@scarride/geo-core';
import {
  BudgetMeter,
  CircuitBreaker,
  RateLimiter,
  selectProfile,
  type BudgetAlert,
  type ProfileStatus,
} from '@scarride/map-platform';
import type { Budgets, Flags, Region } from '@scarride/config';

export interface MapPlatformDeps {
  regions: Region[];
  defaultRegionId: string;
  flags: Flags;
  budgets: Budgets;
  packsDir: string;
  env: Record<string, string | undefined>;
  now?: () => number;
  log?: (msg: string) => void;
}

interface IssuedSession {
  profile: MapProfile;
  regionId: string;
  ip: string;
  expires: number;
  /** One health report per session: a second one is ignored. */
  reported?: boolean;
}

export interface AuditEntry {
  at: string;
  action: string;
  detail: string;
}

const GOOGLE_METRIC = 'dynamicMapLoads';
/** Every metered Google metric shown on the admin page (config/budgets.yaml). */
export const GOOGLE_METRICS = [
  GOOGLE_METRIC,
  'placesAutocomplete',
  'placeDetails',
  'geocoding',
  'routes',
] as const;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

/** Decides which map profile serves each map session (ADR-002 §4–6). */
export class MapPlatformService {
  readonly breakers = new Map<MapProfile, CircuitBreaker>(
    MAP_PROFILES.map((p) => [p, new CircuitBreaker()]),
  );
  budget: BudgetMeter;
  private readonly sessionLimiter: RateLimiter;
  private readonly healthLimiter: RateLimiter;
  private readonly sessions = new Map<string, IssuedSession>();
  private readonly overrides = new Map<MapProfile, boolean>();
  readonly audit: AuditEntry[] = [];
  private readonly now: () => number;
  private readonly log: (msg: string) => void;

  constructor(private readonly deps: MapPlatformDeps) {
    this.budget = new BudgetMeter(deps.budgets.caps, deps.budgets.thresholds);
    this.sessionLimiter = new RateLimiter(
      deps.budgets.rateLimits.mapSessionsPerMinutePerIp,
      60_000,
    );
    this.healthLimiter = new RateLimiter(
      deps.budgets.rateLimits.mapHealthReportsPerMinutePerIp,
      60_000,
    );
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((m) => console.warn(m));
  }

  private breaker(profile: MapProfile): CircuitBreaker {
    let b = this.breakers.get(profile);
    if (!b) this.breakers.set(profile, (b = new CircuitBreaker()));
    return b;
  }

  region(id?: string): Region | undefined {
    return this.deps.regions.find((r) => r.id === (id ?? this.deps.defaultRegionId));
  }

  publicRegions() {
    return {
      default: this.deps.defaultRegionId,
      regions: this.deps.regions.map(({ id, name, center, zoom, minZoom, bbox }) => ({
        id,
        name,
        center,
        zoom,
        minZoom,
        bbox,
      })),
    };
  }

  configured(profile: MapProfile, region: Region): boolean {
    switch (profile) {
      case 'G':
        return !!this.deps.env.GOOGLE_MAPS_BROWSER_KEY;
      case 'O':
        return existsSync(join(this.deps.packsDir, region.pack.basemap));
      case 'I':
        return false; // evaluation only (ADR-005, pending)
    }
  }

  enabled(profile: MapProfile): boolean {
    return this.overrides.get(profile) ?? this.deps.flags.mapProfiles[profile];
  }

  private status(profile: MapProfile, region: Region, consumeTrial: boolean): ProfileStatus {
    const breaker = this.breaker(profile);
    const now = this.now();
    return {
      profile,
      configured: this.configured(profile, region),
      enabled: this.enabled(profile),
      budgetAvailable: profile !== 'G' || !this.budget.exhausted('google', GOOGLE_METRIC, now),
      breakerAllows: consumeTrial ? breaker.canRequest(now) : breaker.state(now) !== 'open',
    };
  }

  allowSession(ip: string): boolean {
    return this.sessionLimiter.allow(ip, this.now());
  }

  /**
   * preview=true only says which profile would be used (nothing is billed), so a
   * paid map can show a static preview until the visitor asks for it.
   */
  openSession(regionId: string | undefined, exclude: MapProfile[], preview: boolean, ip: string) {
    const region = this.region(regionId);
    if (!region) return null;
    // Only consume a half-open trial for the profile that is actually chosen.
    const selection = selectProfile(
      region.maps.order,
      (p) => this.status(p, region, false),
      exclude,
    );
    if (selection.profile && !preview) {
      const breaker = this.breaker(selection.profile);
      breaker.canRequest(this.now());
      if (selection.profile === 'G')
        this.recordBudget(this.budget.record('google', GOOGLE_METRIC, 1, this.now()));
    }
    const sessionId = preview || !selection.profile ? null : randomUUID();
    if (sessionId && selection.profile) {
      this.sessions.set(sessionId, {
        profile: selection.profile,
        regionId: region.id,
        ip,
        expires: this.now() + SESSION_TTL_MS,
      });
      this.pruneSessions();
    }
    return { sessionId, region, ...selection };
  }

  /** A live (non-preview) map session: its profile and region, or null if unknown/expired. */
  lookupSession(id: string): { profile: MapProfile; region: Region } | null {
    const s = this.sessions.get(id);
    if (!s || s.expires < this.now()) return null;
    const region = this.region(s.regionId);
    return region ? { profile: s.profile, region } : null;
  }

  /**
   * Checks and records one billable Google call (places, routes). False when the
   * monthly cap is reached or Google is switched off: the caller must not call Google.
   */
  spendGoogle(metric: string): boolean {
    const now = this.now();
    if (!this.enabled('G') || this.budget.exhausted('google', metric, now)) return false;
    this.recordBudget(this.budget.record('google', metric, 1, now));
    return true;
  }

  private recordBudget(alerts: BudgetAlert[]) {
    for (const a of alerts) {
      this.log(
        `[budget] ${a.provider}.${a.metric} reached ${a.threshold}% (${a.used}/${a.cap}) for ${a.month}`,
      );
      this.audit.push({
        at: a.at,
        action: 'budget-alert',
        detail: `${a.provider}.${a.metric} ${a.threshold}% (${a.used}/${a.cap})`,
      });
    }
  }

  /** Browser reports whether its map loaded. Only accepted for sessions we issued. */
  reportHealth(
    sessionId: string,
    ok: boolean,
    reason: MapFailureReason | undefined,
    ip: string,
  ): 'accepted' | 'unknown-session' | 'rate-limited' {
    if (!this.healthLimiter.allow(ip, this.now())) return 'rate-limited';
    const s = this.sessions.get(sessionId);
    if (!s || s.expires < this.now() || s.reported) return 'unknown-session';
    const breaker = this.breaker(s.profile);
    if (ok) breaker.recordSuccess(this.now());
    else {
      breaker.recordFailure(this.now());
      this.log(`[maps] profile ${s.profile} failed in a browser: ${reason ?? 'unknown'}`);
    }
    // The session stays valid for place search and routes on this map.
    s.reported = true;
    return 'accepted';
  }

  setEnabled(profile: MapProfile, enabled: boolean, by: string) {
    this.overrides.set(profile, enabled);
    const entry = {
      at: new Date(this.now()).toISOString(),
      action: enabled ? 'profile-on' : 'profile-off',
      detail: `${profile} by ${by}`,
    };
    this.audit.push(entry);
    this.log(`[audit] ${entry.action} ${entry.detail}`);
  }

  snapshot() {
    const now = this.now();
    const region = this.region();
    if (!region) throw new Error('no regions configured');
    return {
      profiles: MAP_PROFILES.map((p) => ({
        profile: p,
        configured: this.configured(p, region),
        enabled: this.enabled(p),
        breaker: this.breaker(p).snapshot(now),
      })),
      budgets: GOOGLE_METRICS.map((m) => this.budget.status('google', m, now)),
      alerts: this.budget.allAlerts(),
      audit: this.audit.slice(-50),
    };
  }

  /** Test environments only: clear runtime state between scenarios, optionally with test caps. */
  reset(caps?: Budgets['caps']) {
    this.overrides.clear();
    this.sessions.clear();
    for (const p of MAP_PROFILES) this.breakers.set(p, new CircuitBreaker());
    this.budget = new BudgetMeter(caps ?? this.deps.budgets.caps, this.deps.budgets.thresholds);
    this.audit.length = 0;
  }

  private pruneSessions() {
    if (this.sessions.size < 10_000) return;
    const now = this.now();
    for (const [id, s] of this.sessions) if (s.expires < now) this.sessions.delete(id);
  }
}
