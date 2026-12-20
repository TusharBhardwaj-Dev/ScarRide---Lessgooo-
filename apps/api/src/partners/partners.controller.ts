import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import type { AccuracyCheck, Runtime } from '@scarride/config';
import { PARTNER_CLASSES, runConformance, type Report } from '@scarride/provider-contract';
import { requireAdmin } from '../admin.js';
import { ADMIN } from '../admin/admin.controller.js';
import type { AdminService } from '../admin/admin.service.js';
import { API_ENV } from '../maps/maps.controller.js';
import { ORGS } from '../orgs/org.controller.js';
import type { OrgService } from '../orgs/org.service.js';
import { RUNTIME } from '../runtime.js';
import type { EngineHealth } from '../health.js';
import { ERROR_KINDS, ERROR_PAGES, type UsageMeter } from '../usage.js';
import { SANDBOX_KEY } from './sandbox.js';

export const USAGE = Symbol('USAGE');
export const ACCURACY = Symbol('ACCURACY');
export const HEALTH = Symbol('HEALTH');
const ClientErrorSchema = z.object({ kind: z.enum(ERROR_KINDS), page: z.enum(ERROR_PAGES) });
const KEEP_MS = 60_000;

/**
 * The portal's conformance runner. It only ever tests our own sandbox: a public page that calls
 * any address a visitor types would let them reach machines behind our firewall. Partners test
 * their own service with the command-line runner.
 */
@Controller('v1')
export class PartnersController {
  private readonly last = new Map<string, { at: number; report: Promise<Report> }>();

  constructor(
    @Inject(API_ENV) private readonly env: Record<string, string | undefined>,
    @Inject(RUNTIME) private readonly runtime: Runtime,
    @Inject(ADMIN) private readonly admin: AdminService,
    @Inject(ORGS) private readonly orgs: OrgService,
    @Inject(USAGE) private readonly usage: UsageMeter,
    @Inject(HEALTH) private readonly health: EngineHealth,
    @Inject(ACCURACY) private readonly accuracy: AccuracyCheck[],
  ) {}

  @Get('partners/conformance/:class')
  conformance(@Param('class') c: string): Promise<Report> {
    const cls = PARTNER_CLASSES.find((x) => x === c);
    if (!cls || this.runtime.deployEnv === 'production') throw new NotFoundException();
    const kept = this.last.get(cls);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.report;
    const port = this.env.PORT ?? '4000';
    const report = runConformance(cls, {
      baseUrl: `http://127.0.0.1:${port}/partner-sandbox/${cls}`,
      key: SANDBOX_KEY,
    });
    this.last.set(cls, { at: Date.now(), report });
    return report;
  }

  /** What has been measured, and what has not (config/accuracy.yaml). */
  @Get('partners/accuracy')
  measured() {
    return { checks: this.accuracy };
  }

  @Get('admin/usage')
  counts(@Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    return { appMode: this.runtime.appMode, ...this.usage.report() };
  }

  @Get('admin/health')
  async engines(@Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    return { engines: await this.health.check() };
  }

  /** A page broke in a visitor's browser. Two words from fixed lists, so nothing can slip in. */
  @Post('client-errors')
  @HttpCode(204)
  clientError(@Body() raw: unknown) {
    const given = ClientErrorSchema.safeParse(raw);
    if (!given.success) throw new BadRequestException();
    this.usage.clientError(`${given.data.kind} on ${given.data.page}`);
  }

  /** Puts the shared parts of the demonstration back as they were. */
  @Post('demo/reset')
  @HttpCode(200)
  reset() {
    if (this.runtime.appMode !== 'demo') throw new NotFoundException();
    this.orgs.resetDemo();
    return { open: this.admin.open };
  }
}
