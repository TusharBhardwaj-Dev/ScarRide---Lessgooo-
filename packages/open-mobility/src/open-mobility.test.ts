import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  authorization,
  BapClient,
  checkAuthorization,
  DEMO_TICKET_NOTE,
  DOMAINS,
  httpSend,
  MockNetwork,
  publicKeyFor,
  rupees,
  type Envelope,
  type MockSeller,
  type Order,
  type Signer,
} from './index.js';

const signer = (subscriberId: string): Signer => ({
  subscriberId,
  keyId: 'k1',
  privateKey: randomBytes(32).toString('base64'),
});
const buyer = signer('scarride.test');
const metro = signer('metro.demo');
const other = signer('cabs.demo');

const seller = (s: Signer, over: Partial<MockSeller> = {}): MockSeller => ({
  signer: s,
  domain: DOMAINS.metro,
  catalog: ({ fulfillment }) =>
    fulfillment.stops.length < 2
      ? null
      : {
          id: 'P1',
          descriptor: { name: 'Demo Metro' },
          items: [
            {
              id: 'single',
              descriptor: { name: 'Single journey' },
              price: rupees(30),
              fulfillment_ids: ['f1'],
            },
          ],
          fulfillments: [{ id: 'f1', type: 'TRIP', stops: fulfillment.stops }],
        },
  ...over,
});
const intent = {
  fulfillment: {
    stops: [
      { type: 'START' as const, location: { descriptor: { name: 'Demo A1' } } },
      { type: 'END' as const, location: { descriptor: { name: 'Demo A5' } } },
    ],
  },
};

describe('signing', () => {
  const now = 1_800_000_000;
  const keyOf = (id: string) => (id === buyer.subscriberId ? publicKeyFor(buyer.privateKey) : '');
  const check = (header: string | undefined, body = '{"a":1}', at = now) =>
    checkAuthorization(header, body, keyOf, at);
  const good = authorization('{"a":1}', buyer, now);

  it('accepts what was signed and nothing else', async () => {
    expect(await check(good)).toEqual({ ok: true, subscriberId: 'scarride.test' });
    expect(await check(good, '{"a":2}')).toMatchObject({ ok: false });
    expect(await check(good, undefined, now + 600)).toMatchObject({ reason: 'expired' });
    expect(await check(undefined)).toMatchObject({ reason: 'not signed' });
    expect(await check('Signature nonsense')).toMatchObject({ ok: false });
    expect(await check(good.replace('scarride.test', 'someone.else'))).toMatchObject({
      reason: 'unknown sender',
    });
    // Extending the lifetime breaks the signature.
    expect(
      await check(good.replace(`expires="${now + 60}"`, `expires="${now + 9999}"`)),
    ).toMatchObject({ reason: 'signature does not match' });
  });

  it('matches a published Ed25519 key pair (RFC 8032, test 1)', () => {
    const b64 = (hex: string) => Buffer.from(hex, 'hex').toString('base64');
    expect(
      publicKeyFor(b64('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60')),
    ).toBe(b64('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'));
  });
});

describe('buying from the mock network', () => {
  const net: MockNetwork = new MockNetwork({
    sellers: [
      seller(metro),
      seller(other, { domain: DOMAINS.cab }),
      seller(signer('quiet.demo'), { catalog: () => null }),
    ],
    gatewayUrl: 'mock:',
    buyers: { [buyer.subscriberId]: publicKeyFor(buyer.privateKey) },
    deliver: (_url, body, h) => bap.receive(body, h.Authorization),
  });
  const bap: BapClient = new BapClient({
    signer: buyer,
    bapUri: 'mock:bap',
    gatewayUrl: 'mock:',
    keyOf: net.keyOf,
    send: net.handle,
    searchMs: 30,
    answerMs: 500,
  });

  const find = async () => {
    const { transactionId, answers } = await bap.search(DOMAINS.metro, { intent });
    return {
      answers,
      to: { transactionId, bppId: metro.subscriberId, bppUri: net.urlOf(metro.subscriberId) },
    };
  };
  const order = (count = 1, more: Partial<Order> = {}): Order => ({
    provider: { id: 'P1' },
    items: [{ id: 'single', quantity: { selected: { count } } }],
    ...more,
  });

  it('goes from search to a ticket that says it is not real, then cancels it', async () => {
    const { answers, to } = await find();
    expect(answers.map((a) => a.context.bpp_id)).toEqual(['metro.demo']);

    const quoted = await bap.ask(DOMAINS.metro, 'select', to, { order: order(2) });
    expect(quoted.message.order?.quote?.price.value).toBe('60.00');
    const ready = await bap.ask(DOMAINS.metro, 'init', to, { order: order(2) });
    const pay = ready.message.order?.payments?.[0];
    if (!pay) throw new Error('no payment');
    expect(pay.status).toBe('NOT-PAID');
    const done = await bap.ask(DOMAINS.metro, 'confirm', to, {
      order: order(2, { payments: [{ ...pay, status: 'PAID' }] }),
    });
    const bought = done.message.order;
    expect(bought?.status).toBe('ACTIVE');
    expect(bought?.fulfillments?.[0]?.authorization?.token).toContain(DEMO_TICKET_NOTE);

    // Sending the same payment again does not buy a second ticket.
    const twice = await bap.ask(DOMAINS.metro, 'confirm', to, {
      order: order(2, { payments: [{ ...pay, status: 'PAID' }] }),
    });
    expect(twice.message.order?.id).toBe(bought?.id);

    const id = { order_id: bought?.id ?? '' };
    expect((await bap.ask(DOMAINS.metro, 'status', to, id)).message.order?.status).toBe('ACTIVE');
    const off = await bap.ask(DOMAINS.metro, 'cancel', to, id);
    expect(off.message.order?.status).toBe('CANCELLED');
    expect(off.message.order?.payments?.[0]?.status).toBe('REFUNDED');
    expect(off.message.order?.fulfillments?.[0]?.authorization).toBeUndefined();
    await expect(bap.ask(DOMAINS.metro, 'cancel', to, id)).rejects.toThrow('already closed');
  });

  it('refuses a ticket that was not paid for, and prices it did not set', async () => {
    const { to } = await find();
    await expect(bap.ask(DOMAINS.metro, 'confirm', to, { order: order() })).rejects.toThrow(
      'not paid',
    );
    const cheap = order(1, { quote: { price: rupees(1), breakup: [] } });
    const q = await bap.ask(DOMAINS.metro, 'select', to, { order: cheap });
    expect(q.message.order?.quote?.price.value).toBe('30.00');
    await expect(bap.ask(DOMAINS.metro, 'select', to, { order: order(99) })).rejects.toThrow(
      'between 1 and 6',
    );
  });

  it('takes answers only from the seller it asked', async () => {
    const { to } = await find();
    const forged = (from: Signer, claim: string): Promise<unknown> => {
      const e = {
        context: { action: 'on_select', message_id: 'x', transaction_id: 'y', bpp_id: claim },
        message: {},
      } as unknown as Envelope;
      const body = JSON.stringify(e);
      return bap.receive(body, authorization(body, from));
    };
    expect(await forged(other, 'metro.demo')).toMatchObject({
      message: { ack: { status: 'NACK' } },
    });
    await expect(
      bap.ask(DOMAINS.metro, 'select', { ...to, bppUri: net.urlOf('nobody') }, { order: order() }),
    ).rejects.toMatchObject({ code: 'refused' });
  });
});

/** The same client over real HTTP, as it would run against a partner's sandbox. */
describe('over HTTP', () => {
  let server: Server;
  let bap: BapClient;
  let base = '';
  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const auth = req.headers.authorization;
        const ack = req.url?.startsWith('/bap/')
          ? bap.receive(body, auth)
          : network.handle(`${base}${req.url}`, body, auth ? { Authorization: auth } : {});
        void ack.then((a) => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(a));
        });
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const network: MockNetwork = new MockNetwork({
      sellers: [seller(metro)],
      gatewayUrl: base,
      buyers: { [buyer.subscriberId]: publicKeyFor(buyer.privateKey) },
      deliver: httpSend,
    });
    bap = new BapClient({
      signer: buyer,
      bapUri: `${base}/bap`,
      gatewayUrl: base,
      keyOf: network.keyOf,
      searchMs: 400,
      answerMs: 3000,
    });
  });
  afterAll(() => {
    server.close();
  });

  it('searches and selects', async () => {
    const { transactionId, answers } = await bap.search(DOMAINS.metro, { intent });
    const c = answers[0]?.context;
    expect(c?.bpp_uri).toBe(`${base}/metro.demo`);
    const q = await bap.ask(
      DOMAINS.metro,
      'select',
      { transactionId, bppId: c?.bpp_id ?? '', bppUri: c?.bpp_uri ?? '' },
      { order: { provider: { id: 'P1' }, items: [{ id: 'single' }] } },
    );
    expect(q.message.order?.quote?.price.value).toBe('30.00');
  });
});
