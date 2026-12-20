import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { RoutingError } from '@scarride/geo-core';
import { RateLimiter } from '@scarride/map-platform';
import { ADMIN, parseBody } from '../admin/admin.controller.js';
import type { AdminService } from '../admin/admin.service.js';
import { requireAdmin } from '../admin.js';
import { API_ENV } from '../maps/maps.controller.js';
import type { OrgService } from './org.service.js';

export const ORGS = Symbol('ORGS');

const Point = z.tuple([z.number().min(60).max(100), z.number().min(5).max(38)]);
const Name = z.string().trim().min(1).max(80);
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Id = z.string().regex(/^[a-z0-9-]{1,40}$/);
const Place = z.strictObject({ name: Name, at: Point });
const Shift = z.strictObject({
  id: Id,
  name: Name,
  start: Clock,
  end: Clock,
  people: z.number().int().min(0).max(100_000),
});
const Trip = z.strictObject({
  direction: z.enum(['to', 'from']),
  times: z.array(Clock).min(2).max(25),
});
const Shuttle = z.strictObject({
  id: Id,
  name: Name,
  seats: z.number().int().min(1).max(200),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  stops: z.array(Place).min(2).max(25),
  trips: z.array(Trip).max(60),
});
const ScheduleBody = z.strictObject({
  gate: Place,
  shifts: z.array(Shift).max(20),
  shuttles: z.array(Shuttle).max(40),
});
const CommuteBody = z.strictObject({
  sessionId: z.uuid(),
  home: Point,
  shiftId: Id,
  direction: z.enum(['to', 'from']),
  date: z.iso.date(),
});
const CreateBody = z.strictObject({ name: Name, region: z.string().max(64), gate: Place });

@Controller('v1')
export class OrgController {
  private readonly limiter = new RateLimiter(60, 60_000);
  /** Ten wrong codes or keys, then a pause: they can't be guessed. */
  private readonly misses = new RateLimiter(10, 10 * 60_000);

  constructor(
    @Inject(ORGS) private readonly orgs: OrgService,
    @Inject(ADMIN) private readonly admin: AdminService,
    @Inject(API_ENV) private readonly env: Record<string, string | undefined>,
  ) {}

  private limit(req: FastifyRequest, limiter = this.limiter) {
    if (!limiter.allow(req.ip, Date.now()))
      throw new HttpException({ code: 'rate-limited', message: 'Try again in a few minutes' }, 429);
  }
  private found<T>(req: FastifyRequest, x: T | null): T {
    if (x !== null) return x;
    this.limit(req, this.misses);
    throw new NotFoundException({ code: 'unknown-org', message: 'Wrong code or key' });
  }

  @Get('orgs/:code')
  view(@Param('code') code: string, @Req() req: FastifyRequest) {
    this.limit(req);
    return this.found(req, this.orgs.view(code.toUpperCase()));
  }

  @Post('orgs/:code/commute')
  @HttpCode(200)
  async commute(@Param('code') code: string, @Body() raw: unknown, @Req() req: FastifyRequest) {
    this.limit(req);
    const { sessionId, ...q } = parseBody(CommuteBody, raw);
    try {
      return this.found(req, await this.orgs.commute(code.toUpperCase(), sessionId, q));
    } catch (err) {
      if (err instanceof RoutingError)
        throw new HttpException(
          { code: err.code, message: err.message },
          err.code === 'session-expired' ? 409 : 422,
        );
      throw err;
    }
  }

  @Get('orgs/:code/dashboard')
  dashboard(
    @Param('code') code: string,
    @Req() req: FastifyRequest,
    @Headers('x-org-key') key?: string,
  ) {
    this.limit(req);
    return this.found(req, this.orgs.dashboard(code.toUpperCase(), key));
  }

  @Post('orgs/:code/schedule')
  @HttpCode(200)
  publish(
    @Param('code') code: string,
    @Body() raw: unknown,
    @Req() req: FastifyRequest,
    @Headers('x-org-key') key?: string,
  ) {
    this.limit(req);
    const id = code.toUpperCase();
    const done = this.found(req, this.orgs.publish(id, key, parseBody(ScheduleBody, raw)));
    if ('problems' in done)
      throw new HttpException(
        { code: 'bad-schedule', message: 'Not published', problems: done.problems },
        422,
      );
    this.admin.record('organization', `${id} published a schedule`, '');
    return done;
  }

  @Get('admin/orgs')
  list(@Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    return this.orgs.list();
  }

  @Post('admin/orgs')
  create(@Body() raw: unknown, @Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    const b = parseBody(CreateBody, raw);
    const made = this.orgs.create(b);
    if (!made)
      throw new HttpException(
        { code: 'outside-region', message: 'The gate is not in this city' },
        422,
      );
    this.admin.record('organization', `${made.code} created: ${b.name}`, '');
    return made;
  }

  @Post('admin/orgs/:code/remove')
  @HttpCode(200)
  remove(@Param('code') code: string, @Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    if (!this.orgs.remove(code)) throw new NotFoundException();
    this.admin.record('organization', `${code} removed`, '');
    return this.orgs.list();
  }
}
