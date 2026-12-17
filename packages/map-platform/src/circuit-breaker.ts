export type BreakerState = 'closed' | 'open' | 'half-open';

export interface BreakerOptions {
  /** Failures within the window that open the breaker. */
  failureThreshold: number;
  windowMs: number;
  /** How long the breaker stays open before letting one trial request through. */
  cooldownMs: number;
}

export const DEFAULT_BREAKER: BreakerOptions = {
  failureThreshold: 3,
  windowMs: 60_000,
  cooldownMs: 120_000,
};

/**
 * Per-provider circuit breaker (ADR-002 §5). Pure: the caller passes the time,
 * which keeps it deterministic in tests.
 */
export class CircuitBreaker {
  private failures: number[] = [];
  private openedAt: number | null = null;
  private trialInFlight = false;

  constructor(private readonly opts: BreakerOptions = DEFAULT_BREAKER) {}

  state(now: number): BreakerState {
    if (this.openedAt === null) return 'closed';
    return now - this.openedAt >= this.opts.cooldownMs ? 'half-open' : 'open';
  }

  /** Whether a new map session may use this provider. */
  canRequest(now: number): boolean {
    const s = this.state(now);
    if (s === 'closed') return true;
    if (s === 'half-open' && !this.trialInFlight) {
      this.trialInFlight = true;
      return true;
    }
    return false;
  }

  recordSuccess(_now: number): void {
    this.failures = [];
    this.openedAt = null;
    this.trialInFlight = false;
  }

  recordFailure(now: number): void {
    if (this.state(now) === 'half-open') {
      this.openedAt = now;
      this.trialInFlight = false;
      return;
    }
    this.failures = this.failures.filter((t) => now - t < this.opts.windowMs);
    this.failures.push(now);
    if (this.failures.length >= this.opts.failureThreshold) {
      this.openedAt = now;
      this.failures = [];
    }
  }

  snapshot(now: number) {
    return {
      state: this.state(now),
      recentFailures: this.failures.filter((t) => now - t < this.opts.windowMs).length,
    };
  }
}
