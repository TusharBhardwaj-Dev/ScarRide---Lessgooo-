/** Above this many keys, finished windows are thrown away, so visitors can't fill the memory. */
const PRUNE_AT = 10_000;

/** Fixed-window per-key limiter (per IP or user). In memory until Redis arrives. */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  get size() {
    return this.windows.size;
  }

  allow(key: string, now: number): boolean {
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      if (!w && this.windows.size >= PRUNE_AT) this.prune(now);
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    if (w.count >= this.limit) return false;
    w.count += 1;
    return true;
  }

  private prune(now: number) {
    for (const [k, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(k);
    // All still running: a flood from many addresses. Forget the oldest tenth.
    let drop = this.windows.size >= PRUNE_AT ? PRUNE_AT / 10 : 0;
    for (const k of this.windows.keys()) {
      if (drop-- <= 0) break;
      this.windows.delete(k);
    }
  }
}
