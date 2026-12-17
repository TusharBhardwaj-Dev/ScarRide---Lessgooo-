import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadFlags, resolveRuntime } from '@scarride/config';
import { AppModule } from './app.module.js';

/**
 * Builds the API. Runtime settings are validated first, so the process refuses
 * to start with APP_MODE=demo on staging or production (ADR-004 §2).
 */
export async function createApp(
  env: Record<string, string | undefined> = process.env,
): Promise<NestFastifyApplication> {
  const runtime = resolveRuntime(env);
  const flags = loadFlags();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(runtime, flags),
    new FastifyAdapter(),
    {
      logger: env.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'],
    },
  );
  return app;
}
