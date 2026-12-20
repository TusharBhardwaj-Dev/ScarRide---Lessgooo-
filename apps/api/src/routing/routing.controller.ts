import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ROAD_MODES, RoutingError, type LngLat } from '@scarride/geo-core';
import { Replay } from '../replay.js';
import { RoutingService } from './routing.service.js';

export const ROUTING = Symbol('ROUTING');

const Point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const Lang = z.enum(['en', 'hi']).default('en');
const SearchBody = z.object({
  sessionId: z.uuid(),
  q: z.string().trim().min(2).max(120),
  near: Point.optional(),
  sessionToken: z.string().min(8).max(64),
  lang: Lang,
});
const DetailsBody = z.object({
  sessionId: z.uuid(),
  id: z.string().min(1).max(300),
  sessionToken: z.string().min(8).max(64),
  lang: Lang,
});
const ReverseBody = z.object({ sessionId: z.uuid(), at: Point, lang: Lang });
const Time = z.discriminatedUnion('type', [
  z.object({ type: z.literal('now') }),
  z.object({ type: z.literal('depart'), at: z.iso.datetime({ offset: true }) }),
  z.object({ type: z.literal('arrive'), at: z.iso.datetime({ offset: true }) }),
]);
const RoutesBody = z.object({
  sessionId: z.uuid(),
  stops: z.array(Point).min(2).max(5),
  mode: z.enum(ROAD_MODES).default('car'),
  time: Time.default({ type: 'now' }),
  avoidTolls: z.boolean().default(false),
  lang: Lang,
  replay: Replay,
});

function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

const STATUS: Record<RoutingError['code'], number> = {
  'no-route': 422,
  'outside-region': 422,
  'too-many-stops': 400,
  'provider-down': 503,
  'profile-unavailable': 409,
  'session-expired': 409,
};

/** Errors carry a stable code so the page can show an honest message (and switch maps on 409). */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof RoutingError) {
      throw new HttpException({ code: err.code, message: err.message }, STATUS[err.code]);
    }
    throw err;
  }
}

@Controller()
export class RoutingController {
  constructor(@Inject(ROUTING) private readonly routing: RoutingService) {}

  private limitSearch(req: FastifyRequest) {
    if (!this.routing.allowSearch(req.ip))
      throw new HttpException(
        { code: 'rate-limited', message: 'Too many searches, try again in a minute' },
        429,
      );
  }

  @Post('v1/places/search')
  @HttpCode(200)
  search(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const b = parse(SearchBody, raw);
    this.limitSearch(req);
    return guard(() =>
      this.routing.search(b.sessionId, b.q, {
        lang: b.lang,
        near: b.near as LngLat | undefined,
        sessionToken: b.sessionToken,
      }),
    );
  }

  @Post('v1/places/details')
  @HttpCode(200)
  details(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const b = parse(DetailsBody, raw);
    this.limitSearch(req);
    return guard(() =>
      this.routing.details(b.sessionId, b.id, { lang: b.lang, sessionToken: b.sessionToken }),
    );
  }

  @Post('v1/places/reverse')
  @HttpCode(200)
  reverse(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const b = parse(ReverseBody, raw);
    this.limitSearch(req);
    return guard(() => this.routing.reverse(b.sessionId, b.at as LngLat, b.lang));
  }

  @Post('v1/routes')
  @HttpCode(200)
  routes(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const b = parse(RoutesBody, raw);
    if (!this.routing.allowRoute(req.ip))
      throw new HttpException(
        { code: 'rate-limited', message: 'Too many route requests, try again in a minute' },
        429,
      );
    return guard(() =>
      this.routing.routes(b.sessionId, {
        stops: b.stops as LngLat[],
        mode: b.mode,
        time: b.time,
        avoidTolls: b.avoidTolls,
        lang: b.lang,
      }),
    );
  }
}
