import {
  BadRequestException,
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
import { RoutingError, TRANSIT_MODES, type LngLat } from '@scarride/geo-core';
import { requireAdmin } from '../admin.js';
import { ADMIN } from '../admin/admin.controller.js';
import type { AdminService } from '../admin/admin.service.js';
import { API_ENV } from '../maps/maps.controller.js';
import { Replay } from '../replay.js';
import { HAZARDS, type AlertService } from './alerts.service.js';
import type { MeetService } from './meet.service.js';

export const ALERTS = Symbol('ALERTS');
export const MEET = Symbol('MEET');

const Point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const Region = z.string().min(1).max(64);
const At = z.iso.datetime({ offset: true });
const ListBody = z.strictObject({
  region: Region,
  at: At.optional(),
  replay: Replay,
  from: Point.optional(),
  to: Point.optional(),
});
const ReportBody = z.strictObject({ region: Region, kind: z.enum(HAZARDS), at: Point });
const MeetBody = z.strictObject({
  sessionId: z.uuid(),
  origins: z.array(Point).min(2).max(4),
  at: At,
  modes: z
    .array(z.enum(TRANSIT_MODES))
    .min(1)
    .default([...TRANSIT_MODES]),
  replay: Replay,
});

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

const tooMany = () =>
  new HttpException(
    { code: 'rate-limited', message: 'Too many requests, try again in a few minutes' },
    429,
  );

@Controller()
export class AlertsController {
  constructor(
    @Inject(ALERTS) private readonly alerts: AlertService,
    @Inject(MEET) private readonly meet: MeetService,
    @Inject(API_ENV) private readonly env: Record<string, string | undefined>,
    @Inject(ADMIN) private readonly admin: AdminService,
  ) {}

  @Post('v1/alerts')
  @HttpCode(200)
  async list(@Body() raw: unknown) {
    const b = parse(ListBody, raw);
    const found = await this.alerts.list(
      b.region,
      b.at ? Date.parse(b.at) : Date.now(),
      b.replay,
      b.from && b.to ? { from: b.from as LngLat, to: b.to as LngLat } : undefined,
    );
    if (!found) throw new NotFoundException('Unknown city');
    return found;
  }

  @Get('v1/demo/scenarios')
  scenarios() {
    const s = this.alerts.scenarios();
    if (!s) throw new NotFoundException();
    return s;
  }

  @Post('v1/hazards')
  @HttpCode(202)
  report(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const b = parse(ReportBody, raw);
    const done = this.alerts.report(req.ip, {
      regionId: b.region,
      kind: b.kind,
      at: b.at as LngLat,
    });
    if (done === 'too-many') throw tooMany();
    if (done === 'outside')
      throw new HttpException({ code: 'outside-region', message: 'Not in this city' }, 422);
    return { state: 'waiting' };
  }

  @Get('v1/admin/hazards')
  queue(@Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    return this.alerts.queue();
  }

  @Post('v1/admin/hazards/:id')
  @HttpCode(200)
  decide(@Param('id') id: string, @Body() raw: unknown, @Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    const { show } = parse(z.strictObject({ show: z.boolean() }), raw);
    if (!this.alerts.decide(id, show)) throw new NotFoundException();
    this.admin.record('hazard', `report ${id} ${show ? 'shown' : 'not shown'}`, '');
    return this.alerts.queue();
  }

  @Post('v1/meet')
  @HttpCode(200)
  async meeting(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const { origins, ...b } = parse(MeetBody, raw);
    if (!this.meet.allow(req.ip)) throw tooMany();
    try {
      return await this.meet.find(b.sessionId, { ...b, origins: origins as LngLat[] });
    } catch (err) {
      if (err instanceof RoutingError)
        throw new HttpException(
          { code: err.code, message: err.message },
          err.code === 'session-expired' ? 409 : err.code === 'outside-region' ? 422 : 503,
        );
      throw err;
    }
  }
}
