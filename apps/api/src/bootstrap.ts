import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  findRepoRoot,
  loadAccuracy,
  loadAgreements,
  loadBudgets,
  loadCityLimits,
  loadFareCards,
  loadFlags,
  loadNotices,
  loadOsmPlaces,
  loadPartners,
  loadPopularRoutes,
  loadRegions,
  loadScenarios,
  loadTolls,
  loadFareTables,
  loadStationGuides,
  loadTicketRules,
  loadTimetables,
  loadTransitManifests,
  resolveCapability,
  resolveRuntime,
} from '@scarride/config';
import type { CabProvider, OfflineTimetable, TransitProvider } from '@scarride/geo-core';
import { AdminService } from './admin/admin.service.js';
import { StateStore } from './admin/state.js';
import { AppModule } from './app.module.js';
import { CabService } from './cabs/cab.service.js';
import { MapPlatformService } from './maps/map-platform.service.js';
import { googleConfig } from './routing/google.js';
import { GoogleRoutesProvider } from './routing/google-routes.js';
import { GooglePlacesProvider, PhotonPlacesProvider } from './routing/places.js';
import { RoutingService } from './routing/routing.service.js';
import { TollService } from './routing/tolls.js';
import { ValhallaRoutingProvider } from './routing/valhalla.js';
import { ValhallaWalker } from './routing/walker.js';
import { AlertService } from './alerts/alerts.service.js';
import { CapFeed } from './alerts/cap.js';
import { MeetService } from './alerts/meet.service.js';
import {
  BODY_LIMIT,
  checkPublicSettings,
  harden,
  REQUEST_TIMEOUT,
  trustedProxies,
} from './hardening.js';
import { EngineHealth } from './health.js';
import { OrgService } from './orgs/org.service.js';
import { HttpCabPartner } from './partners/http-cab.js';
import { UsageMeter } from './usage.js';
import { RailService } from './rail/rail.service.js';
import { TicketService } from './tickets/ticket.service.js';
import { DemoTransitProvider } from './transit/demo-transit.js';
import { MotisTransitProvider } from './transit/motis.js';
import { OtpTransitProvider } from './transit/otp.js';
import { PopularRoutes } from './transit/popular.js';
import { StationBook } from './transit/stations.js';
import { feedsFor, sourcesFrom, TransitService } from './transit/transit.service.js';

/** File types the map needs from a pack. Everything else under packs/ is never served. */
export const PACK_FILE = /\.(pmtiles|pbf|json|png)$/i;

/** Engine addresses per area (packs/<area>), e.g. OTP_URLS="in-tg-hyderabad=http://localhost:8081". */
export function parseEngineUrls(raw: string | undefined): Map<string, string> {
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
  checkPublicSettings(env, runtime);
  const root = findRepoRoot();
  const flags = loadFlags(root);
  const { regions, defaultId } = loadRegions(root);
  // What admins and organizations change. Only in memory unless a folder is given.
  const stateDir = env.SCARRIDE_STATE_DIR;
  const state = new StateStore(
    stateDir && (isAbsolute(stateDir) ? stateDir : join(root, stateDir)),
  );
  const agreements = loadAgreements(regions, root);
  // Before every other service: it writes the admins' changes into the flags they all read.
  const admin = new AdminService({ flags, appMode: runtime.appMode, regions, agreements, state });
  const usage = new UsageMeter(state);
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
  const valhallaUrl = env.VALHALLA_URL ?? 'http://localhost:8002';
  const photonUrl = env.PHOTON_URL ?? 'http://localhost:2322';
  const alerts = new AlertService({
    regions,
    flags,
    appMode: runtime.appMode,
    notices: loadNotices(regions, root),
    scenarios: loadScenarios(root),
    // Off until the owner has checked that the feed may be used (ADR-012).
    ...(env.CAP_FEED_URL
      ? { feed: new CapFeed(env.CAP_FEED_NAME ?? 'Official warnings', env.CAP_FEED_URL) }
      : {}),
  });

  const routing = new RoutingService({
    avoid: (regionId, at, replay, trip) => alerts.avoid(regionId, at, replay, trip),
    maps,
    budgets,
    tolls: new TollService(loadTolls(root)),
    routers: {
      O: new ValhallaRoutingProvider(valhallaUrl),
      ...(google ? { G: new GoogleRoutesProvider(google) } : {}),
    },
    places: {
      O: new PhotonPlacesProvider(photonUrl),
      ...(google ? { G: new GooglePlacesProvider(google) } : {}),
    },
  });

  // Public transport: a live engine only where the pack has official timetables and a URL.
  const manifests = loadTransitManifests(regions, packsDir);
  const fareTables = loadFareTables(regions, packsDir);
  const stations = loadStationGuides(regions, packsDir);
  const timetables = loadTimetables(regions, packsDir);
  const books = new Map(
    [...stations].map(([id, g]) => {
      const file = timetables.get(id)?.path.split('?')[0];
      const tt = file && JSON.parse(readFileSync(join(packsDir, file), 'utf8'));
      return [id, new StationBook(g, tt as OfflineTimetable | undefined)];
    }),
  );
  const live = new Map<string, TransitProvider>();
  const engines = [
    ...[...parseEngineUrls(env.OTP_URLS)].map(
      ([id, url]) => ({ id, url, Engine: OtpTransitProvider }) as const,
    ),
    ...[...parseEngineUrls(env.MOTIS_URLS)].map(
      ([id, url]) => ({ id, url, Engine: MotisTransitProvider }) as const,
    ),
  ];
  const seen = new Set<string>();
  for (const { id: area, url, Engine } of engines) {
    if (seen.has(area))
      throw new Error(`${area} is in both OTP_URLS and MOTIS_URLS: keep one engine`);
    seen.add(area);
    // Neighbouring cities share the area's engine. A city no timetable in use reaches has none.
    const cities = regions.filter(
      (r) =>
        r.area === area && feedsFor(manifests.get(r.id), r.id).some((f) => f.status === 'in use'),
    );
    const id = cities[0]?.id;
    const m = id && manifests.get(id);
    if (!m) continue;
    const engine = new Engine({
      url,
      sources: sourcesFrom(m),
      faresInFeed: Object.fromEntries(m.feeds.map((f) => [f.id, f.fares === 'in feed'])),
      fareGaps: Object.fromEntries(
        m.feeds
          .filter((f) => f.fares === 'out of date')
          .map((f) => [f.id, "The operator file's fares are out of date"]),
      ),
      fareTables: fareTables.get(id) ?? [],
      ...(books.has(id) ? { stations: books.get(id) } : {}),
    });
    for (const c of cities) live.set(c.id, engine);
  }
  const transit = new TransitService({
    maps,
    flags,
    appMode: runtime.appMode,
    budgets,
    live,
    manifests,
    stations,
    books,
    walker: new ValhallaWalker(valhallaUrl),
    tickets: loadTicketRules(regions, packsDir),
    timetables,
    demo: (region) => new DemoTransitProvider(region),
    service: (p) => alerts.service(p),
  });

  // Companies with a signed agreement that speak our Partner API (config/partners.yaml).
  const partners = new Map<string, CabProvider[]>();
  for (const p of loadPartners(regions, agreements, root)) {
    const [url, key] = [env[p.urlEnv], env[p.keyEnv]];
    if (!url || !key) continue;
    const adapter = new HttpCabPartner(p.id, { baseUrl: url, key }, runtime.appMode, {
      onCall: (ok, ms) => {
        usage.partner(p.id, ok, ms);
      },
    });
    for (const id of p.regions) partners.set(id, [...(partners.get(id) ?? []), adapter]);
  }
  const cabs = new CabService({
    partners,
    maps,
    flags,
    appMode: runtime.appMode,
    budgets,
    cards: loadFareCards(regions, root),
    limits: loadCityLimits(regions, root),
  });
  // Tickets can only be bought on the mock network, so only where ticketing is 'demo'.
  const tickets = new TicketService({
    cabs,
    enabled: (id) => resolveCapability(flags, 'ticketing', runtime.appMode, id).mode === 'demo',
  });

  const places = loadOsmPlaces(regions, packsDir);
  const rail = new RailService({
    maps,
    routing,
    transit,
    flags,
    appMode: runtime.appMode,
    budgets,
    regions,
    places,
  });
  const meet = new MeetService({ maps, transit, stations, places });
  const orgs = new OrgService({ demo: runtime.appMode === 'demo', regions, state, maps, transit });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(runtime, flags, regions, env, {
      maps,
      routing,
      transit,
      cabs,
      tickets,
      rail,
      alerts,
      meet,
      admin,
      orgs,
      usage,
      popular: new PopularRoutes(loadPopularRoutes(regions, root), regions, transit),
      health: new EngineHealth(
        [
          { name: 'Roads (Valhalla)', url: `${valhallaUrl}/status` },
          { name: 'Places (Photon)', url: `${photonUrl}/status` },
          ...engines.map(({ id, url }) => ({ name: `Timetables ${id}`, url: `${url}/` })),
        ],
        fetch,
        regions.map((r) => `${photonUrl}/api?limit=8&q=${encodeURIComponent(r.name.en)}`),
      ),
      accuracy: loadAccuracy(root),
    }),
    new FastifyAdapter({
      trustProxy: trustedProxies(env),
      bodyLimit: BODY_LIMIT,
      requestTimeout: REQUEST_TIMEOUT,
    }),
    { logger: env.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'] },
  );

  const http = app.getHttpAdapter().getInstance();
  // Before everything else, so refused requests cost nothing and carry the headers too.
  harden(http, env, runtime, budgets.rateLimits.writesPerMinutePerIp);

  const origins = (env.WEB_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim());
  app.enableCors({
    origin: origins,
    methods: ['GET', 'HEAD', 'POST'],
    allowedHeaders: ['Content-Type', 'Range', 'If-Match', 'X-Org-Key'],
    exposedHeaders: ['Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag'],
    maxAge: 600,
  });

  // A closed demonstration answers nothing but its state and its admins.
  http.addHook('onRequest', (req, reply, next) => {
    const path = req.url.split('?')[0] ?? '';
    if (admin.open || !path.startsWith('/v1/')) next();
    else if (path === '/v1/meta' || path.startsWith('/v1/admin/')) next();
    else
      void reply
        .status(503)
        .send({ code: 'demo-off', message: 'The demonstration is switched off' });
  });
  http.addHook('onResponse', (req, reply, next) => {
    const route = req.routeOptions.url ?? '';
    if (route.startsWith('/v1/') && !route.startsWith('/v1/admin/') && req.method !== 'OPTIONS') {
      usage.request(`${req.method} ${route}`, reply.statusCode, reply.elapsedTime);
      const region = (req.body as { region?: unknown } | null | undefined)?.region;
      const known = regions.find((r) => r.id === region);
      if (route === '/v1/map/session' && known && reply.statusCode === 200) usage.city(known.id);
    }
    next();
  });
  const saving = setInterval(() => {
    usage.save();
  }, 60_000);
  saving.unref();
  http.addHook('onClose', (_app, done) => {
    clearInterval(saving);
    usage.save();
    done();
  });

  // Region packs (PMTiles base maps, fonts, sprites). Range requests are supported.
  // Only map files are served: timetable manifests and any operator data stay private
  // (the Delhi Transport Stack licence forbids passing on the raw data by itself). The one
  // exception is timetable.json, built only from feeds whose licence allows it (feeds.yaml).
  await app.register(fastifyStatic, {
    root: packsDir,
    prefix: '/packs/',
    acceptRanges: true,
    decorateReply: false,
    allowedPath: (path) => PACK_FILE.test(path),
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
