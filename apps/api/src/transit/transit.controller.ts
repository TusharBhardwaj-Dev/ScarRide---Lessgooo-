import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import type { Region } from '@scarride/config';
import { Replay } from '../replay.js';
import { PopularRoutes } from './popular.js';
import { feedsFor, TransitService } from './transit.service.js';

export const TRANSIT = Symbol('TRANSIT');
export const REGIONS = Symbol('REGIONS');
export const POPULAR = Symbol('POPULAR');

const Point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const Time = z.discriminatedUnion('type', [
  z.object({ type: z.literal('now') }),
  z.object({ type: z.literal('depart'), at: z.iso.datetime({ offset: true }) }),
  z.object({ type: z.literal('arrive'), at: z.iso.datetime({ offset: true }) }),
]);
const PlanBody = z.object({
  sessionId: z.uuid(),
  from: Point,
  to: Point,
  time: Time.default({ type: 'now' }),
  modes: z
    .array(z.enum(TRANSIT_MODES))
    .min(1)
    .default([...TRANSIT_MODES]),
  /** Use station entrances with a lift. */
  lift: z.boolean().default(false),
  replay: Replay,
});

const STATUS: Record<RoutingError['code'], number> = {
  'no-route': 422,
  'outside-region': 422,
  'too-many-stops': 400,
  'provider-down': 503,
  'profile-unavailable': 409,
  'session-expired': 409,
};

@Controller()
export class TransitController {
  constructor(
    @Inject(TRANSIT) private readonly transit: TransitService,
    @Inject(POPULAR) private readonly popularRoutes: PopularRoutes,
    @Inject(REGIONS) private readonly regions: Region[],
  ) {}

  @Post('v1/transit/plan')
  @HttpCode(200)
  async plan(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const r = PlanBody.safeParse(raw ?? {});
    if (!r.success)
      throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    if (!this.transit.allow(req.ip))
      throw new HttpException(
        { code: 'rate-limited', message: 'Too many route requests, try again in a minute' },
        429,
      );
    try {
      return await this.transit.plan(r.data.sessionId, {
        from: r.data.from as LngLat,
        to: r.data.to as LngLat,
        time: r.data.time,
        modes: r.data.modes,
        lift: r.data.lift,
        replay: r.data.replay,
      });
    } catch (err) {
      if (err instanceof RoutingError)
        throw new HttpException({ code: err.code, message: err.message }, STATUS[err.code]);
      throw err;
    }
  }

  /** Station guides (Phase 5): official platforms and entrances, for regions that have them. */
  @Get('v1/transit/stations')
  stations() {
    return {
      regions: this.regions.flatMap((r) => {
        const g = this.transit.stationGuides(r.id);
        if (!g) return [];
        const { source, attribution, feedDate } = g;
        // Stop ids are for matching trips; riders only need the platform numbers by direction.
        const list = g.stations.map(({ id, name, location, lines, entrances }) => ({
          id,
          name,
          location,
          lines,
          entrances,
        }));
        return [{ id: r.id, name: r.name, source, attribution, feedDate, stations: list }];
      }),
    };
  }

  /** Trips with a page of their own (config/popular-routes.yaml). */
  @Get('v1/popular-routes')
  popular() {
    return {
      routes: this.popularRoutes
        .list()
        .map(({ id, region, from, to }) => ({ id, region, from, to })),
    };
  }

  @Get('v1/popular-routes/:region/:id')
  async popularTrip(@Param('region') region: string, @Param('id') id: string) {
    const found = await this.popularRoutes.plan(region, id);
    if (!found) throw new NotFoundException();
    return found;
  }

  /** Timetables a phone may save for use without a connection (R9), where the licence allows it. */
  @Get('v1/transit/timetables')
  timetables() {
    return {
      regions: this.regions.flatMap((r) => {
        const t = this.transit.timetable(r.id);
        return t ? [{ id: r.id, ...t }] : [];
      }),
    };
  }

  /** Public coverage list for the Coverage and Trust pages (R19). */
  @Get('v1/transit/coverage')
  coverage() {
    return {
      regions: this.regions.map((r) => {
        const s = this.transit.status(r.id);
        return {
          id: r.id,
          name: r.name,
          state: r.state,
          mode: s.mode,
          coverage: s.coverage,
          feeds: feedsFor(s.manifest, r.id).map((f) => ({
            id: f.id,
            mode: f.mode,
            publisher: f.publisher,
            url: f.url,
            licence: f.licence,
            attribution: f.attribution,
            feedDate: f.feedDate,
            fetchedOn: f.fetchedOn,
            serviceTo: f.serviceTo,
            routes: f.routes,
            stops: f.stops,
            /** Stops in this city, when the timetable covers several. */
            ...(f.cities ? { stopsHere: f.cities[r.id] ?? 0 } : {}),
            fares: f.fares,
            quality: f.quality,
            validator: { errors: f.validator.errors, warnings: f.validator.warnings },
            status: f.status,
            changes: f.changes,
            notes: f.notes,
          })),
        };
      }),
    };
  }
}
