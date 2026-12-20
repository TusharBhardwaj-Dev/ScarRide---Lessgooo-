import type { z } from 'zod';
import { call, type Fetch, type Reply, type Target } from './client.js';
import {
  CabQuotesSchema,
  ErrorSchema,
  InfoSchema,
  OrderSchema,
  StationsSchema,
  TicketOffersSchema,
  TrainsSchema,
  type PartnerClass,
  type PartnerOrder,
} from './schemas.js';

/**
 * The conformance suite: the same checks for every partner of a class, our own sandbox included.
 * It only uses the partner's sandbox and made-up trips, and books nothing in production.
 */
export interface CheckResult {
  id: string;
  title: string;
  result: 'pass' | 'fail' | 'skipped';
  detail: string;
}
export interface Report {
  class: PartnerClass;
  name: string | null;
  environment: string | null;
  at: string;
  passed: boolean;
  checks: CheckResult[];
  /** The slowest of the timed searches, milliseconds. */
  slowestMs: number | null;
}

export interface SuiteOptions {
  /** Two places the sandbox serves; the default is in Delhi. */
  from?: [number, number];
  to?: [number, number];
  fetch?: Fetch;
  now?: () => number;
  /** Only our own tests change this. */
  maxSearchMs?: number;
}

class Failed extends Error {}
function must(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Failed(why);
}
function read<S extends z.ZodType>(schema: S, r: Reply, status = 200): z.infer<S> {
  must(r.status === status, `expected HTTP ${status}, got ${r.status}`);
  const parsed = schema.safeParse(r.body);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    throw new Failed(`${i?.path.join('.') || 'answer'}: ${i?.message ?? 'wrong form'}`);
  }
  return parsed.data;
}
const refused = (r: Reply, allowed: number[]) => {
  must(allowed.includes(r.status), `expected HTTP ${allowed.join(' or ')}, got ${r.status}`);
  must(ErrorSchema.safeParse(r.body).success, 'errors need { code, message }');
};

const DAY = 86_400_000;
/** Slow networks make people give up; a search may take this long. */
export const MAX_SEARCH_MS = 3000;
const PERSONAL = /[\w.+-]+@[\w-]+\.\w+|(?:\+91[\s-]?)?\b[6-9]\d{9}\b/;
const SEA: [number, number] = [72, 8];

export async function runConformance(
  cls: PartnerClass,
  target: Target,
  opts: SuiteOptions = {},
): Promise<Report> {
  const now = opts.now ?? Date.now;
  const limit = opts.maxSearchMs ?? MAX_SEARCH_MS;
  const from = opts.from ?? [77.1905, 28.6514];
  const to = opts.to ?? [77.2295, 28.6129];
  // Ten in the morning tomorrow, India time.
  const day = new Date(now() + 5.5 * 3_600_000 + DAY).toISOString().slice(0, 10);
  const at = `${day}T10:00:00+05:30`;
  const ask = (
    method: 'GET' | 'POST',
    path: string,
    more: Parameters<typeof call>[3] = {},
  ): Promise<Reply> =>
    call(target, method, path, opts.fetch ? { ...more, fetch: opts.fetch } : more);

  const checks: CheckResult[] = [];
  let blocked = false;
  async function check(id: string, title: string, run: () => Promise<unknown>) {
    if (blocked) {
      checks.push({ id, title, result: 'skipped', detail: 'an earlier check failed' });
      return;
    }
    try {
      const said = await run();
      checks.push({ id, title, result: 'pass', detail: typeof said === 'string' ? said : '' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      checks.push({ id, title, result: 'fail', detail });
    }
  }
  const need = (id: string) => {
    if (checks.find((c) => c.id === id)?.result !== 'pass') blocked = true;
  };

  const trip =
    cls === 'cab'
      ? { from, to, at, distanceM: 6900, durationSec: 1260 }
      : cls === 'ticketing'
        ? { from, to, at, count: 2 }
        : null;
  const searchPath = { cab: '/quotes', ticketing: '/offers', rail: '/trains' }[cls];
  let searchBody: unknown = trip;
  let name: string | null = null;
  let environment: string | null = null;
  let slowestMs: number | null = null;

  await check('secure', 'The address uses https', async () => {
    const u = new URL(target.baseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    must(u.protocol === 'https:' || local, 'use https outside your own computer');
    return local ? 'a local address' : '';
  });
  await check('info', 'Says who it is and which version it speaks', async () => {
    const info = read(InfoSchema, await ask('GET', '/info'));
    must(info.class === cls, `this is a "${info.class}" service, not "${cls}"`);
    name = info.name;
    environment = info.environment;
    must(info.environment === 'sandbox', 'run this against your sandbox, never production');
  });
  need('info');
  await check('key', 'Refuses a missing or wrong key', async () => {
    refused(await ask('GET', '/info', { key: null }), [401]);
    refused(await ask('GET', '/info', { key: 'wrong-key' }), [401, 403]);
  });

  if (cls === 'rail') {
    let codes: string[] = [];
    await check('stations', 'Lists its stations, each once', async () => {
      const { stations } = read(StationsSchema, await ask('GET', '/stations'));
      codes = stations.map((s) => s.code);
      must(new Set(codes).size === codes.length, 'a station code appears twice');
      return `${codes.length} stations`;
    });
    need('stations');
    searchBody = { from: codes[0], to: codes.at(-1), date: day };
    await check('search', 'Trains run forwards, on the day asked for', async () => {
      const { trains } = read(TrainsSchema, await ask('POST', '/trains', { body: searchBody }));
      must(trains.length > 0, 'the sandbox needs at least one train between its end stations');
      for (const t of trains) {
        must(Date.parse(t.to.at) > Date.parse(t.from.at), `${t.number} arrives before it leaves`);
        const local = new Date(Date.parse(t.from.at) + 5.5 * 3_600_000).toISOString();
        must(local.startsWith(day), `${t.number} leaves on another day`);
      }
      return `${trains.length} trains`;
    });
    await check('nowhere', 'The same station twice gives no trains', async () => {
      const r = await ask('POST', '/trains', {
        body: { from: codes[0], to: codes[0], date: day },
      });
      if (r.status !== 200) return refused(r, [400, 422]);
      must(read(TrainsSchema, r).trains.length === 0, 'trains were invented');
    });
  }

  let offerId = '';
  let price: { low: number; high: number } = { low: 0, high: 0 };
  if (cls !== 'rail') {
    const search = async (body: unknown = searchBody) => {
      const r = await ask('POST', searchPath, { body });
      return cls === 'cab'
        ? read(CabQuotesSchema, r).quotes.map((q) => ({ ...q, low: q.fare.low, high: q.fare.high }))
        : read(TicketOffersSchema, r).offers.map((o) => ({
            ...o,
            low: o.price.amount,
            high: o.price.amount,
          }));
    };
    await check('search', 'Prices are clear, positive and still valid', async () => {
      const found = await search();
      must(found.length > 0, 'the sandbox needs at least one price for the test trip');
      must(new Set(found.map((q) => q.id)).size === found.length, 'an id appears twice');
      for (const q of found) {
        must(q.low > 0 && q.high >= q.low, `${q.id}: low must be above 0 and at most high`);
        must(Date.parse(q.expiresAt) - now() >= 60_000, `${q.id}: give riders at least a minute`);
      }
      offerId = found[0]?.id ?? '';
      price = found[0] ?? price;
      return `${found.length} prices`;
    });
    need('search');
    await check('outside', 'A place it does not serve gives no price', async () => {
      const r = await ask('POST', searchPath, {
        body: { ...(searchBody as object), from: SEA, to: [SEA[0] + 0.05, SEA[1]] },
      });
      if (r.status !== 200) return refused(r, [404, 422]);
      const list = Object.values(r.body as Record<string, unknown>).find(Array.isArray);
      must(list?.length === 0, 'a price was given for a trip in the sea');
    });
  }
  await check('nonsense', 'Nonsense is refused with an explanation', async () => {
    refused(await ask('POST', searchPath, { body: { from: 'x' } }), [400, 422]);
  });
  await check('privacy', 'Answers hold no phone number or e-mail address', async () => {
    const r = await ask('POST', searchPath, { body: searchBody });
    const hit = PERSONAL.exec(JSON.stringify(r.body));
    must(!hit, 'a search answer has something that looks like a contact detail');
  });
  await check('speed', `Ten searches, each within ${limit / 1000} seconds`, async () => {
    const times: number[] = [];
    for (let i = 0; i < 2; i++) {
      const five = await Promise.all(
        Array.from({ length: 5 }, () => ask('POST', searchPath, { body: searchBody })),
      );
      for (const r of five) {
        must(r.status === 200, `HTTP ${r.status} with five searches at once`);
        times.push(r.ms);
      }
    }
    slowestMs = Math.round(Math.max(...times));
    must(slowestMs <= limit, `the slowest took ${slowestMs} ms`);
    return `slowest ${slowestMs} ms`;
  });

  if (cls !== 'rail') {
    const path = cls === 'cab' ? '/bookings' : '/tickets';
    const body = cls === 'cab' ? { quoteId: offerId } : { offerId };
    const idem = `conformance-${now()}-${Math.round(performance.now())}`;
    let order: PartnerOrder | null = null;
    await check('order', 'The price that was shown is the price that is charged', async () => {
      order = read(OrderSchema, await ask('POST', path, { body, idempotencyKey: idem }), 201);
      must(order.status === 'active', `the order is "${order.status}"`);
      const { amount } = order.total;
      must(
        amount >= price.low && amount <= price.high,
        `shown ${price.low} to ${price.high}, charged ${amount}`,
      );
    });
    need('order');
    await check('once', 'Sending an order twice buys once', async () => {
      const again = await ask('POST', path, { body, idempotencyKey: idem });
      must([200, 201].includes(again.status), `expected HTTP 200 or 201, got ${again.status}`);
      must(read(OrderSchema, again, again.status).id === order?.id, 'a second order was made');
    });
    await check('status', 'An order can be looked up', async () => {
      const r = read(OrderSchema, await ask('GET', `${path}/${order?.id}`));
      must(r.id === order?.id && r.status === 'active', 'the order is not the one that was made');
    });
    await check('cancel', 'Cancelling works, also when asked twice', async () => {
      for (let i = 0; i < 2; i++) {
        const r = read(OrderSchema, await ask('POST', `${path}/${order?.id}/cancel`, { body: {} }));
        must(r.status === 'cancelled', `the order is "${r.status}" after cancelling`);
        must(!r.code, 'a cancelled order still has a valid code');
      }
    });
    await check('unknown', 'Unknown offers and orders are refused', async () => {
      const ghost = cls === 'cab' ? { quoteId: 'no-such-id' } : { offerId: 'no-such-id' };
      refused(
        await ask('POST', path, { body: ghost, idempotencyKey: `${idem}-x` }),
        [404, 409, 410, 422],
      );
      refused(await ask('GET', `${path}/no-such-id`), [404]);
    });
  }

  return {
    class: cls,
    name,
    environment,
    at: new Date(now()).toISOString(),
    passed: checks.every((c) => c.result === 'pass'),
    checks,
    slowestMs,
  };
}
