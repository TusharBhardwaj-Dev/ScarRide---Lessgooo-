import 'reflect-metadata';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  findRepoRoot,
  loadBudgets,
  loadFlags,
  loadRegions,
  loadTolls,
  loadTransitManifests,
  resolveRuntime,
} from '@scarride/config';
import type { TransitProvider } from '@scarride/geo-core';
import { AppModule } from './app.module.js';
import { MapPlatformService } from './maps/map-platform.service.js';
import { googleConfig } from './routing/google.js';
import { GoogleRoutesProvider } from './routing/google-routes.js';
import { GooglePlacesProvider, PhotonPlacesProvider } from './routing/places.js';
import { RoutingService } from './routing/routing.service.js';
import { TollService } from './routing/tolls.js';
import { ValhallaRoutingProvider } from './routing/valhalla.js';
import { DemoTransitProvider } from './transit/demo-transit.js';
import { OtpTransitProvider } from './transit/otp.js';
import { sourcesFrom, TransitService } from './transit/transit.service.js';

/** OTP_URLS="in-tg-hyderabad=http://localhost:8081,in-dl-ncr=http://localhost:8080" */
export function parseOtpUrls(raw: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (raw ?? '').split(',')) {
    const [id, url] = part.split('=').map((x) => x.trim());
    if (id && url) out.set(id, url.replace(/\/$/, ''));
  }
  return out;
}

const FIXTURES = fileURLToPath(new URL('../fixtures/', import.meta.url));

/**
 * Builds the API. Runtime settings are validated first, so the process refuses
 * to start with APP_MODE=demo on staging or production (ADR-004 §2).
 */
export async function createApp(
  env: Record<string, string | undefined> = process.env,
): Promise<NestFastifyApplication> {
  const runtime = resolveRuntime(env);
  const root = findRepoRoot();
  const flags = loadFlags(root);
  const { regions, defaultId } = loadRegions(root);
  const packsDir = env.SCARRIDE_PACKS_DIR ?? join(root, 'packs');
  const budgets = loadBudgets(root, env.SCARRIDE_BUDGETS_FILE);
  const maps = new MapPlatformService({
    regions,
    defaultRegionId: defaultId,
    flags,
    budgets,
    packsDir,
    env,
  });
  // Profile O engines run on our own servers (docs/maps/routing-services.md).
  const google = googleConfig(env, runtime.deployEnv);
  const routing = new RoutingService({
    maps,
    budgets,
    tolls: new TollService(loadTolls(root)),
    routers: {
      O: new ValhallaRoutingProvider(env.VALHALLA_URL ?? 'http://localhost:8002'),
      ...(google ? { G: new GoogleRoutesProvider(google) } : {}),
    },
    places: {
      O: new PhotonPlacesProvider(env.PHOTON_URL ?? 'http://localhost:2322'),
      ...(google ? { G: new GooglePlacesProvider(google) } : {}),
    },
  });

  // Public transport: a live engine only where the pack has official timetables and a URL.
  const manifests = loadTransitManifests(regions, packsDir);
  const live = new Map<string, TransitProvider>();
  for (const [id, url] of parseOtpUrls(env.OTP_URLS)) {
    const m = manifests.get(id);
    if (!m) continue;
    live.set(
      id,
      new OtpTransitProvider({
        url,
        sources: sourcesFrom(m),
        faresInFeed: Object.fromEntries(m.feeds.map((f) => [f.id, f.fares === 'in feed'])),
      }),
    );
  }
  const transit = new TransitService({
    maps,
    flags,
    appMode: runtime.appMode,
    budgets,
    live,
    manifests,
    demo: (region) => new DemoTransitProvider(region),
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(runtime, flags, maps, routing, transit, regions, env),
    new FastifyAdapter({ trustProxy: env.TRUST_PROXY === '1' }),
    { logger: env.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'] },
  );

  const origins = (env.WEB_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim());
  app.enableCors({
    origin: origins,
    methods: ['GET', 'HEAD', 'POST'],
    allowedHeaders: ['Content-Type', 'Range', 'If-Match'],
    exposedHeaders: ['Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag'],
    maxAge: 600,
  });

  // Region packs (PMTiles base maps, fonts, sprites). Range requests are supported.
  await app.register(fastifyStatic, {
    root: packsDir,
    prefix: '/packs/',
    acceptRanges: true,
    decorateReply: false,
    setHeaders: (res, path) => {
      // Pack files sit under a version folder, so they never change once published.
      res.header(
        'Cache-Control',
        path.includes('_assets') ? 'public, max-age=86400' : 'public, max-age=31536000, immutable',
      );
    },
  });

  // A stand-in Google Maps script, served only in test deployments, so tests never call Google.
  if (runtime.deployEnv === 'test') {
    await app.register(fastifyStatic, {
      root: FIXTURES,
      prefix: '/test-fixtures/',
      decorateReply: false,
    });
  }

  return app;
}
