# Phase 2 report: Maps platform

Date: 2026-12-17 · Status: **done, awaiting owner review before Phase 3**

Scope from the brief: map abstraction layer, Profile G and Profile O, cost guardrails, failover, offline PMTiles pack, India boundary review checklist. *Accept:* map renders from either profile; killing a provider triggers failover; budget alert test passes.

## What was built

| Area | What exists | Where |
|---|---|---|
| Map contracts | Profiles G/O/I, `ProfileScoped<P,T>` (one profile end to end, checked at compile time and at run time), provider interfaces for geocoding, places, routing, transit, traffic, tolls | `packages/geo-core/src/maps.ts` |
| Guardrails | Circuit breaker, monthly budget meter in billable events (IST months, alerts 50/80/100%, cap 0 = not allowed), per-IP rate limiter, profile selector with skip reasons | `packages/map-platform` |
| Config | Regions (`config/regions/`, first region Delhi NCR), budgets (`config/budgets.yaml`, Google cap **0**), per-profile flags | `config/`, `packages/config/src/regions.ts` |
| API | `GET /v1/regions`, `POST /v1/map/session` (preview or billed), `POST /v1/map/health`, admin `GET /v1/admin/maps`, profile on/off with audit, test-only reset; serves region packs with range requests | `apps/api/src/maps/` |
| Profile O | MapLibre GL 6.22 + PMTiles + Protomaps style, light/dark, English/Hindi labels, pan/zoom locked to the pack, attribution | `apps/web/src/lib/maps/open-renderer.ts` |
| Profile G | Google Maps JS loader (`region=IN`, restriction bounds, auth-failure handling), loads only after a tap. **Tested only with a simulated script; no key exists.** | `apps/web/src/lib/maps/google-renderer.ts` |
| Map panel | Preview → tap for paid maps; failover with "Using alternate map"; honest "map can't be shown" state; waits until the map is on screen and the browser is idle; tap-to-load with Data Saver or on low-memory phones | `apps/web/src/components/map/MapPanel.tsx` |
| Offline | "Save map for offline use (49 MB)", saved date, remove; offline reload shows the saved map labelled "Offline map"; service worker caches fonts, icons, the MapLibre worker and visited pages | `offline-pack.ts`, `public/sw.js` |
| Admin | `/admin/maps`: profile state, health, monthly usage vs cap, budget alerts, audit log, switch off/on. Visible only to signed-in users when the web server has `ADMIN_TOKEN` | `apps/web/src/app/admin/maps/` |
| Region pack | Delhi NCR, version 2026.12.0: 48.9 MB PMTiles extracted from Protomaps build 20261216 (OSM data to 2026-12-16), z0–15, plus Noto fonts and icons | `packs/` (data files not in git; see `docs/maps/region-packs.md`) |
| Docs | India boundary checklist, region pack build/refresh guide, ADR-005, integration matrix map rows, Attributions page (OSM ODbL, Protomaps, Natural Earth, Noto fonts) | `docs/maps/`, `docs/adr/`, `docs/integrations/MATRIX.md` |

## Acceptance results (local production build, 2026-12-17)

| Criterion | Result | Evidence |
|---|---|---|
| Map renders from either profile | **O: real map** of Delhi NCR from our own pack, in all 4 Live combinations. **G: renders with a simulated Google script** in all 4 Demo combinations (preview first, map after tap). Real Google is not tested: no key. | `maps.spec.ts`; `docs/evidence/phase2/live-*-map.jpg`, `demo-*-map*.jpg` |
| Killing a provider triggers failover | Admin switches Google off → next visit gets the open map with "Using alternate map", and the switch is in the audit log. Google's script blocked in the browser → the page reports the failure and moves to the open map. Three failure reports open the breaker for everyone (API test). | `maps-admin.spec.ts`; `maps.test.ts`; `failover-google-blocked.jpg` |
| Budget alert test passes | With a test cap of 2: alerts at 50, 80 and 100%, the third visit is served by the open map, and no Google session is granted past the cap. Preview sessions are never counted. | `maps-admin.spec.ts`, `maps.test.ts`; `admin-budget-alerts.jpg` |

**Unit tests:** geo-core 10, design-tokens 31, config 17, map-platform 14, api 17 (89 total). All pass.

**End-to-end:** 194 passed, 34 skipped (Live-only or Demo-only checks, and evidence-only tests), 0 failed. Same 8 combinations as Phase 1 (Live/Demo × phone/desktop × light/dark) plus a serial admin project that runs last and resets the Demo API. The Phase 1 checks still run on every page, including **zero axe WCAG 2.2 A/AA violations**, now with the map on the home page. Two flaky causes were found and fixed on the way: the API's per-IP limits throttled the parallel test run (the local launcher now uses a test budget file), and a map load replaced mid-way (e.g. by a language switch) was being reported as a provider failure (now dropped quietly).

**Lighthouse 13.9, home page with the map** (headless Chrome, local server; Phase 1 home page was 100 on all four):

| Device | Perf / A11y / Best pr. / SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|
| Mobile (simulated throttling) | 67–72 / 100 / 100 / 100 | 1.1 s | 1.1 s | 1.9–5.0 s | 0.017 |
| Desktop | 69–87 / 100 / 100 / 100 | 0.3 s | 0.3 s | 0.3–0.9 s | 0.004 |

The first screen still paints in 1.1 s on throttled mobile. The drop is main-thread time while MapLibre starts (one task of about 1.7 s, much of it style setup and WebGL shaders, which headless Chrome runs in software). Deferring the start until the map is visible and the browser idle did not move the score much. Other pages have no map and are unaffected. Ways to win this back are listed under "Not done".

## Not done, deviations and risks

- **Real Google not verified.** The adapter is built to the documented loader, but only the simulated script has run. Budget cap is 0, so nothing can be billed.
- **No raster fallback** for devices without WebGL (brief §3.2). Today they get "The map can't be shown right now" and the rest of the page works.
- **Home page performance** is 67–72 on mobile (above). Options: a static preview image of the region until the map is touched, or starting MapLibre later. Needs a real mid-range phone measurement first.
- **Usage counters are in memory.** A restart resets them. Must move to Redis/database before Google is switched on in production (ADR-005).
- **Admin access** uses the test sign-in plus a server token; real roles come with the auth phase.
- **Boundary and licence review** is pending (`docs/maps/india-boundary-checklist.md`). The Delhi NCR pack contains no international border and the map cannot be panned beyond it.
- **Pack files are not in git** (49 MB pack, 19 MB fonts). Anyone cloning must rebuild them (`docs/maps/region-packs.md`). Production needs object storage + CDN.
- **Hindi copy** for the map and admin pages still needs a native reviewer (open question Q5).
- Health reports and map sessions are rate-limited per IP (20 and 30 a minute). Users behind one carrier NAT may share these; tune with real traffic.

## What I need from you

1. Review and approve Phase 2 (or ask for changes).
2. When you want Google live: create a browser key restricted to the site's domains, set `GOOGLE_MAPS_BROWSER_KEY` on the API server yourself, and set a monthly cap in `config/budgets.yaml`. I will not handle the key.
3. A legal reviewer for the India boundary checklist and the OSM/ODbL attribution before any public launch.
4. Still open from Phase 0: maskable icon (Q2), GitHub repo for CI (Q4), Hindi reviewer (Q5).

## How to run it

```powershell
pnpm install
```
```powershell
pnpm build
```
Rebuild the region pack and assets first (`docs/maps/region-packs.md`). Then start an API and a web server (Live: open map only; Demo: adds the simulated Google profile):
```powershell
node apps/api/scripts/start.mjs live 4100
```
```powershell
node apps/web/scripts/start.mjs live 3100 4100
```
Open http://localhost:3100. End-to-end tests start all four servers themselves:
```powershell
pnpm --filter @scarride/web e2e
```
