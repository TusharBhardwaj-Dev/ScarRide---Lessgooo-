import { randomUUID } from 'node:crypto';
import { authorization, checkAuthorization, publicKeyFor, type Signer } from './sign.js';
import {
  ACK,
  nack,
  rupees,
  type Action,
  type Domain,
  type Envelope,
  type Intent,
  type Message,
  type Order,
  type Provider,
} from './types.js';
import type { Send } from './bap.js';

/**
 * A pretend open-mobility network for Demo mode and tests: a gateway and any number of sellers.
 * It checks signatures and keeps orders like a real one would, but nothing it sells is real.
 * Payments are a test switch, and every ticket says it is not valid for travel.
 */
export const DEMO_TICKET_NOTE = 'DEMO TICKET, NOT VALID FOR TRAVEL';

export interface MockSeller {
  signer: Signer;
  domain: Domain;
  /** What this seller offers for a request, or null when it has nothing. */
  catalog: (intent: Intent) => Provider | null;
  /** How long a confirmed ticket lasts. */
  validMs?: number;
}

interface Held {
  seller: string;
  provider: Provider;
  order: Order;
  expires: number;
}

const ORDER_MS = 6 * 3_600_000;
const MAX_HELD = 5000;
class Refused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface MockNetworkOptions {
  sellers: MockSeller[];
  gatewayUrl: string;
  /** Public keys of the buyer apps that may use it. */
  buyers: Record<string, string>;
  /** Delivers an answer to the buyer app. */
  deliver: Send;
  now?: () => number;
}

export class MockNetwork {
  /** Catalogs offered in a session, then orders by id. */
  private readonly offers = new Map<string, { provider: Provider; expires: number }>();
  private readonly orders = new Map<string, Held>();
  private readonly now: () => number;

  constructor(private readonly o: MockNetworkOptions) {
    this.now = o.now ?? Date.now;
  }

  /** The seller's address, as its answers give it. */
  urlOf(sellerId: string) {
    return `${this.o.gatewayUrl}/${sellerId}`;
  }

  /** Public keys of the sellers and buyers, like a network registry. */
  keyOf = (id: string): string | undefined => {
    const s = this.o.sellers.find((x) => x.signer.subscriberId === id);
    return s ? publicKeyFor(s.signer.privateKey) : this.o.buyers[id];
  };

  /** Takes a buyer's message. Use it as the buyer app's `send`. */
  handle: Send = async (url, body, headers) => {
    const who = await checkAuthorization(
      headers.Authorization,
      body,
      this.keyOf,
      Math.floor(this.now() / 1000),
    );
    if (!who.ok) return nack('10001', who.reason);
    let e: Envelope;
    try {
      e = JSON.parse(body) as Envelope;
    } catch {
      return nack('10000', 'not JSON');
    }
    if (e.context.bap_id !== who.subscriberId) return nack('10002', 'wrong sender');
    const action = e.context.action as Action;
    if (action === 'search') {
      for (const s of this.o.sellers.filter((x) => x.domain === e.context.domain))
        this.answerLater(s, e);
      return ACK;
    }
    const s = this.o.sellers.find((x) => url === `${this.urlOf(x.signer.subscriberId)}/${action}`);
    if (!s || s.domain !== e.context.domain) return nack('30000', 'unknown seller');
    this.answerLater(s, e);
    return ACK;
  };

  private answerLater(s: MockSeller, e: Envelope) {
    setImmediate(() => {
      let message: Message = {};
      let error: Envelope['error'];
      try {
        const m = this.answer(s, e);
        if (!m) return;
        message = m;
      } catch (err) {
        error = {
          code: err instanceof Refused ? err.code : '31001',
          message: err instanceof Refused ? err.message : 'the seller failed',
        };
      }
      const id = s.signer.subscriberId;
      const out: Envelope = {
        context: {
          ...e.context,
          action: `on_${e.context.action as Action}`,
          bpp_id: id,
          bpp_uri: this.urlOf(id),
          timestamp: new Date(this.now()).toISOString(),
        },
        message,
        ...(error ? { error } : {}),
      };
      const body = JSON.stringify(out);
      void this.o
        .deliver(`${e.context.bap_uri}/${out.context.action}`, body, {
          Authorization: authorization(body, s.signer, Math.floor(this.now() / 1000)),
        })
        .catch(() => undefined);
    });
  }

  private answer(s: MockSeller, { context, message }: Envelope): Message | null {
    const seller = s.signer.subscriberId;
    const offerKey = `${context.transaction_id}|${seller}`;
    this.forget();
    switch (context.action as Action) {
      case 'search': {
        const provider = message.intent && s.catalog(message.intent);
        if (!provider) return null;
        this.offers.set(offerKey, { provider, expires: this.now() + 15 * 60_000 });
        return { catalog: { providers: [provider] } };
      }
      case 'select':
        return { order: this.priced(offerKey, message.order) };
      case 'init': {
        const order = this.priced(offerKey, message.order);
        order.payments = [{ id: randomUUID(), type: 'PRE-ORDER', status: 'NOT-PAID' }];
        return { order };
      }
      case 'confirm': {
        const order = this.priced(offerKey, message.order);
        const paid = message.order?.payments?.[0];
        if (paid?.status !== 'PAID') throw new Refused('40001', 'not paid');
        // The same payment confirmed twice is one order, not two.
        const again = [...this.orders.values()].find(
          (h) => h.seller === seller && h.order.payments?.[0]?.id === paid.id,
        );
        if (again) return { order: again.order };
        order.id = `DEMO-${randomUUID().slice(0, 8).toUpperCase()}`;
        order.status = 'ACTIVE';
        order.payments = [{ ...paid }];
        const validTo = new Date(this.now() + (s.validMs ?? ORDER_MS)).toISOString();
        order.fulfillments = (order.fulfillments ?? []).map((f) => ({
          ...f,
          state: { descriptor: { code: 'CONFIRMED' } },
          authorization: {
            type: 'QR',
            token: `SCARRIDE|${DEMO_TICKET_NOTE}|${order.id}`,
            valid_to: validTo,
          },
        }));
        const offer = this.offers.get(offerKey);
        if (offer)
          this.orders.set(order.id, {
            seller,
            provider: offer.provider,
            order,
            expires: this.now() + ORDER_MS,
          });
        return { order };
      }
      case 'status':
        return { order: this.held(seller, message.order_id).order };
      case 'cancel': {
        const h = this.held(seller, message.order_id);
        if (h.order.status !== 'ACTIVE') throw new Refused('40002', 'already closed');
        h.order.status = 'CANCELLED';
        h.order.payments = h.order.payments?.map((p) => ({ ...p, status: 'REFUNDED' }));
        h.order.fulfillments = h.order.fulfillments?.map(({ authorization: _gone, ...f }) => ({
          ...f,
          state: { descriptor: { code: 'CANCELLED' } },
        }));
        return { order: h.order };
      }
    }
  }

  private held(seller: string, id: string | undefined): Held {
    const h = id ? this.orders.get(id) : undefined;
    if (!h || h.seller !== seller) throw new Refused('40003', 'no such order');
    return h;
  }

  /** The order with this seller's own prices; whatever the buyer claims a price is, is ignored. */
  private priced(offerKey: string, asked: Order | undefined): Order {
    const offer = this.offers.get(offerKey)?.provider;
    if (!offer) throw new Refused('30004', 'the offer has ended, search again');
    const want = asked?.items ?? [];
    if (!want.length) throw new Refused('40000', 'nothing chosen');
    const lines = want.map((w) => {
      const item = offer.items.find((i) => i.id === w.id);
      const count = w.quantity?.selected.count ?? 1;
      if (!item) throw new Refused('30004', 'no such item');
      if (!Number.isInteger(count) || count < 1 || count > 6)
        throw new Refused('40002', 'between 1 and 6 tickets');
      return { item, count };
    });
    const total = lines.reduce((s, l) => s + Number(l.item.price.value) * l.count, 0);
    const wanted = new Set(lines.flatMap((l) => l.item.fulfillment_ids));
    return {
      provider: { id: offer.id, descriptor: offer.descriptor },
      items: lines.map((l) => ({ id: l.item.id, quantity: { selected: { count: l.count } } })),
      fulfillments: offer.fulfillments.filter((f) => wanted.has(f.id)),
      quote: {
        price: rupees(total),
        breakup: lines.map((l) => ({
          title: l.count > 1 ? `${l.item.descriptor.name} × ${l.count}` : l.item.descriptor.name,
          price: rupees(Number(l.item.price.value) * l.count),
        })),
      },
    };
  }

  private forget() {
    const now = this.now();
    for (const m of [this.offers, this.orders] as Map<string, { expires: number }>[]) {
      for (const [k, v] of m) if (v.expires < now || m.size > MAX_HELD) m.delete(k);
    }
  }
}
