import { randomUUID } from 'node:crypto';
import { authorization, checkAuthorization, type KeyLookup, type Signer } from './sign.js';
import {
  ACK,
  nack,
  type Ack,
  type Action,
  type Context,
  type Domain,
  type Envelope,
  type Message,
} from './types.js';

/** Carries one signed message. The mock network takes it in memory, a real one over HTTPS. */
export type Send = (url: string, body: string, headers: Record<string, string>) => Promise<Ack>;

export const httpSend: Send = async (url, body, headers) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new NetworkError('network-down', `HTTP ${res.status}`);
  return (await res.json()) as Ack;
};

export class NetworkError extends Error {
  constructor(
    readonly code: 'network-down' | 'refused' | 'no-answer' | 'rejected',
    message: string,
  ) {
    super(message);
    this.name = 'NetworkError';
  }
}

export interface BapOptions {
  signer: Signer;
  /** Where the network sends answers: `${bapUri}/on_search` and so on. */
  bapUri: string;
  gatewayUrl: string;
  keyOf: KeyLookup;
  send?: Send;
  version?: string;
  /** How long to collect search answers, and to wait for any other answer. */
  searchMs?: number;
  answerMs?: number;
}

interface Waiting {
  action: Action;
  transactionId: string;
  /** Only this seller may answer; undefined for a search, where many do. */
  bppId: string | undefined;
  got: (e: Envelope) => void;
}

/**
 * A Beckn buyer app. Each request gets an immediate "received", and the real answer arrives
 * later as a signed message to `receive`. Answers nobody is waiting for are refused.
 */
export class BapClient {
  private readonly waiting = new Map<string, Waiting>();
  private readonly send: Send;

  constructor(private readonly o: BapOptions) {
    this.send = o.send ?? httpSend;
  }

  /** Every seller that answers in time; an empty list when none does. */
  async search(domain: Domain, message: Message) {
    const transactionId = randomUUID();
    const answers: Envelope[] = [];
    const ctx = this.context(domain, 'search', transactionId);
    this.waiting.set(ctx.message_id, {
      action: 'search',
      transactionId,
      bppId: undefined,
      got: (e) => answers.push(e),
    });
    try {
      await this.post(`${this.o.gatewayUrl}/search`, { context: ctx, message });
      await new Promise((r) => setTimeout(r, this.o.searchMs ?? 2000));
    } finally {
      this.waiting.delete(ctx.message_id);
    }
    return { transactionId, answers: answers.filter((a) => !a.error) };
  }

  /** One question to one seller, and its answer. */
  async ask(
    domain: Domain,
    action: Exclude<Action, 'search'>,
    to: { transactionId: string; bppId: string; bppUri: string },
    message: Message,
  ): Promise<Envelope> {
    const ctx: Context = {
      ...this.context(domain, action, to.transactionId),
      bpp_id: to.bppId,
      bpp_uri: to.bppUri,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = new Promise<Envelope>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new NetworkError('no-answer', `No answer to ${action}`)),
        this.o.answerMs ?? 10_000,
      );
      this.waiting.set(ctx.message_id, {
        action,
        transactionId: to.transactionId,
        bppId: to.bppId,
        got: resolve,
      });
    });
    // Posting can fail first; the timeout must not then surface as a stray error.
    answer.catch(() => undefined);
    try {
      await this.post(`${to.bppUri}/${action}`, { context: ctx, message });
      const e = await answer;
      if (e.error) throw new NetworkError('rejected', e.error.message);
      return e;
    } finally {
      clearTimeout(timer);
      this.waiting.delete(ctx.message_id);
    }
  }

  /** Takes an answer from the network. The signature covers the exact text received. */
  async receive(body: string, header: string | undefined): Promise<Ack> {
    const who = await checkAuthorization(header, body, this.o.keyOf);
    if (!who.ok) return nack('10001', who.reason);
    let e: Envelope;
    try {
      e = JSON.parse(body) as Envelope;
    } catch {
      return nack('10000', 'not JSON');
    }
    const c = e.context;
    const w = c && this.waiting.get(c.message_id);
    if (!w || c.action !== `on_${w.action}` || c.transaction_id !== w.transactionId)
      return nack('20000', 'nothing was asked');
    // The sender must be the seller it claims to be, and the one that was asked.
    if (c.bpp_id !== who.subscriberId || (w.bppId && w.bppId !== who.subscriberId))
      return nack('10002', 'wrong sender');
    w.got(e);
    return ACK;
  }

  private context(domain: Domain, action: Action, transactionId: string): Context {
    return {
      domain,
      action,
      version: this.o.version ?? '2.0.0',
      bap_id: this.o.signer.subscriberId,
      bap_uri: this.o.bapUri,
      transaction_id: transactionId,
      message_id: randomUUID(),
      timestamp: new Date().toISOString(),
      ttl: 'PT30S',
    };
  }

  private async post(url: string, e: Envelope) {
    const body = JSON.stringify(e);
    let ack: Ack;
    try {
      ack = await this.send(url, body, { Authorization: authorization(body, this.o.signer) });
    } catch (err) {
      if (err instanceof NetworkError) throw err;
      throw new NetworkError('network-down', (err as Error).message);
    }
    if (ack.message?.ack?.status !== 'ACK')
      throw new NetworkError('refused', ack.error?.message ?? 'refused');
  }
}
