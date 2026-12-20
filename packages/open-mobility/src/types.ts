/**
 * The part of the Beckn protocol ScarRide uses (R8, ADR-010): a buyer app asks a network to
 * search, then selects, inits, confirms and follows an order. ONDC publishes two mobility
 * profiles of it: TRV10 (ride hailing) and TRV11 (metro and city bus tickets). The shapes here
 * follow those names but have been exchanged with our own mock network only, never with ONDC.
 */
export const DOMAINS = { cab: 'ONDC:TRV10', metro: 'ONDC:TRV11' } as const;
export type Domain = (typeof DOMAINS)[keyof typeof DOMAINS];

export const ACTIONS = ['search', 'select', 'init', 'confirm', 'status', 'cancel'] as const;
export type Action = (typeof ACTIONS)[number];
export type CallbackAction = `on_${Action}`;

export interface Context {
  domain: Domain;
  action: Action | CallbackAction;
  version: string;
  bap_id: string;
  bap_uri: string;
  bpp_id?: string;
  bpp_uri?: string;
  /** One shopping session, from search to the last status. */
  transaction_id: string;
  /** One question and its answers. */
  message_id: string;
  timestamp: string;
  /** ISO 8601 duration after which an answer is ignored. */
  ttl: string;
}

export interface Price {
  currency: 'INR';
  /** Rupees as text, as the protocol has it. */
  value: string;
}
export interface Stop {
  type: 'START' | 'END' | 'INTERMEDIATE_STOP';
  location: { gps?: string; descriptor?: { name: string; code?: string } };
}
export interface Item {
  id: string;
  descriptor: { name: string; code?: string };
  price: Price;
  quantity?: { selected: { count: number } };
  fulfillment_ids: string[];
}
export interface Fulfillment {
  id: string;
  type: string;
  stops: Stop[];
  state?: { descriptor: { code: string } };
  vehicle?: { category: string };
  /** Only after confirm: what is shown at the gate. */
  authorization?: { type: 'QR'; token: string; valid_to: string };
}
export interface Provider {
  id: string;
  descriptor: { name: string };
  items: Item[];
  fulfillments: Fulfillment[];
}
export interface Order {
  id?: string;
  status?: 'ACTIVE' | 'COMPLETE' | 'CANCELLED';
  provider: { id: string; descriptor?: { name: string } };
  items: { id: string; quantity?: { selected: { count: number } } }[];
  fulfillments?: Fulfillment[];
  quote?: { price: Price; breakup: { title: string; price: Price }[] };
  payments?: {
    id: string;
    type: 'PRE-ORDER' | 'ON-FULFILLMENT';
    status: 'NOT-PAID' | 'PAID' | 'REFUNDED';
  }[];
}
export interface Intent {
  fulfillment: { type?: string; stops: Stop[] };
  /** Details for a seller, as code and value. */
  tags?: { code: string; value: string }[];
}

export type Message = {
  intent?: Intent;
  catalog?: { providers: Provider[] };
  order?: Order;
  order_id?: string;
};
export interface Envelope {
  context: Context;
  message: Message;
  error?: { code: string; message: string };
}
export interface Ack {
  message: { ack: { status: 'ACK' | 'NACK' } };
  error?: { code: string; message: string };
}

export const ACK: Ack = { message: { ack: { status: 'ACK' } } };
export const nack = (code: string, message: string): Ack => ({
  message: { ack: { status: 'NACK' } },
  error: { code, message },
});
export const rupees = (n: number): Price => ({ currency: 'INR', value: n.toFixed(2) });
