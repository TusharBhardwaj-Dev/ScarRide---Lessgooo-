import { describe, expect, it } from 'vitest';
import { BudgetMeter, monthKey } from './budget.js';
import { CircuitBreaker } from './circuit-breaker.js';
import { RateLimiter } from './rate-limiter.js';
import { selectProfile, type ProfileStatus } from './selector.js';
import type { MapProfile } from '@scarride/geo-core';

const T0 = Date.parse('2026-12-17T10:00:00Z');

describe('CircuitBreaker', () => {
  const opts = { failureThreshold: 3, windowMs: 60_000, cooldownMs: 120_000 };
  it('opens after the threshold within the window', () => {
    const b = new CircuitBreaker(opts);
    b.recordFailure(T0);
    b.recordFailure(T0 + 1000);
    expect(b.canRequest(T0 + 2000)).toBe(true);
    b.recordFailure(T0 + 2000);
    expect(b.state(T0 + 2000)).toBe('open');
    expect(b.canRequest(T0 + 3000)).toBe(false);
  });
  it('forgets failures outside the window', () => {
    const b = new CircuitBreaker(opts);
    b.recordFailure(T0);
    b.recordFailure(T0 + 1000);
    b.recordFailure(T0 + 70_000);
    expect(b.state(T0 + 70_000)).toBe('closed');
  });
  it('lets one trial through after cooldown, and closes on success', () => {
    const b = new CircuitBreaker(opts);
    [0, 1, 2].forEach((i) => b.recordFailure(T0 + i));
    const later = T0 + 130_000;
    expect(b.state(later)).toBe('half-open');
    expect(b.canRequest(later)).toBe(true);
    expect(b.canRequest(later)).toBe(false);
    b.recordSuccess(later);
    expect(b.state(later)).toBe('closed');
  });
  it('re-opens if the trial fails', () => {
    const b = new CircuitBreaker(opts);
    [0, 1, 2].forEach((i) => b.recordFailure(T0 + i));
    const later = T0 + 130_000;
    b.canRequest(later);
    b.recordFailure(later);
    expect(b.state(later + 1)).toBe('open');
  });
});

describe('BudgetMeter', () => {
  it('alerts once each at 50, 80 and 100 percent', () => {
    const m = new BudgetMeter({ google: { dynamicMapLoads: 10 } });
    const crossed: number[] = [];
    for (let i = 0; i < 12; i++)
      crossed.push(...m.record('google', 'dynamicMapLoads', 1, T0).map((a) => a.threshold));
    expect(crossed).toEqual([50, 80, 100]);
    expect(m.exhausted('google', 'dynamicMapLoads', T0)).toBe(true);
    expect(m.allAlerts()).toHaveLength(3);
  });
  it('treats a missing or zero cap as exhausted (provider not allowed)', () => {
    const m = new BudgetMeter({ google: { dynamicMapLoads: 0 } });
    expect(m.exhausted('google', 'dynamicMapLoads', T0)).toBe(true);
    expect(m.exhausted('other', 'x', T0)).toBe(true);
  });
  it('resets on the first day of the month in India time', () => {
    const m = new BudgetMeter({ google: { dynamicMapLoads: 1 } });
    const lastNightIST = Date.parse('2026-12-31T18:00:00Z'); // 23:30 IST, 31 Dec
    const nextMorningIST = Date.parse('2026-12-31T18:31:00Z'); // 00:01 IST, 1 Jan
    m.record('google', 'dynamicMapLoads', 1, lastNightIST);
    expect(m.exhausted('google', 'dynamicMapLoads', lastNightIST)).toBe(true);
    expect(monthKey(nextMorningIST)).toBe('2027-01');
    expect(m.exhausted('google', 'dynamicMapLoads', nextMorningIST)).toBe(false);
  });
});

describe('selectProfile', () => {
  const ok = (p: MapProfile): ProfileStatus => ({
    profile: p,
    enabled: true,
    configured: true,
    budgetAvailable: true,
    breakerAllows: true,
  });
  it('picks the first healthy profile without a notice', () => {
    expect(selectProfile(['G', 'O'], ok)).toEqual({ profile: 'G', skipped: [], alternate: false });
  });
  it('falls over to O when G is switched off, with a notice', () => {
    const s = selectProfile(['G', 'O'], (p) => ({ ...ok(p), enabled: p !== 'G' }));
    expect(s).toEqual({
      profile: 'O',
      skipped: [{ profile: 'G', reason: 'switched-off' }],
      alternate: true,
    });
  });
  it('falls over on budget and outage', () => {
    expect(
      selectProfile(['G', 'O'], (p) => ({ ...ok(p), budgetAvailable: p !== 'G' })).skipped[0]
        ?.reason,
    ).toBe('budget');
    expect(
      selectProfile(['G', 'O'], (p) => ({ ...ok(p), breakerAllows: p !== 'G' })).skipped[0]?.reason,
    ).toBe('outage');
  });
  it('an unconfigured preferred profile is skipped silently', () => {
    const s = selectProfile(['G', 'O'], (p) => ({ ...ok(p), configured: p !== 'G' }));
    expect(s.profile).toBe('O');
    expect(s.alternate).toBe(false);
  });
  it('honours profiles the browser reported failing', () => {
    expect(selectProfile(['G', 'O'], ok, ['G'])).toMatchObject({ profile: 'O', alternate: true });
  });
  it('returns null when nothing is usable, so the list view takes over', () => {
    expect(selectProfile(['G', 'O'], (p) => ({ ...ok(p), enabled: false })).profile).toBeNull();
  });
});

describe('RateLimiter', () => {
  it('limits per key per window', () => {
    const r = new RateLimiter(2, 1000);
    expect([
      r.allow('a', 0),
      r.allow('a', 1),
      r.allow('a', 2),
      r.allow('b', 2),
      r.allow('a', 1001),
    ]).toEqual([true, true, false, true, true]);
  });
});
