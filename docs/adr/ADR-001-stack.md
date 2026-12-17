# ADR-001: Stack and repository layout

- Status: Proposed (awaiting owner approval with Phase 0)
- Date: 2026-12-17

## Context

The brief (§10) leaves the backend open between Python (FastAPI) and Node (NestJS). Constraints that matter most:

- The same contracts (`geo-core` provider interfaces, `provider-contract` conformance suite, the `Sourced<T>` provenance envelope from ADR-004) are used by the browser, the API and partner tooling. Drift between two type systems is a real source of "Estimated shown as Live" bugs.
- Heavy routing is not written in the API language anyway: transit and road engines run as separate services (ADR-003).
- One small team. Fewer languages means faster reviews and one CI toolchain.
- Development machine is Windows 11 with Node 24, pnpm 10, Docker 29, Java 23, Python 3.13 available.

## Decision

**TypeScript end to end, in one pnpm + Turborepo monorepo.**

| Layer | Choice |
|---|---|
| Web app | Next.js (App Router), React, TypeScript `strict`, server-rendered city/route pages for SEO |
| Styling | Design tokens in `packages/design-tokens` emitted as CSS custom properties (light + dark); Tailwind CSS mapped onto those tokens; accessible primitives from Radix, styled in-house |
| PWA | Serwist service worker (app shell, tile/style caching, offline region packs) |
| i18n | next-intl with ICU messages; English + Hindi first; locale files per language |
| Client data | TanStack Query |
| API | NestJS on the Fastify adapter; REST + SSE (live trip updates); OpenAPI generated from Zod schemas |
| Validation | Zod schemas shared from `packages/*` (config files, API payloads, data packs) |
| Database | PostgreSQL 16 + PostGIS, migrations with Drizzle ORM |
| Cache / queues | Redis (cache, rate limits, BullMQ jobs) |
| Search | Meilisearch for station/stop/place search inside region packs (lighter to run than OpenSearch) |
| Auth | OIDC: Google sign-in + phone OTP (OTP blocked on TRAI DLT registration, see MATRIX §7). Phase 1 ships a dev-only sign-in stub so the account menu and Log out can be built and tested. |
| Tests | Vitest (unit/contract), Playwright (e2e, both themes, phone/desktop), axe-core, k6 (load) |
| Lint/format | ESLint (typescript-eslint strict) + Prettier; commitlint for Conventional Commits |
| CI | GitHub Actions: typecheck, lint, unit, e2e, Lighthouse CI |
| Local infra | `docker compose` for Postgres/PostGIS, Redis, Meilisearch, and later Valhalla, Photon, OpenTripPlanner, mock Beckn |
| Cloud (later, owner approval) | AWS ap-south-1 (Mumbai), IaC with Terraform |

Python is not used in Phases 1–3. If the Phase 4 data pipeline needs Python-only tooling, that gets its own ADR.

### Repository layout

```
apps/
  web/                 Next.js PWA (public site, account, admin and partner areas by role)
  api/                 NestJS API gateway + journey, fare, alert modules
packages/
  geo-core/            provider interfaces, Sourced<T>, profile-scoped types
  provider-contract/   conformance test suite any adapter/partner must pass
  adapters/            one folder per provider: google, open, mappls, cab-demo, beckn, …
  design-tokens/       colour, type, spacing, radius, elevation, motion (light/dark)
  ui/                  shared React components (Figure, SourceChip, LimitsLink, …)
  config/              loads and validates config/*.yaml with Zod
  data-pack/           region pack schema, validator, quality scorer
services/              docker images/config for Valhalla, Photon, OTP, mock-beckn
config/                contact.yaml, regions/*.yaml, flags.yaml, budgets.yaml
content/               limits.en.yaml, limits.hi.yaml, trust-center copy
assets/brand/          supplied logo files (never edited)
docs/                  brief, plans, ADRs, integrations, partners, brand
```

## Consequences

- One language, one test runner, shared types across browser, API and partner SDK.
- NestJS adds structure (modules, DI, guards for roles/rate limits) that the admin and partner areas will need.
- We give up Python's geo/data-science ecosystem for the API; acceptable because routing runs in dedicated engines and pipeline needs are mostly validation and transformation.
- Turborepo caching keeps CI fast as packages grow.

## Alternatives considered

- **FastAPI backend:** strong for data work, but duplicates every contract in Pydantic and TypeScript. Rejected for now.
- **Next.js API routes only (no separate API):** simplest start, but long-lived SSE, background jobs, partner keys and rate limits fit poorly. Rejected.

## Amendments

- 2026-12-17 (Phase 1): service worker is hand-written instead of Serwist (Turbopack build); shared UI stays in `apps/web` until a second consumer exists; TypeScript pinned to 6.0.x for typescript-eslint support. See `docs/phase1-report.md`.
