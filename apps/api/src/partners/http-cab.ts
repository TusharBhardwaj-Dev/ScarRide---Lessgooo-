import type { CabProvider, CabQuote, CabTrip, Sourced } from '@scarride/geo-core';
import {
  CabQuotesSchema,
  InfoSchema,
  call,
  type Fetch,
  type Target,
} from '@scarride/provider-contract';

/**
 * Any cab company or network that speaks the ScarRide Partner API. Adding one is configuration
 * (config/partners.yaml), not code. A sandbox can never feed Live mode: its prices would be
 * made up, and this adapter would label them as real.
 */
export class HttpCabPartner implements CabProvider {
  private known: { at: number; name: string } | null = null;

  constructor(
    readonly id: string,
    private readonly target: Target,
    private readonly mode: 'live' | 'demo',
    private readonly opts: {
      fetch?: Fetch;
      now?: () => number;
      timeoutMs?: number;
      /** For the usage report: whether a search was answered, and how fast. */
      onCall?: (ok: boolean, ms: number) => void;
    } = {},
  ) {}

  private ask(method: 'GET' | 'POST', path: string, body?: unknown) {
    return call(this.target, method, path, {
      timeoutMs: this.opts.timeoutMs ?? 2500,
      ...(body === undefined ? {} : { body }),
      ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
    });
  }

  private async company(now: number): Promise<string> {
    if (this.known && now - this.known.at < 10 * 60_000) return this.known.name;
    const info = InfoSchema.parse((await this.ask('GET', '/info')).body);
    if (info.class !== 'cab') throw new Error(`${this.id} is not a cab service`);
    if ((info.environment === 'production') !== (this.mode === 'live'))
      throw new Error(`${this.id} is a ${info.environment} service, refused in ${this.mode} mode`);
    this.known = { at: now, name: info.name };
    return info.name;
  }

  async quotes(trip: CabTrip): Promise<CabQuote[]> {
    const started = performance.now();
    try {
      const found = await this.search(trip);
      this.opts.onCall?.(true, performance.now() - started);
      return found;
    } catch (err) {
      this.opts.onCall?.(false, performance.now() - started);
      throw err;
    }
  }

  private async search(trip: CabTrip): Promise<CabQuote[]> {
    const now = (this.opts.now ?? Date.now)();
    const source = await this.company(now);
    const r = await this.ask('POST', '/quotes', trip);
    // "We don't serve this trip" is an answer, not a fault.
    if (r.status === 404 || r.status === 422) return [];
    if (r.status !== 200) throw new Error(`${this.id}: HTTP ${r.status}`);
    const asOf = new Date(now).toISOString();
    const from = <T>(value: T | null): Sourced<T> => ({
      value,
      provenance: value === null ? 'unavailable' : this.mode,
      source,
      asOf,
    });
    return CabQuotesSchema.parse(r.body)
      .quotes.filter((q) => Date.parse(q.expiresAt) > now && q.fare.high >= q.fare.low)
      .map((q) => ({
        id: `${this.id}:${q.service}`,
        provider: { id: `${this.id}:${q.service}`, name: q.name },
        kind: q.kind,
        fare: from({ low: q.fare.low, high: q.fare.high }),
        pickupMin: from(q.pickupMin),
        availability: from(q.availability),
        ...(q.surge && q.surge > 1 ? { surge: from(q.surge) } : {}),
      }));
  }
}
