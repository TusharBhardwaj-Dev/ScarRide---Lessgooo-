import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CAPABILITIES } from '@scarride/config';
import { requireAdmin } from '../admin.js';
import { API_ENV } from '../maps/maps.controller.js';
import { AdminError, type AdminService } from './admin.service.js';

export const ADMIN = Symbol('ADMIN');

/** Every change says why; the reason goes into the audit log. */
const Reason = z.string().trim().min(5).max(300);
const FlagBody = z.strictObject({
  capability: z.enum(CAPABILITIES),
  region: z.string().max(64).nullable(),
  /** Null goes back to what the file says. */
  mode: z.enum(['live', 'demo', 'off']).nullable(),
  reason: Reason,
});
const DemoBody = z.strictObject({ open: z.boolean(), reason: Reason });

export function parseBody<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (!r.success)
    throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return r.data;
}

@Controller('v1/admin')
export class AdminController {
  constructor(
    @Inject(ADMIN) private readonly admin: AdminService,
    @Inject(API_ENV) private readonly env: Record<string, string | undefined>,
  ) {}

  private change(run: () => void) {
    try {
      run();
    } catch (err) {
      if (err instanceof AdminError)
        throw new HttpException({ code: err.code, message: err.message }, 409);
      throw err;
    }
    return this.admin.snapshot();
  }

  @Get('console')
  console(@Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    return this.admin.snapshot();
  }

  @Post('flags')
  @HttpCode(200)
  flag(@Body() raw: unknown, @Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    const { reason, ...c } = parseBody(FlagBody, raw);
    return this.change(() => {
      this.admin.setFlag(c, reason);
    });
  }

  @Post('demo')
  @HttpCode(200)
  demo(@Body() raw: unknown, @Headers('x-admin-token') token?: string) {
    requireAdmin(this.env, token);
    const { open, reason } = parseBody(DemoBody, raw);
    return this.change(() => {
      this.admin.setDemo(open, reason);
    });
  }
}
