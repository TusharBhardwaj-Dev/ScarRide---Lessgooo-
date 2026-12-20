import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { RoutingError, TRANSIT_MODES, type LngLat } from '@scarride/geo-core';
import { Replay } from '../replay.js';
import type { RailService } from './rail.service.js';

export const RAIL = Symbol('RAIL');

const Point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const Code = z.string().regex(/^[A-Z-]{1,8}$/);
const TrainsBody = z.strictObject({ from: Code, to: Code, date: z.iso.date() });
const ParkBody = z.strictObject({
  sessionId: z.uuid(),
  from: Point,
  to: Point,
  at: z.iso.datetime({ offset: true }),
  mode: z.enum(['car', 'two-wheeler']).default('car'),
  replay: Replay,
  modes: z
    .array(z.enum(TRANSIT_MODES))
    .min(1)
    .default([...TRANSIT_MODES]),
});

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

@Controller()
export class RailController {
  constructor(@Inject(RAIL) private readonly rail: RailService) {}

  @Get('v1/rail/stations')
  stations(@Query('region') region?: string) {
    const found = region ? this.rail.stations(region) : null;
    if (!found) throw new NotFoundException('No railway stations for this city');
    return found;
  }

  /** Which stations trains can be searched between; empty when there is no timetable. */
  @Get('v1/rail/trains')
  network() {
    return this.rail.trains();
  }

  @Post('v1/rail/trains')
  @HttpCode(200)
  trains(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const q = parse(TrainsBody, raw);
    this.limit(req);
    return this.rail.trains(q);
  }

  @Post('v1/transit/park-ride')
  @HttpCode(200)
  async parkRide(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const { sessionId, from, to, ...b } = parse(ParkBody, raw);
    this.limit(req);
    try {
      return await this.rail.parkRide(sessionId, { ...b, from: from as LngLat, to: to as LngLat });
    } catch (err) {
      if (err instanceof RoutingError)
        throw new HttpException(
          { code: err.code, message: err.message },
          err.code === 'session-expired' ? 409 : 503,
        );
      throw err;
    }
  }

  private limit(req: FastifyRequest) {
    if (!this.rail.allow(req.ip))
      throw new HttpException(
        { code: 'rate-limited', message: 'Too many requests, try again in a minute' },
        429,
      );
  }
}
