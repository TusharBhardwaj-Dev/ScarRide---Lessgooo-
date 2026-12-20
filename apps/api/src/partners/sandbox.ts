import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Region } from '@scarride/config';
import { haversine, inBBox, type LngLat } from '@scarride/geo-core';
import {
  CabQuoteRequestSchema,
  PARTNER_CLASSES,
  TicketRequestSchema,
  type PartnerClass,
  type PartnerInfo,
  type PartnerOrder,
} from '@scarride/provider-contract';
import { REGIONS } from '../transit/transit.controller.js';
import { DemoCabNetwork } from '../cabs/demo-cabs.js';
import { DemoRailProvider } from '../rail/demo-trains.js';
import { demoFare } from '../transit/demo-transit.js';

/**
 * A partner's sandbox as we would like to find it: our simulated network behind the ScarRide
 * Partner API. Partners can look at it, and the conformance suite is proven against it.
 * Never in production. The key is public on purpose; it opens nothing but made-up data.
 */
export const SANDBOX_KEY = 'scarride-sandbox';
const NAMES: Record<PartnerClass, string> = {
  cab: 'Demo Cab Network (simulated)',
  ticketing: 'Demo Metro tickets (simulated)',
  rail: 'ScarRide demo railway (simulated)',
};
const VALID_MS = 5 * 60_000;
const MAX_OPEN = 5000;
const RailBody = z.object({
  from: z.string().max(20),
  to: z.string().max(20),
  date: z.iso.date(),
});

const fail = (status: number, code: string, message: string): never => {
  throw new HttpException({ code, message }, status);
};

/** ScarRide counts a waiting list below zero; the Partner API names it. */
const seatsOf = (n: number | null) =>
  n !== null && n < 0 ? { seats: 0, waiting: -n } : { seats: n };

interface Offer {
  cls: PartnerClass;
  price: number;
  expires: number;
}

@Controller('partner-sandbox/:class/v1')
export class SandboxController {
  private readonly rail = new DemoRailProvider();
  private readonly cabs = new DemoCabNetwork([]);
  private offers = new Map<string, Offer>();
  private orders = new Map<string, PartnerOrder>();
  private once = new Map<string, string>();

  constructor(@Inject(REGIONS) private readonly regions: Region[]) {}

  private open(cls: string, key: string | undefined, ...only: PartnerClass[]): PartnerClass {
    const found = PARTNER_CLASSES.find((c) => c === cls);
    if (!found || (only.length && !only.includes(found)))
      return fail(404, 'not-found', 'No such service');
    if (key !== SANDBOX_KEY) return fail(401, 'bad-key', 'Send the sandbox key in X-Api-Key');
    return found;
  }

  private body<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
    const r = schema.safeParse(raw);
    if (r.success) return r.data;
    const i = r.error.issues[0];
    return fail(400, 'bad-request', `${i?.path.join('.') ?? ''}: ${i?.message ?? 'wrong'}`);
  }

  private served(from: LngLat, to: LngLat) {
    if (!this.regions.some((r) => inBBox(from, r.bbox) && inBBox(to, r.bbox)))
      fail(422, 'outside-area', 'We do not serve this trip');
  }

  private keep(cls: PartnerClass, price: number): { id: string; expiresAt: string } {
    const now = Date.now();
    if (this.offers.size >= MAX_OPEN) {
      for (const [id, o] of this.offers) if (o.expires < now) this.offers.delete(id);
      if (this.offers.size >= MAX_OPEN) fail(429, 'busy', 'Too many open offers');
    }
    const id = randomUUID();
    this.offers.set(id, { cls, price, expires: now + VALID_MS });
    return { id, expiresAt: new Date(now + VALID_MS).toISOString() };
  }

  @Get('info')
  info(@Param('class') c: string, @Headers('x-api-key') key?: string): PartnerInfo {
    const cls = this.open(c, key);
    return {
      name: NAMES[cls],
      class: cls,
      version: '1',
      environment: 'sandbox',
      support: 'See Contact us in ScarRide',
      cacheSeconds: 60,
    };
  }

  @Post('quotes')
  @HttpCode(200)
  quotes(@Param('class') c: string, @Body() raw: unknown, @Headers('x-api-key') key?: string) {
    this.open(c, key, 'cab');
    const trip = this.body(CabQuoteRequestSchema, raw);
    this.served(trip.from, trip.to);
    return {
      quotes: this.cabs.now(trip).map((q) => {
        const { low, high } = q.fare.value ?? { low: 0, high: 0 };
        return {
          ...this.keep('cab', high),
          service: q.id,
          name: q.provider.name,
          kind: q.kind,
          fare: { low, high, currency: 'INR' as const },
          pickupMin: q.pickupMin.value,
          availability: q.availability.value,
          ...(q.surge?.value ? { surge: q.surge.value } : {}),
        };
      }),
    };
  }

  @Post('offers')
  @HttpCode(200)
  offer(@Param('class') c: string, @Body() raw: unknown, @Headers('x-api-key') key?: string) {
    this.open(c, key, 'ticketing');
    const t = this.body(TicketRequestSchema, raw);
    this.served(t.from, t.to);
    const amount = demoFare(haversine(t.from, t.to) * 1.2) * t.count;
    return {
      offers: [
        {
          ...this.keep('ticketing', amount),
          title: 'Demo single journey',
          price: { amount, currency: 'INR' as const },
          count: t.count,
        },
      ],
    };
  }

  private buy(cls: PartnerClass, offerId: string, idem: string | undefined, res: FastifyReply) {
    if (!idem) return fail(400, 'no-idempotency-key', 'Send an Idempotency-Key');
    const before = this.orders.get(this.once.get(`${cls}|${idem}`) ?? '');
    if (before) {
      void res.status(200);
      return before;
    }
    const offer = this.offers.get(offerId);
    if (offer?.cls !== cls) return fail(404, 'unknown-offer', 'Ask for a price first');
    if (offer.expires < Date.now()) return fail(410, 'expired', 'This price is no longer valid');
    const id = `SANDBOX-${randomUUID().slice(0, 8).toUpperCase()}`;
    const order: PartnerOrder = {
      id,
      status: 'active',
      total: { amount: offer.price, currency: 'INR' },
      cancelFee: { amount: 0, currency: 'INR' },
      code: `SCARRIDE-DEMO:${id}:DEMO TICKET, NOT VALID FOR TRAVEL`,
      validTo: new Date(Date.now() + 4 * 3_600_000).toISOString(),
    };
    if (this.orders.size >= MAX_OPEN) {
      this.orders.clear();
      this.once.clear();
    }
    this.orders.set(id, order);
    this.once.set(`${cls}|${idem}`, id);
    void res.status(201);
    return order;
  }

  @Post('bookings')
  book(
    @Param('class') c: string,
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: FastifyReply,
    @Headers('x-api-key') key?: string,
    @Headers('idempotency-key') idem?: string,
  ) {
    const cls = this.open(c, key, 'cab');
    return this.buy(cls, this.body(z.object({ quoteId: z.string() }), raw).quoteId, idem, res);
  }
  @Post('tickets')
  ticket(
    @Param('class') c: string,
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: FastifyReply,
    @Headers('x-api-key') key?: string,
    @Headers('idempotency-key') idem?: string,
  ) {
    const cls = this.open(c, key, 'ticketing');
    return this.buy(cls, this.body(z.object({ offerId: z.string() }), raw).offerId, idem, res);
  }

  @Get(':kind/:id')
  look(
    @Param('class') c: string,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Headers('x-api-key') key?: string,
  ): PartnerOrder {
    this.open(c, key, kind === 'bookings' ? 'cab' : 'ticketing');
    return this.orders.get(id) ?? fail(404, 'unknown-order', 'No such order');
  }

  @Post(':kind/:id/cancel')
  @HttpCode(200)
  cancel(
    @Param('class') c: string,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Headers('x-api-key') key?: string,
  ): PartnerOrder {
    const done: PartnerOrder = {
      ...this.look(c, kind, id, key),
      status: 'cancelled',
      cancelFee: null,
    };
    delete done.code;
    this.orders.set(id, done);
    return done;
  }

  @Get('stations')
  stations(@Param('class') c: string, @Headers('x-api-key') key?: string) {
    this.open(c, key, 'rail');
    return { stations: this.rail.stations() };
  }

  @Post('trains')
  @HttpCode(200)
  async trains(
    @Param('class') c: string,
    @Body() raw: unknown,
    @Headers('x-api-key') key?: string,
  ) {
    this.open(c, key, 'rail');
    const found = await this.rail.trains(this.body(RailBody, raw));
    return {
      asOf: new Date().toISOString(),
      trains: found.map((t) => ({
        number: t.number,
        name: t.name,
        from: {
          code: t.from.code,
          name: t.from.name,
          at: t.departAt.value,
          platform: t.from.platform.value,
        },
        to: {
          code: t.to.code,
          name: t.to.name,
          at: t.arriveAt.value,
          platform: null,
        },
        classes: t.classes.map((k) => ({
          code: k.code,
          fare: k.fare.value,
          ...seatsOf(k.seats.value),
        })),
      })),
    };
  }
}
