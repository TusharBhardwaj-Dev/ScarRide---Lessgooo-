# ADR-005: Map platform runtime (sessions, budgets, failover, offline)

- Status: Accepted for Phase 2 (owner review with the Phase 2 report)
- Date: 2026-12-17

## Context

ADR-002 chose three map profiles (G Google, O open map, I India-native evaluation only) and the rule that one profile serves a request end to end. Phase 2 had to make that run: pick a profile, keep paid usage under a cap, fail over when a profile breaks, and work offline, without ever mixing Google content with another map.

## Decision

1. **The API picks the profile, per map session.** The browser calls `POST /v1/map/session`. The API walks the region's `maps.order` (`config/regions/*.yaml`) and skips a profile that is switched off (flags or admin), not configured, over budget, failing (circuit breaker), or excluded by the browser because it failed there. The response carries the profile, its client config, and `alternate: true` when the first choice was skipped for a reason other than "not configured". The browser never decides on its own to use Google.
2. **Budgets are counted in billable events, not money.** `config/budgets.yaml` caps each metered metric per month (IST). A cap of 0 means "not allowed", so Google cannot be billed until the owner sets a cap. Alerts at 50/80/100% go to the log and the admin audit list. At the cap the selector moves new sessions to the next profile.
3. **Paid maps load only on a tap.** The page first asks for a *preview* session (never billed). For Google it shows a "Show map" placeholder; only the tap opens a billed session. The open map starts on its own, except with Data Saver or on low-memory phones.
4. **Failover is driven by the browser and by health.** If a map fails to load in this browser (script, auth, WebGL, style, tiles, timeout), the page reports it (`POST /v1/map/health`) and asks again with that profile excluded, showing "Using alternate map". Reports count only for sessions the API issued and are rate-limited; three failures in 60 s open a breaker for 120 s, then one trial session is allowed.
5. **Offline uses the same pack file.** "Save map for offline use" stores the whole PMTiles file in Cache Storage. The renderer reads a saved pack through PMTiles `FileSource` (online too, saving data). The service worker caches fonts and icons as they are used, and the pages and scripts already visited.
6. **MapLibre's worker is served as a static file** (`/vendor/maplibre/<version>/`), copied at build time, because the bundler cannot resolve the worker URL.
7. **Admin controls are API endpoints behind a token**, shown in `/admin/maps` to signed-in users when the web server has `ADMIN_TOKEN`. Real roles come with the auth phase.

## Consequences

- Usage counters live in memory: restarting the API resets them, and several API instances would each count separately. **Must move to Redis (or the database) before Google is switched on in production.**
- The rate limits are per IP. Many users behind one carrier NAT could share a limit; tune `config/budgets.yaml` with real traffic.
- No raster fallback yet: without WebGL the map area says the map can't be shown and the page keeps working (the brief asks for a raster fallback; deferred, see Phase 2 report).
- Profile I is not built. A provider must be chosen and its terms read before an ADR for it.
