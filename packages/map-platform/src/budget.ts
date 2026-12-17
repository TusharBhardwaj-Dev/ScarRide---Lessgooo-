/**
 * Monthly usage caps for paid providers (ADR-002 §6).
 * Caps are counts of billable events (e.g. map loads), not rupees: prices change
 * and are not verified yet, so we never convert with invented prices.
 * A cap of 0 means the provider may not be used at all.
 */
export interface BudgetAlert {
  provider: string;
  metric: string;
  threshold: number; // percent
  used: number;
  cap: number;
  month: string; // YYYY-MM in India time
  at: string; // ISO time
}

export interface UsageStore {
  get(key: string): number;
  add(key: string, n: number): number;
}

export class MemoryUsageStore implements UsageStore {
  private readonly counts = new Map<string, number>();
  get(key: string): number {
    return this.counts.get(key) ?? 0;
  }
  add(key: string, n: number): number {
    const v = this.get(key) + n;
    this.counts.set(key, v);
    return v;
  }
}

export type Caps = Record<string, Record<string, number>>;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Billing month in India Standard Time. */
export function monthKey(now: number): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 7);
}

export class BudgetMeter {
  private readonly alerts: BudgetAlert[] = [];

  constructor(
    private readonly caps: Caps,
    private readonly thresholds: readonly number[] = [50, 80, 100],
    private readonly store: UsageStore = new MemoryUsageStore(),
  ) {}

  private key(provider: string, metric: string, now: number) {
    return `${provider}:${metric}:${monthKey(now)}`;
  }

  cap(provider: string, metric: string): number {
    return this.caps[provider]?.[metric] ?? 0;
  }

  used(provider: string, metric: string, now: number): number {
    return this.store.get(this.key(provider, metric, now));
  }

  /** True when one more event would go over the cap (or no cap is set). */
  exhausted(provider: string, metric: string, now: number): boolean {
    return this.used(provider, metric, now) >= this.cap(provider, metric);
  }

  /** Records usage and returns any thresholds crossed by this call. */
  record(provider: string, metric: string, n: number, now: number): BudgetAlert[] {
    const cap = this.cap(provider, metric);
    const before = this.used(provider, metric, now);
    const after = this.store.add(this.key(provider, metric, now), n);
    if (cap <= 0) return [];
    const crossed = this.thresholds
      .filter((t) => (before / cap) * 100 < t && (after / cap) * 100 >= t)
      .map((threshold) => ({
        provider,
        metric,
        threshold,
        used: after,
        cap,
        month: monthKey(now),
        at: new Date(now).toISOString(),
      }));
    this.alerts.push(...crossed);
    return crossed;
  }

  allAlerts(): readonly BudgetAlert[] {
    return this.alerts;
  }

  status(provider: string, metric: string, now: number) {
    const cap = this.cap(provider, metric);
    const used = this.used(provider, metric, now);
    return {
      provider,
      metric,
      used,
      cap,
      percent: cap > 0 ? Math.round((used / cap) * 100) : null,
      exhausted: used >= cap,
    };
  }
}
