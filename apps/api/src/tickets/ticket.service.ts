import { randomBytes, randomUUID } from 'node:crypto';
import {
  BapClient,
  DEMO_TICKET_NOTE,
  DOMAINS,
  MockNetwork,
  NetworkError,
  publicKeyFor,
  rupees,
  type Intent,
  type Order,
  type Provider,
  type Signer,
} from '@scarride/open-mobility';
import type { CabKind, LngLat, Sourced } from '@scarride/geo-core';
import type { CabService } from '../cabs/cab.service.js';
import { demoFare } from '../transit/demo-transit.js';

/**
 * Buying tickets and cabs over the open mobility protocol (R8, ADR-010). ScarRide is the buyer
 * app. Today it can only talk to our own mock network, in Demo mode. No name, phone number or
 * payment detail is asked for, and nothing is stored beyond a few hours in memory.
 */
export interface TicketRequest {
  kind: 'metro' | 'cab';
  from: { name: string; at: LngLat };
  to: { name: string; at: LngLat };
  distanceM: number;
  durationSec: number;
  at: string;
  count: number;
  /** For a cab: the demo company that was picked. */
  companyId?: string | undefined;
}

export interface TicketOffer {
  offerId: string;
  seller: string;
  lines: { title: string; price: number }[];
  total: Sourced<number>;
}

export interface Ticket {
  id: string;
  kind: 'metro' | 'cab';
  seller: string;
  from: string;
  to: string;
  count: number;
  total: Sourced<number>;
  status: 'active' | 'cancelled' | 'complete';
  payment: 'paid' | 'refunded' | 'not-paid';
  /** What the QR code says; gone once cancelled. */
  code?: string;
  validTo?: string;
  vehicle?: CabKind;
  note: typeof DEMO_TICKET_NOTE;
}

export class TicketError extends Error {
  constructor(
    readonly code: 'unavailable' | 'gone' | 'refused' | 'network-down',
    message: string,
  ) {
    super(message);
    this.name = 'TicketError';
  }
}

interface Open {
  req: TicketRequest;
  to: { transactionId: string; bppId: string; bppUri: string };
  order: Order;
  seller: string;
  expires: number;
}

const DEMO_SOURCE = 'ScarRide mock network (simulated)';
const KEEP_MS = 6 * 3_600_000;
const MAX_OPEN = 5000;

const gps = ([lng, lat]: LngLat) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
const fromGps = (s: string | undefined): LngLat => {
  const [lat = 0, lng = 0] = (s ?? '').split(',').map(Number);
  return [lng, lat];
};
const testSigner = (subscriberId: string): Signer => ({
  subscriberId,
  keyId: 'demo',
  privateKey: randomBytes(32).toString('base64'),
});

export class TicketService {
  private readonly bap: BapClient;
  private readonly open = new Map<string, Open>();
  private readonly now: () => number;

  constructor(
    private readonly deps: {
      enabled: (regionId: string) => boolean;
      cabs: CabService;
      now?: () => number;
    },
  ) {
    this.now = deps.now ?? Date.now;
    const me = testSigner('scarride.demo');
    const tag = (i: Intent, code: string) => i.tags?.find((t) => t.code === code)?.value ?? '';
    const metro = (i: Intent): Provider => ({
      id: 'demo-metro',
      descriptor: { name: 'Demo Metro' },
      items: [
        {
          id: 'single',
          descriptor: { name: 'Single journey' },
          price: rupees(
            tag(i, 'RIDES_M')
              .split(',')
              .reduce((sum, m) => sum + demoFare(Number(m)), 0),
          ),
          fulfillment_ids: ['trip'],
        },
      ],
      fulfillments: [{ id: 'trip', type: 'TRIP', stops: i.fulfillment.stops }],
    });
    const cabs = (i: Intent): Provider => {
      const at = (type: string) =>
        fromGps(i.fulfillment.stops.find((s) => s.type === type)?.location.gps);
      const quotes = deps.cabs.demoNetwork(tag(i, 'CITY') || null).now({
        from: at('START'),
        to: at('END'),
        distanceM: Number(tag(i, 'DISTANCE_M')),
        durationSec: Number(tag(i, 'DURATION_S')),
        at: tag(i, 'AT'),
      });
      return {
        id: 'demo-cab-network',
        descriptor: { name: 'Demo Cab Network' },
        items: quotes.map((q) => ({
          id: q.id,
          descriptor: { name: q.provider.name, code: q.kind },
          price: rupees(q.fare.value?.low ?? 0),
          fulfillment_ids: [q.id],
        })),
        fulfillments: quotes.map((q) => ({
          id: q.id,
          type: 'DELIVERY',
          stops: i.fulfillment.stops,
          vehicle: { category: q.kind },
        })),
      };
    };
    const network = new MockNetwork({
      gatewayUrl: 'mock://gateway',
      buyers: { [me.subscriberId]: publicKeyFor(me.privateKey) },
      sellers: [
        { signer: testSigner('metro.demo'), domain: DOMAINS.metro, catalog: metro },
        {
          signer: testSigner('cabs.demo'),
          domain: DOMAINS.cab,
          catalog: cabs,
          validMs: 60 * 60_000,
        },
      ],
      deliver: (_url, body, h) => this.bap.receive(body, h.Authorization),
    });
    this.bap = new BapClient({
      signer: me,
      bapUri: 'mock://scarride',
      gatewayUrl: 'mock://gateway',
      keyOf: network.keyOf,
      send: network.handle,
      searchMs: 60,
      answerMs: 2000,
    });
  }

  /** Search, select and init in one go: the price to pay, before anything is bought. */
  async offer(
    regionId: string,
    req: TicketRequest,
    ridesM: number[],
    /** Where the ride starts; its fares apply to a cab. */
    cityId: string | null,
  ): Promise<TicketOffer> {
    if (!this.deps.enabled(regionId))
      throw new TicketError('unavailable', 'Tickets are not sold here');
    const domain = DOMAINS[req.kind];
    const intent: Intent = {
      fulfillment: {
        stops: [
          {
            type: 'START',
            location: { gps: gps(req.from.at), descriptor: { name: req.from.name } },
          },
          { type: 'END', location: { gps: gps(req.to.at), descriptor: { name: req.to.name } } },
        ],
      },
      tags: [
        { code: 'RIDES_M', value: ridesM.join(',') },
        { code: 'DISTANCE_M', value: String(req.distanceM) },
        { code: 'DURATION_S', value: String(req.durationSec) },
        { code: 'AT', value: req.at },
        { code: 'CITY', value: cityId ?? '' },
      ],
    };
    return this.net(async () => {
      const { transactionId, answers } = await this.bap.search(domain, { intent });
      const a = answers[0];
      const p = a?.message.catalog?.providers[0];
      const item = p?.items.find((i) => (req.kind === 'cab' ? i.id === req.companyId : true));
      if (!a?.context.bpp_id || !a.context.bpp_uri || !p || !item)
        throw new TicketError('unavailable', 'Nobody sells this');
      const to = { transactionId, bppId: a.context.bpp_id, bppUri: a.context.bpp_uri };
      const order: Order = {
        provider: { id: p.id },
        items: [{ id: item.id, quantity: { selected: { count: req.count } } }],
      };
      await this.bap.ask(domain, 'select', to, { order });
      const ready = (await this.bap.ask(domain, 'init', to, { order })).message.order;
      if (!ready?.quote) throw new TicketError('refused', 'No price was given');
      const offerId = randomUUID();
      this.forget();
      this.open.set(offerId, {
        req,
        to,
        order: ready,
        seller: p.descriptor.name,
        expires: this.now() + 15 * 60_000,
      });
      return {
        offerId,
        seller: p.descriptor.name,
        lines: ready.quote.breakup.map((b) => ({ title: b.title, price: Number(b.price.value) })),
        total: this.demo(Number(ready.quote.price.value)),
      };
    });
  }

  /** Buys it. Payment is a test switch: no money moves and no payment detail exists. */
  async confirm(offerId: string): Promise<Ticket> {
    const o = this.find(offerId);
    return this.net(async () => {
      const e = await this.bap.ask(DOMAINS[o.req.kind], 'confirm', o.to, {
        order: { ...o.order, payments: o.order.payments?.map((p) => ({ ...p, status: 'PAID' })) },
      });
      const order = e.message.order;
      if (!order?.id) throw new TicketError('refused', 'No ticket was issued');
      this.open.set(order.id, { ...o, order, expires: this.now() + KEEP_MS });
      return this.ticket(order.id);
    });
  }

  async follow(id: string, action: 'status' | 'cancel'): Promise<Ticket> {
    const o = this.find(id);
    return this.net(async () => {
      const e = await this.bap.ask(DOMAINS[o.req.kind], action, o.to, { order_id: id });
      if (e.message.order) o.order = e.message.order;
      return this.ticket(id);
    });
  }

  private ticket(id: string): Ticket {
    const { order, req, seller } = this.find(id);
    const f = order.fulfillments?.[0];
    const paid = order.payments?.[0]?.status;
    return {
      id,
      kind: req.kind,
      seller,
      from: req.from.name,
      to: req.to.name,
      count: req.count,
      total: this.demo(Number(order.quote?.price.value ?? 0)),
      status:
        order.status === 'CANCELLED'
          ? 'cancelled'
          : order.status === 'COMPLETE'
            ? 'complete'
            : 'active',
      payment: paid === 'REFUNDED' ? 'refunded' : paid === 'PAID' ? 'paid' : 'not-paid',
      ...(f?.authorization
        ? { code: f.authorization.token, validTo: f.authorization.valid_to }
        : {}),
      ...(f?.vehicle ? { vehicle: f.vehicle.category as CabKind } : {}),
      note: DEMO_TICKET_NOTE,
    };
  }

  private demo<T>(value: T): Sourced<T> {
    return {
      value,
      provenance: 'demo',
      source: DEMO_SOURCE,
      asOf: new Date(this.now()).toISOString(),
      method: '/trust#demo-mode',
    };
  }

  private find(id: string): Open {
    this.forget();
    const o = this.open.get(id);
    if (!o) throw new TicketError('gone', 'This ticket or offer is no longer kept');
    return o;
  }

  private forget() {
    const now = this.now();
    for (const [k, v] of this.open)
      if (v.expires < now || this.open.size > MAX_OPEN) this.open.delete(k);
  }

  private async net<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof NetworkError)) throw err;
      throw new TicketError(
        err.code === 'rejected' || err.code === 'refused' ? 'refused' : 'network-down',
        err.message,
      );
    }
  }
}
