import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { findRepoRoot, loadFareCards, loadRegions } from '@scarride/config';
import type { CabTrip } from '@scarride/geo-core';
import { createApp } from './bootstrap.js';
import type { CabResult } from './cabs/cab.service.js';
import { DemoCabNetwork, DEMO_COMPANIES, pressure } from './cabs/demo-cabs.js';
import { RateCardProvider } from './cabs/rate-card.js';
import type { Ticket, TicketOffer } from './tickets/ticket.service.js';

const root = findRepoRoot();
const cards = loadFareCards(loadRegions(root).regions, root);
const of = (city: string) => cards.filter((c) => c.regions.includes(city));
const trip = (over: Partial<CabTrip> = {}): CabTrip => ({
  from: [78.4867, 17.385],
  to: [78.45, 17.45],
  distanceM: 11_600,
  durationSec: 1800,
  at: '2026-12-21T12:00:00+05:30',
  ...over,
});

describe('notified fares', () => {
  it('cites where every fare comes from', () => {
    expect(cards.length).toBeGreaterThan(5);
    for (const c of cards) {
      expect(c.source.url, c.id).toMatch(/^https:/);
      expect(c.effective <= c.source.checkedOn, c.id).toBe(true);
    }
  });

  it('gives an estimate and never a pick-up time or availability', async () => {
    const [auto] = await new RateCardProvider(of('in-tg-hyderabad')).quotes(trip());
    expect(auto?.fare).toMatchObject({ provenance: 'estimated', value: { low: 170 } });
    expect(auto?.pickupMin.value).toBeNull();
    expect(auto?.availability.value).toBeNull();
    expect(auto?.bookable).toBeUndefined();
    const [night] = await new RateCardProvider(of('in-tg-hyderabad')).quotes(
      trip({ at: '2026-12-21T23:30:00+05:30' }),
    );
    expect(night).toMatchObject({ night: true, fare: { value: { low: 255 } } });
  });
});

describe('Demo Cab Network', () => {
  const net = new DemoCabNetwork(of('in-dl-delhi'));

  it('repeats itself, and labels everything Demo', () => {
    const a = net.now(trip());
    const strip = (q: typeof a) => JSON.stringify(q).replace(/"asOf":"[^"]+"/g, '');
    expect(strip(net.now(trip()))).toBe(strip(a));
    expect(a).toHaveLength(DEMO_COMPANIES.length);
    for (const q of a) {
      expect([q.fare, q.pickupMin, q.availability].map((v) => v.provenance)).toEqual([
        'demo',
        'demo',
        'demo',
      ]);
      expect(q.provider.name).toMatch(/^Demo /);
    }
  });

  it('is busier in the evening than at noon, and never more than twice the fare', () => {
    const mean = (at: string) => {
      let sum = 0;
      for (let i = 0; i < 100; i++)
        for (const c of DEMO_COMPANIES) sum += pressure(Date.parse(at), [77 + i / 100, 28.6], c);
      return sum / 100 / DEMO_COMPANIES.length;
    };
    expect(mean('2026-12-21T18:30:00+05:30')).toBeGreaterThan(
      1.3 * mean('2026-12-21T12:00:00+05:30'),
    );
    for (let h = 0; h < 24; h++)
      for (const q of net.now(
        trip({ at: `2026-12-21T${String(h).padStart(2, '0')}:00:00+05:30` }),
      )) {
        expect(q.surge?.value ?? 1).toBeLessThanOrEqual(2);
        expect(q.pickupMin.value ?? 0).toBeGreaterThan(0);
      }
  });

  it('has no busy fares where the order forbids them', () => {
    const blr = new DemoCabNetwork(of('in-ka-bengaluru'));
    const cabs = blr.now(trip({ at: '2026-12-21T18:30:00+05:30' })).filter((q) => q.kind === 'cab');
    expect(cabs).toHaveLength(2);
    expect(cabs.every((q) => !q.surge)).toBe(true);
  });
});

const start = async (mode: 'live' | 'demo', region: string) => {
  const app: NestFastifyApplication = await createApp({
    APP_MODE: mode,
    DEPLOY_ENV: 'test',
    NODE_ENV: 'test',
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const post = async <T>(url: string, body: object = {}) => {
    const r = await app.inject({ method: 'POST', url, payload: body });
    return { status: r.statusCode, body: r.json() as T };
  };
  const s = await post<{ sessionId: string }>('/v1/map/session', { region });
  return { app, post, sessionId: s.body.sessionId };
};

describe('cabs and tickets in Live mode', () => {
  let t: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => void (t = await start('live', 'in-tg-hyderabad')));
  afterAll(() => t.app.close());

  it('shows only estimates, nothing from the demo', async () => {
    const r = await t.post<CabResult>('/v1/cabs/quotes', { sessionId: t.sessionId, ...trip() });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ quotes: 'off', notifiedFares: true });
    expect(JSON.stringify(r.body)).not.toMatch(/demo/i);
    expect(r.body.options.map((o) => o.fare.provenance)).toEqual(['estimated']);
  });

  it('sells no tickets', async () => {
    const r = await t.post('/v1/tickets/offer', {
      sessionId: t.sessionId,
      kind: 'metro',
      from: { name: 'Ameerpet', at: trip().from },
      to: { name: 'Miyapur', at: trip().to },
      ridesM: [9000],
      at: trip().at,
    });
    expect(r).toMatchObject({ status: 409, body: { code: 'unavailable' } });
  });

  it('refuses places elsewhere and bad input', async () => {
    const far = { sessionId: t.sessionId, ...trip({ to: [77.2, 28.6] }) };
    expect((await t.post('/v1/cabs/quotes', far)).status).toBe(422);
    expect((await t.post('/v1/cabs/quotes', { ...far, distanceM: -1 })).status).toBe(400);
    expect((await t.post('/v1/tickets/DEMO-XXXXXXXX/status')).status).toBe(400);
  });
});

describe('demo tickets', () => {
  let t: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => void (t = await start('demo', 'in-dl-delhi')));
  afterAll(() => t.app.close());
  const where = { from: [77.19, 28.65], to: [77.2167, 28.6315] } as const;
  const places = {
    from: { name: 'Demo A1', at: where.from },
    to: { name: 'Demo A5', at: where.to },
  };

  it('buys a metro ticket that says it is not real, then cancels it', async () => {
    const offer = await t.post<TicketOffer>('/v1/tickets/offer', {
      sessionId: t.sessionId,
      kind: 'metro',
      ...places,
      ridesM: [4000, 3000],
      at: trip().at,
      count: 2,
    });
    expect(offer.status).toBe(200);
    expect(offer.body.total.provenance).toBe('demo');
    const got = await t.post<Ticket>('/v1/tickets/confirm', { offerId: offer.body.offerId });
    expect(got.body).toMatchObject({
      status: 'active',
      payment: 'paid',
      count: 2,
      total: { value: offer.body.total.value, provenance: 'demo' },
      note: 'DEMO TICKET, NOT VALID FOR TRAVEL',
    });
    expect(got.body.code).toContain('NOT VALID FOR TRAVEL');
    const off = await t.post<Ticket>(`/v1/tickets/${got.body.id}/cancel`);
    expect(off.body).toMatchObject({ status: 'cancelled', payment: 'refunded' });
    expect(off.body.code).toBeUndefined();
    expect((await t.post('/v1/tickets/DEMO-00000000/status')).status).toBe(410);
  });

  it('books a cab at the price that was shown', async () => {
    const q = await t.post<CabResult>('/v1/cabs/quotes', {
      sessionId: t.sessionId,
      ...trip({ from: [...where.from], to: [...where.to], distanceM: 4200, durationSec: 900 }),
    });
    const mini = q.body.options.find((o) => o.id === 'demo-mini');
    // The notified meter fares stay beside the demo, each with its own label.
    expect(new Set(q.body.options.map((o) => o.fare.provenance))).toEqual(
      new Set(['estimated', 'demo']),
    );
    const offer = await t.post<TicketOffer>('/v1/tickets/offer', {
      sessionId: t.sessionId,
      kind: 'cab',
      ...places,
      ridesM: [4200],
      durationSec: 900,
      at: q.body.trip.at,
      companyId: 'demo-mini',
    });
    expect(offer.body.total.value).toBe(mini?.fare.value?.low);
    const got = await t.post<Ticket>('/v1/tickets/confirm', { offerId: offer.body.offerId });
    expect(got.body).toMatchObject({ kind: 'cab', vehicle: 'cab', status: 'active' });
  });
});

/** Delhi and its neighbours share one map and one timetable, but each has its own fares. */
describe('which city a ride starts in', () => {
  let t: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => void (t = await start('live', 'in-dl-delhi')));
  afterAll(() => t.app.close());
  const connaughtPlace = [77.2167, 28.6315] as const;
  const quote = async (from: readonly [number, number], to: readonly [number, number]) =>
    (await t.post<CabResult>('/v1/cabs/quotes', { sessionId: t.sessionId, ...trip({ from, to }) }))
      .body;

  it.each([
    ['in-dl-delhi', [77.1907, 28.6517]],
    ['in-up-noida', [77.3261, 28.5708]],
    ['in-hr-gurugram', [77.0888, 28.495]],
    ['in-up-ghaziabad', [77.4126, 28.6692]],
    ['in-hr-faridabad', [77.3178, 28.4089]],
    ['in-up-greater-noida', [77.504, 28.4744]],
    ['in-up-meerut', [77.7064, 28.9845]],
    ['in-hr-sonipat', [77.0151, 28.9931]],
  ] as const)('%s', async (city, from) => {
    const r = await quote(from, connaughtPlace);
    expect(r.cityId).toBe(city);
    expect(r.leavesCity).toBe(city !== 'in-dl-delhi');
    // Only Delhi has a notified fare we could find; its meter says nothing about Noida.
    expect(r.options.length > 0).toBe(city === 'in-dl-delhi');
  });

  it('says when a Delhi ride ends elsewhere', async () => {
    expect(await quote(connaughtPlace, [77.3261, 28.5708])).toMatchObject({
      cityId: 'in-dl-delhi',
      leavesCity: true,
    });
  });
});
