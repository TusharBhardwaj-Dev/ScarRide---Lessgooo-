# Phase 1 report: Foundation and brand

Date: 2026-12-17 · Status: **done, awaiting owner review before Phase 2**

## What was built

| Area | What exists | Where |
|---|---|---|
| Monorepo | pnpm + Turborepo, TypeScript 6.0 strict, ESLint, Prettier, commitlint | root |
| Design tokens | Light (default) and dark colour sets, spacing, radius, type, elevation, motion; CSS variables generated; AA contrast unit-tested | `packages/design-tokens` |
| Provenance types | `Sourced<T>`, `Provenance`, weakest-label combining, chip tones | `packages/geo-core` |
| Config | YAML loaders with validation for contact, flags and Limits copy; `APP_MODE`/`DEPLOY_ENV` guard; capability resolver that never runs demo data in Live mode | `packages/config`, `config/`, `content/` |
| Web app | Next.js 16 PWA: header with logo, theme toggle and language switch; desktop sidebar; phone bottom nav with account sheet and Contact bar; desktop footer; Home, Limits & Disclaimers, Settings, Help, For Partners, Privacy, Terms, Attributions, Sign in, Offline, 404, error pages | `apps/web` |
| Menu order | Settings · Help · For Partners → **Limits & Disclaimers** → **Log out** (Sign in for visitors) | `NavMenu.tsx` |
| Contact | Phone `tel:` and email `mailto:` links from `config/contact.yaml`, on every page | footer / Contact bar |
| Themes | Light default (even if the phone is in dark mode), header toggle, Light / Dark / Match system in Settings, saved in the browser | `ThemeToggle.tsx`, `ThemeSettings.tsx` |
| i18n | English + Hindi (Hindi marked "needs review"), cookie-based switch | `apps/web/messages`, `content/limits.hi.yaml` |
| Mode system | `APP_MODE=live|demo`; Demo banner on every page; Demo item highlighted on the Limits page; "DEMO" stamp on the share image; Settings shows the data mode; `<Figure>` and `<SourceChip>` components | `DemoBanner.tsx`, `SourceChip.tsx` |
| PWA | Manifest, icons from the supplied files, service worker with offline page | `manifest.ts`, `public/sw.js` |
| API | NestJS on Fastify: `GET /health`, `GET /v1/meta` (mode + every capability's effective mode); refuses to start in Demo mode on staging/production | `apps/api` |
| CI | GitHub Actions workflow (format, lint, typecheck, unit, build, e2e, commitlint). **Not run yet:** there is no GitHub repo. | `.github/workflows/ci.yml` |

## Acceptance results (measured 2026-12-17 on the local production build)

**Unit tests:** geo-core 6, design-tokens 31, config 15, api 4 (56 total). All pass.

**End-to-end (Playwright):** 172 passed, 4 skipped (Live-only checks skipped in Demo projects), 0 failed. Run in 8 combinations: Live/Demo × phone 375 px/desktop 1440 px × light/dark. On **every page** (11 routes incl. 404 and offline) each run checks:

- the logo loads in the header from the supplied file;
- contact phone and email links are present (footer on desktop; Contact bar + sheet on phones);
- the stored theme is applied;
- the Demo banner is shown in Demo mode and absent in Live mode;
- **axe-core finds zero WCAG 2.2 A/AA violations**;
- no console or page errors.

One run out of seven had about 43 tests not pass, and I could not see the cause because the output was cut off. Four later runs, including one from a fresh build, all passed 172/172. Watch for flakiness once CI runs; retries are on in CI.

Plus: menu order for visitors and signed-in users, sign in → Log out flow, theme default/toggle/persistence/Match system, Hindi switch, all ten Limits items + legend, manifest/icons/favicon/service worker/share image served.

**Lighthouse 13.9** (headless Chrome, local production server, Lighthouse's simulated mobile throttling for "mobile"):

| Mode | Device | Page | Perf / A11y / Best pr. / SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Live | mobile | / | 100 / 100 / 100 / 100 | 0.9 s | 0.9 s | 50 ms | 0 |
| Live | mobile | /limits | 100 / 100 / 100 / 100 | 0.9 s | 0.9 s | 50 ms | 0 |
| Live | mobile | /settings | 100 / 100 / 100 / 100 | 0.8 s | 0.8 s | 20 ms | 0 |
| Live | desktop | / | 100 / 100 / 100 / 100 | 0.3 s | 0.3 s | 0 ms | 0 |
| Live | desktop | /limits | 100 / 100 / 100 / 100 | 0.3 s | 0.3 s | 0 ms | 0 |
| Live | desktop | /settings | 100 / 100 / 100 / 100 | 0.2 s | 0.2 s | 0 ms | 0 |
| Demo | mobile | / | 100 / 100 / 100 / 100 | 0.9 s | 0.9 s | 20 ms | 0 |
| Demo | mobile | /limits | 100 / 100 / 100 / 100 | 0.9 s | 0.9 s | 50 ms | 0 |
| Demo | desktop | / | 100 / 100 / 100 / 100 | 0.3 s | 0.3 s | 0 ms | 0 |
| Demo | desktop | /limits | 100 / 100 / 100 / 100 | 0.3 s | 0.3 s | 0 ms | 0 |

Honest caveats: these are lab numbers against `localhost`, light theme only (dark contrast is covered by axe and the token tests). The brief's "first load under 2.5 s on a mid-range phone over 4G" still needs measuring on a real device against a deployed site, and the page has no map yet, which will be the heavy part.

**Screenshots:** `docs/evidence/phase1/` — home, Limits, menu, and contact sheet (phone) or footer (desktop) for all 8 combinations.

## Decisions made without your answer (easy to change)

| Question (plan §8) | What I did |
|---|---|
| Q1 logo confirmation | Used the snowflake mark everywhere, as you attached it as the logo |
| Q2 maskable icon | **Not made.** Manifest uses the supplied icons as-is (`purpose: any`). Android may show them inside a white circle until a maskable version is approved. |
| Q3 brand colours | Navy primary + sky accent in light theme, as proposed |
| Q4 repo hosting | Local git only; CI workflow written but not run |
| Q5 Hindi review | Hindi shipped, marked "needs review" in the UI and in the files |
| Q6 public contacts | Your phone and email are in the footer as the brief says |

## Deviations from ADR-001

- **Service worker:** hand-written `public/sw.js` instead of Serwist, because Next 16 builds with Turbopack by default and the Serwist plugin is webpack-based. Revisit in Phase 2 when tiles and region packs need caching.
- **Shared UI:** components live in `apps/web/src/components` for now; they move to `packages/ui` when a second app needs them.
- **TypeScript 6.0.3**, not 7.0: typescript-eslint supports up to 6.0.
- **Auth:** only a test sign-in stub (allowed in dev/test/demo, refused at startup on staging/production). Real Google sign-in and phone OTP come with trip planning.
- **Database, Redis, Meilisearch:** not set up yet; nothing in Phase 1 stores data. They arrive in Phase 2/3 with Docker Compose.

## How to run it

```
pnpm install
pnpm build
node apps/web/scripts/start.mjs live 3100     # Live mode
node apps/web/scripts/start.mjs demo 3101     # Demo mode
pnpm test                                     # unit tests
pnpm e2e                                      # browser tests (needs: pnpm --filter @scarride/web exec playwright install chromium)
```

## Needed before Phase 2

- Answers to Q2 (maskable icon) and Q4 (GitHub).
- For Profile G: a Google Maps Platform billing account and a monthly cap you approve. Profile O (open maps) can start without it.
