import { randomUUID } from 'node:crypto';
import {
  resolveCapability,
  type AppMode,
  type Flags,
  type Notice,
  type Region,
  type ScenarioConfig,
} from '@scarride/config';
import {
  alertsAt,
  changesOf,
  haversine,
  inForce,
  serviceAt,
  sortAlerts,
  toAvoid,
  type LngLat,
  type ReplayPosition,
  type Scenario,
  type ServiceState,
  type TravelAlert,
} from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';

/** What riders may report. No free text: it could hold personal data or abuse. */
export const HAZARDS = ['waterlogging', 'closure', 'crowd'] as const;
export type Hazard = (typeof HAZARDS)[number];

export interface HazardReport {
  id: string;
  regionId: string;
  kind: Hazard;
  at: LngLat;
  reportedAt: string;
  state: 'waiting' | 'shown' | 'refused';
  /** Riders who reported the same thing nearby. */
  count: number;
}

export interface AlertsResult {
  mode: 'live' | 'demo' | 'off';
  alerts: TravelAlert[];
  /** What was looked at, so that "no alerts" isn't read as "all is well". */
  checked: { notices: boolean; feed: string | null; reports: boolean };
}

/** An official warning feed, such as CAP (cap.ts). */
export interface AlertFeed {
  readonly name: string;
  alerts(region: Region): Promise<TravelAlert[]>;
}

export interface AlertDeps {
  regions: readonly Region[];
  flags: Flags;
  appMode: AppMode;
  notices: Notice[];
  scenarios: ScenarioConfig[];
  feed?: AlertFeed;
  now?: () => number;
}

const HOLD_MS = 6 * 3_600_000;
const SAME_M = 250;
const MAX_WAITING = 500;
const HAZARD_TEXT: Record<Hazard, { title: TravelAlert['title']; text: TravelAlert['text'] }> = {
  waterlogging: {
    title: { en: 'Water on the road', hi: 'सड़क पर पानी' },
    text: {
      en: 'Riders reported water here. Do not drive or walk through it.',
      hi: 'यात्रियों ने यहाँ पानी की सूचना दी है। उसमें से न गाड़ी चलाएँ, न पैदल जाएँ।',
    },
  },
  closure: {
    title: { en: 'Road or entrance closed', hi: 'सड़क या प्रवेश बंद' },
    text: {
      en: 'Riders reported that the way is closed here.',
      hi: 'यात्रियों ने बताया कि यहाँ रास्ता बंद है।',
    },
  },
  crowd: {
    title: { en: 'Very crowded', hi: 'बहुत भीड़' },
    text: {
      en: 'Riders reported a large crowd here.',
      hi: 'यात्रियों ने यहाँ बहुत भीड़ की सूचना दी है।',
    },
  },
};

/** Exact optional types don't let `until?: number` from the file pass as it is. */
const toScenario = (s: ScenarioConfig) => s as unknown as Scenario;

export class AlertService {
  private readonly now: () => number;
  /** In memory only, without anything about the rider, and gone after six hours. */
  private reports: HazardReport[] = [];
  private readonly limiter = new RateLimiter(5, 10 * 60_000);
  private feedCache = new Map<string, { at: number; alerts: TravelAlert[] | null }>();

  constructor(private readonly deps: AlertDeps) {
    this.now = deps.now ?? Date.now;
  }

  private get demo() {
    return this.deps.appMode === 'demo';
  }

  scenarios() {
    return this.demo
      ? this.deps.scenarios.map((s) => ({
          id: s.id,
          title: s.title,
          about: s.about,
          startAt: s.startAt,
          changes: changesOf(toScenario(s)),
        }))
      : null;
  }

  private scenario(p: ReplayPosition | undefined): Scenario | undefined {
    const s = this.demo && p ? this.deps.scenarios.find((x) => x.id === p.scenario) : undefined;
    return s && toScenario(s);
  }

  /** How the Demo lines run. Never anything in Live mode. */
  service(p: ReplayPosition | undefined): ServiceState | undefined {
    const s = this.scenario(p);
    return s && p ? serviceAt(s, p.minute) : undefined;
  }

  async list(
    regionId: string,
    at: number,
    replay?: ReplayPosition,
    trip?: { from: LngLat; to: LngLat },
  ): Promise<AlertsResult | null> {
    const region = this.deps.regions.find((r) => r.id === regionId);
    if (!region) return null;
    const none = { notices: false, feed: null, reports: false };
    if (this.demo) {
      const s = this.scenario(replay);
      const alerts =
        s && replay
          ? alertsAt(s, replay.minute, at - replay.minute * 60_000, trip)
          : this.shown(regionId, 'demo');
      return { mode: 'demo', alerts: sortAlerts(alerts), checked: none };
    }
    const { mode } = resolveCapability(this.deps.flags, 'alerts', this.deps.appMode, regionId);
    if (mode !== 'live') return { mode: 'off', alerts: [], checked: none };
    const notices = this.deps.notices
      .filter((n) => n.regions.includes(regionId))
      .map(({ regions: _, ...n }) => ({ ...n, provenance: 'official' }) as TravelAlert)
      .filter((a) => inForce(a, at, at + 86_400_000));
    const feed = await this.fromFeed(region);
    return {
      mode: 'live',
      alerts: sortAlerts([...notices, ...(feed ?? []), ...this.shown(regionId, 'estimated')]),
      checked: {
        notices: true,
        feed: feed && this.deps.feed ? this.deps.feed.name : null,
        reports: true,
      },
    };
  }

  /** Points where roads are flooded or closed, for our own road engine. */
  async avoid(
    regionId: string,
    at: number,
    replay: ReplayPosition | undefined,
    trip: { from: LngLat; to: LngLat },
  ): Promise<LngLat[]> {
    const found = await this.list(regionId, at, replay, trip);
    return found ? toAvoid(found.alerts, at) : [];
  }

  private async fromFeed(region: Region): Promise<TravelAlert[] | null> {
    const { feed } = this.deps;
    if (!feed) return null;
    const kept = this.feedCache.get(region.id);
    if (kept && this.now() - kept.at < 10 * 60_000) return kept.alerts;
    const alerts = await feed.alerts(region).catch(() => null);
    this.feedCache.set(region.id, { at: this.now(), alerts });
    return alerts;
  }

  // --- Riders' reports -------------------------------------------------------

  private fresh() {
    const since = this.now() - HOLD_MS;
    this.reports = this.reports.filter((r) => Date.parse(r.reportedAt) >= since);
    return this.reports;
  }

  private shown(regionId: string, provenance: 'demo' | 'estimated'): TravelAlert[] {
    return this.fresh()
      .filter((r) => r.regionId === regionId && r.state === 'shown')
      .map((r) => ({
        id: `report-${r.id}`,
        kind: r.kind,
        severity: r.kind === 'waterlogging' ? 'severe' : 'warn',
        ...HAZARD_TEXT[r.kind],
        from: r.reportedAt,
        until: new Date(Date.parse(r.reportedAt) + HOLD_MS).toISOString(),
        near: { at: r.at, radiusM: 300 },
        ...(r.kind === 'crowd' ? {} : { avoid: true as const }),
        source: { name: 'Rider reports, checked by a moderator' },
        provenance,
      }));
  }

  report(
    ip: string,
    r: { regionId: string; kind: Hazard; at: LngLat },
  ): 'ok' | 'too-many' | 'outside' {
    const region = this.deps.regions.find((x) => x.id === r.regionId);
    const [w, s, e, n] = region?.bbox ?? [0, 0, 0, 0];
    if (r.at[0] < w || r.at[0] > e || r.at[1] < s || r.at[1] > n) return 'outside';
    if (!this.limiter.allow(ip, this.now())) return 'too-many';
    const all = this.fresh();
    const same = all.find((x) => x.kind === r.kind && haversine(x.at, r.at) < SAME_M);
    if (same) {
      same.count++;
      return 'ok';
    }
    if (all.length >= MAX_WAITING) return 'too-many';
    all.push({
      id: randomUUID(),
      regionId: r.regionId,
      kind: r.kind,
      // About 100 m: enough for a road, too rough to point at a home.
      at: [Math.round(r.at[0] * 1000) / 1000, Math.round(r.at[1] * 1000) / 1000],
      reportedAt: new Date(this.now()).toISOString(),
      state: 'waiting',
      count: 1,
    });
    return 'ok';
  }

  queue(): HazardReport[] {
    return [...this.fresh()].sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  }

  decide(id: string, show: boolean): boolean {
    const r = this.fresh().find((x) => x.id === id);
    if (r) r.state = show ? 'shown' : 'refused';
    return !!r;
  }
}
