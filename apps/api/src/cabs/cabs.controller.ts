import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { RoutingError, type LngLat } from '@scarride/geo-core';
import { TicketError, type TicketService } from '../tickets/ticket.service.js';
import type { CabService } from './cab.service.js';

export const CABS = Symbol('CABS');
export const TICKETS = Symbol('TICKETS');

const Point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const Distance = z.number().int().min(0).max(2_000_000);
const Duration = z.number().int().min(0).max(172_800);
const When = z.iso.datetime({ offset: true });
const QuoteBody = z.strictObject({
  sessionId: z.uuid(),
  from: Point,
  to: Point,
  /** Of the road route the rider is looking at. */
  distanceM: Distance,
  durationSec: Duration,
  at: When,
});
const Place = z.strictObject({ name: z.string().trim().min(1).max(120), at: Point });
const OfferBody = z.strictObject({
  sessionId: z.uuid(),
  kind: z.enum(['metro', 'cab']),
  from: Place,
  to: Place,
  /** Length of each metro ride; one number for a cab. */
  ridesM: z.array(Distance).min(1).max(6),
  durationSec: Duration.default(0),
  at: When,
  count: z.number().int().min(1).max(6).default(1),
  companyId: z.string().max(60).optional(),
});
const ConfirmBody = z.strictObject({ offerId: z.uuid() });
const TicketId = z.string().regex(/^DEMO-[0-9A-F]{8}$/);

const ROUTING: Partial<Record<RoutingError['code'], number>> = {
  'session-expired': 409,
  'outside-region': 422,
};
const TICKET: Record<TicketError['code'], number> = {
  unavailable: 409,
  gone: 410,
  refused: 422,
  'network-down': 503,
};

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

@Controller()
export class CabsController {
  constructor(
    @Inject(CABS) private readonly cabs: CabService,
    @Inject(TICKETS) private readonly tickets: TicketService,
  ) {}

  @Post('v1/cabs/quotes')
  @HttpCode(200)
  quotes(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const { sessionId, from, to, ...b } = parse(QuoteBody, raw);
    return this.answer(req, () =>
      this.cabs.quotes(sessionId, { ...b, from: from as LngLat, to: to as LngLat }),
    );
  }

  @Post('v1/tickets/offer')
  @HttpCode(200)
  offer(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const { sessionId, ridesM, from, to, ...b } = parse(OfferBody, raw);
    return this.answer(req, () =>
      this.tickets.offer(
        this.cabs.region(sessionId).id,
        {
          ...b,
          distanceM: ridesM.reduce((a, x) => a + x, 0),
          from: { name: from.name, at: from.at as LngLat },
          to: { name: to.name, at: to.at as LngLat },
        },
        ridesM,
        this.cabs.cityOf(sessionId, from.at as LngLat),
      ),
    );
  }

  @Post('v1/tickets/confirm')
  @HttpCode(200)
  confirm(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const { offerId } = parse(ConfirmBody, raw);
    return this.answer(req, () => this.tickets.confirm(offerId));
  }

  @Post('v1/tickets/:id/status')
  @HttpCode(200)
  status(@Param('id') id: string, @Req() req: FastifyRequest) {
    const ticket = parse(TicketId, id);
    return this.answer(req, () => this.tickets.follow(ticket, 'status'));
  }

  @Post('v1/tickets/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id') id: string, @Req() req: FastifyRequest) {
    const ticket = parse(TicketId, id);
    return this.answer(req, () => this.tickets.follow(ticket, 'cancel'));
  }

  private async answer<T>(req: FastifyRequest, fn: () => Promise<T>): Promise<T> {
    if (!this.cabs.allow(req.ip))
      throw new HttpException(
        { code: 'rate-limited', message: 'Too many requests, try again in a minute' },
        429,
      );
    try {
      return await fn();
    } catch (err) {
      if (err instanceof RoutingError)
        throw new HttpException({ code: err.code, message: err.message }, ROUTING[err.code] ?? 503);
      if (err instanceof TicketError)
        throw new HttpException({ code: err.code, message: err.message }, TICKET[err.code]);
      throw err;
    }
  }
}
