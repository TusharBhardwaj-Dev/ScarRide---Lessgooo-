import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createApp } from './bootstrap.js';

describe('API in live mode', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await createApp({ APP_MODE: 'live', DEPLOY_ENV: 'test', NODE_ENV: 'test' });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());

  it('GET /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('GET /v1/meta never reports a demo capability in live mode', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/meta' });
    const body = res.json() as { appMode: string; capabilities: Record<string, { mode: string }> };
    expect(body.appMode).toBe('live');
    const modes = Object.values(body.capabilities).map((c) => c.mode);
    expect(modes).not.toContain('demo');
    expect(body.capabilities.cabQuotes).toEqual({ mode: 'off', downgradedFrom: 'demo' });
  });
});

describe('API in demo mode', () => {
  it('reports demo capabilities on a demo deployment', async () => {
    const app = await createApp({ APP_MODE: 'demo', DEPLOY_ENV: 'demo', NODE_ENV: 'test' });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const res = await app.inject({ method: 'GET', url: '/v1/meta' });
    expect(
      (res.json() as { capabilities: Record<string, { mode: string }> }).capabilities.cabQuotes
        ?.mode,
    ).toBe('demo');
    await app.close();
  });

  it('refuses to start with demo mode in production', async () => {
    await expect(
      createApp({ APP_MODE: 'demo', DEPLOY_ENV: 'production', NODE_ENV: 'test' }),
    ).rejects.toThrow(/Refusing to start/);
  });
});
