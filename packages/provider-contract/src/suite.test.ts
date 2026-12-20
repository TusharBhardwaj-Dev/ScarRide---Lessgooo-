import { describe, expect, it } from 'vitest';
import type { Fetch } from './client.js';
import { runConformance } from './suite.js';

type Fault =
  | 'none'
  | 'open-door'
  | 'dearer'
  | 'buys-twice'
  | 'sea'
  | 'cancel-once'
  | 'phone'
  | 'stale-price'
  | 'html-error'
  | 'production'
  | 'slow';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refuse = (status: number) => json(status, { code: 'no', message: 'No' });

/** A small cab company in memory, with one fault at a time. */
function company(fault: Fault): Fetch {
  const orders = new Map<string, { id: string; status: string }>();
  const once = new Map<string, string>();
  return async (url, init) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const h = new Headers(init.headers);
    if (h.get('X-Api-Key') !== 'k' && fault !== 'open-door') return refuse(401);
    const body = (init.body ? JSON.parse(init.body as string) : {}) as Record<string, unknown>;
    const order = (id: string, status = 'active') => ({
      id,
      status,
      total: { amount: fault === 'dearer' ? 260 : 180, currency: 'INR' },
      cancelFee: status === 'active' ? { amount: 0, currency: 'INR' } : null,
    });
    if (path === '/info')
      return json(200, {
        name: 'Test Cabs',
        class: 'cab',
        version: '1',
        environment: fault === 'production' ? 'production' : 'sandbox',
        support: 'help desk',
        cacheSeconds: 30,
      });
    if (path === '/quotes') {
      if (fault === 'slow') await new Promise((r) => setTimeout(r, 120));
      const from = body.from;
      if (!Array.isArray(from))
        return fault === 'html-error'
          ? new Response('<h1>Oops</h1>', { status: 400 })
          : refuse(400);
      if ((from[1] as number) < 20 && fault !== 'sea') return json(200, { quotes: [] });
      const name = fault === 'phone' ? 'Call 9876543210' : 'Mini';
      const life = fault === 'stale-price' ? 5_000 : 300_000;
      return json(200, {
        quotes: [
          {
            id: 'q1',
            service: 'mini',
            name,
            kind: 'cab',
            fare: { low: 160, high: 190, currency: 'INR' },
            pickupMin: null,
            availability: null,
            expiresAt: new Date(Date.now() + life).toISOString(),
          },
        ],
      });
    }
    if (path === '/bookings') {
      const idem = h.get('Idempotency-Key') ?? '';
      if (body.quoteId !== 'q1') return refuse(404);
      const had = orders.get(once.get(idem) ?? '');
      if (had && fault !== 'buys-twice') return json(200, order(had.id, had.status));
      const id = `b${orders.size + 1}`;
      orders.set(id, { id, status: 'active' });
      once.set(idem, id);
      return json(201, order(id));
    }
    const [, id = '', act] = /^\/bookings\/([^/]+)(\/cancel)?$/.exec(path) ?? [];
    const o = orders.get(id);
    if (!o) return refuse(404);
    if (act) {
      if (o.status === 'cancelled' && fault === 'cancel-once') return refuse(409);
      o.status = 'cancelled';
    }
    return json(200, order(o.id, o.status));
  };
}

const target = { baseUrl: 'https://sandbox.example', key: 'k' };
const failed = async (fault: Fault) =>
  (await runConformance('cab', target, { fetch: company(fault), maxSearchMs: 100 })).checks
    .filter((c) => c.result === 'fail')
    .map((c) => c.id);

describe('the conformance suite', () => {
  it('passes a partner that keeps the contract', async () => {
    const r = await runConformance('cab', target, { fetch: company('none') });
    expect(r.checks.filter((c) => c.result !== 'pass')).toEqual([]);
    expect(r).toMatchObject({ passed: true, name: 'Test Cabs', environment: 'sandbox' });
  });

  it.each([
    ['open-door', ['key']],
    ['dearer', ['order']],
    ['buys-twice', ['once']],
    ['sea', ['outside']],
    ['cancel-once', ['cancel']],
    ['phone', ['privacy']],
    ['stale-price', ['search']],
    ['html-error', ['nonsense']],
    ['production', ['info']],
  ] as [Fault, string[]][])('catches exactly the fault "%s"', async (fault, checks) => {
    expect(await failed(fault)).toEqual(checks);
  });

  it('catches slow answers', async () => {
    expect(await failed('slow')).toEqual(['speed']);
  });

  it('does not go on without a price, and says the rest was skipped', async () => {
    const r = await runConformance('cab', target, { fetch: company('stale-price') });
    expect(r.passed).toBe(false);
    expect(r.checks.filter((c) => c.result === 'skipped').map((c) => c.id)).toContain('order');
  });

  it('refuses a plain http address on the internet, and another class of service', async () => {
    const fetch = company('none');
    const open = { baseUrl: 'http://sandbox.example', key: 'k' };
    const r = await runConformance('cab', open, { fetch });
    expect(r.checks[0]).toMatchObject({ id: 'secure', result: 'fail' });
    const rail = await runConformance('rail', target, { fetch });
    expect(rail.passed).toBe(false);
    expect(rail.checks.find((c) => c.id === 'info')?.detail).toContain('"cab"');
  });
});
