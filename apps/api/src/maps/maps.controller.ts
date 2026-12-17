import { timingSafeEqual } from 'node:crypto';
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
import { MAP_PROFILES, type MapProfile } from '@scarride/geo-core';
import { MapPlatformService } from './map-platform.service.js';

export const MAP_PLATFORM = Symbol('MAP_PLATFORM');
export const API_ENV = Symbol('API_ENV');

const Profile = z.enum(MAP_PROFILES);
const SessionBody = z.object({
  region: z.string().max(64).optional(),
  exclude: z.array(Profile).max(3).default([]),
  preview: z.boolean().default(false),
});
const HealthBody = z.object({
  sessionId: z.uuid(),
  ok: z.boolean(),
  reason: z
    .enum(['script-load', 'auth', 'style', 'tiles', 'webgl', 'timeout', 'unknown'])
    .optional(),
});
const ResetBody = z.object({
  caps: z.record(z.string(), z.record(z.string(), z.number().int().min(0))).optional(),
});
const ToggleBody = z.object({ enabled: z.boolean() });

function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

@Controller()
export class MapsController {
  constructor(
    @Inject(MAP_PLATFORM) private readonly maps: MapPlatformService,
    @Inject(API_ENV) private readonly env: Record<string, string | undefined>,
  ) {}

  private publicBase(req: FastifyRequest): string {
    return (this.env.API_PUBLIC_URL ?? `${req.protocol}://${req.host}`).replace(/\/$/, '');
  }

  @Get('v1/regions')
  regions() {
    return this.maps.publicRegions();
  }

  /** Which map profile this visitor should use, with what it needs to load. */
  @Post('v1/map/session')
  @HttpCode(200)
  session(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const body = parse(SessionBody, raw);
    if (!this.maps.allowSession(req.ip))
      throw new HttpException('Too many map requests, try again in a minute', 429);
    const result = this.maps.openSession(body.region, body.exclude, body.preview, req.ip);
    if (!result) throw new NotFoundException(`Unknown region "${body.region}"`);
    const { region, profile } = result;
    const base = this.publicBase(req);
    let config: Record<string, unknown> | null = null;
    if (profile === 'O') {
      config = {
        basemapUrl: `${base}/packs/${region.pack.basemap}`,
        glyphsUrl: `${base}/packs/_assets/fonts/{fontstack}/{range}.pbf`,
        spriteBaseUrl: `${base}/packs/_assets/sprites/v4`,
        attribution: '© OpenStreetMap contributors · Protomaps',
        packVersion: region.pack.version,
      };
    } else if (profile === 'G' && !body.preview) {
      config = {
        apiKey: this.env.GOOGLE_MAPS_BROWSER_KEY,
        scriptUrl: this.env.GOOGLE_MAPS_SCRIPT_URL ?? 'https://maps.googleapis.com/maps/api/js',
        // India-specific borders and labels (ADR-002 §7; to be verified in the boundary review).
        region: 'IN',
      };
    }
    return {
      sessionId: result.sessionId,
      preview: body.preview,
      profile,
      alternate: result.alternate,
      skipped: result.skipped,
      region: {
        id: region.id,
        name: region.name,
        center: region.center,
        zoom: region.zoom,
        minZoom: region.minZoom,
        bbox: region.bbox,
      },
      config,
    };
  }

  @Post('v1/map/health')
  @HttpCode(202)
  health(@Body() raw: unknown, @Req() req: FastifyRequest) {
    const body = parse(HealthBody, raw);
    // Over the limit, reports are dropped (still 202): they are fire-and-forget hints.
    return { result: this.maps.reportHealth(body.sessionId, body.ok, body.reason, req.ip) };
  }

  // --- Admin (token-protected; hidden with 404 when no token is configured) ---

  private requireAdmin(token: string | undefined) {
    const expected = this.env.ADMIN_TOKEN;
    if (!expected || !token) throw new NotFoundException();
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new NotFoundException();
  }

  @Get('v1/admin/maps')
  adminMaps(@Headers('x-admin-token') token?: string) {
    this.requireAdmin(token);
    return this.maps.snapshot();
  }

  @Post('v1/admin/maps/profiles/:profile')
  @HttpCode(200)
  toggle(
    @Param('profile') profile: string,
    @Body() raw: unknown,
    @Headers('x-admin-token') token?: string,
  ) {
    this.requireAdmin(token);
    const p = parse(Profile, profile) as MapProfile;
    const { enabled } = parse(ToggleBody, raw);
    this.maps.setEnabled(p, enabled, 'admin');
    return this.maps.snapshot();
  }

  @Post('v1/admin/maps/reset')
  @HttpCode(200)
  reset(@Body() raw: unknown, @Headers('x-admin-token') token?: string) {
    this.requireAdmin(token);
    if (this.env.DEPLOY_ENV !== 'test' && this.env.DEPLOY_ENV !== 'dev')
      throw new NotFoundException();
    const { caps } = parse(ResetBody, raw ?? {});
    this.maps.reset(caps);
    return this.maps.snapshot();
  }
}
