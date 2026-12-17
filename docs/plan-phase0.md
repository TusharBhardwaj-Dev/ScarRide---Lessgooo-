# ScarRide - Lessgooo! — Phase 0 plan

Date: 2026-12-17 · Status: **awaiting owner approval** · Brief: [BRIEF.md](BRIEF.md)

## 1. What Phase 0 delivers

| Item | File |
|---|---|
| Brief saved as source of truth | [docs/BRIEF.md](BRIEF.md) |
| Integration matrix (nothing verified yet) | [docs/integrations/MATRIX.md](integrations/MATRIX.md) |
| ADR-001 Stack and repo layout | [docs/adr/ADR-001-stack.md](adr/ADR-001-stack.md) |
| ADR-002 Map profiles, isolation, failover | [docs/adr/ADR-002-map-profiles.md](adr/ADR-002-map-profiles.md) |
| ADR-003 Routing engines and journey composer | [docs/adr/ADR-003-routing-engine.md](adr/ADR-003-routing-engine.md) |
| ADR-004 Provenance and Demo mode | [docs/adr/ADR-004-demo-mode.md](adr/ADR-004-demo-mode.md) |
| Region data-pack format | [docs/data-pack-format.md](data-pack-format.md) |
| Logo files copied unchanged | `assets/brand/` (SVG, ICO, PNG 16–1024 px; SVG checksum matches the original) |

## 2. Decisions in one screen

- **TypeScript everywhere:** Next.js PWA + NestJS API in a pnpm/Turborepo monorepo; PostgreSQL/PostGIS, Redis, Meilisearch; Docker Compose locally (ADR-001).
- **Maps:** Profile G (Google) and Profile O (MapLibre + self-hosted OSM PMTiles, Valhalla, Photon/Nominatim). One profile per map session; results are profile-typed so Google data can never be drawn on another map; circuit breakers + budget caps trigger failover; list view if all maps fail. Profile I (Mappls, Ola Maps) evaluated in Phase 2 (ADR-002).
- **Routing:** Google Routes / Valhalla for roads, OpenTripPlanner 2 for transit per region, our own journey composer for multimodal combos, door-to-door time and Pareto ranking; benchmark gate in Phase 4 (ADR-003).
- **Honesty is in the type system:** every figure is a `Sourced<T>` with provenance, source and time; UI number components accept nothing else; demo adapters cannot load in `live` mode; the API refuses to start in demo mode on production (ADR-004).

## 3. Brand notes (from the supplied logo)

- Logo: snowflake/hexagon mark on a navy rounded square. Colours read from `logo.svg`: navy `#0B1F3A`, sky blue `#7CC4FF`, white.
- **Accent for the light theme:** `#7CC4FF` on white fails WCAG AA for text (contrast about 1.9:1). Plan: use navy `#0B1F3A` as the primary brand colour for text/buttons in light mode, `#7CC4FF` for accents, focus rings and the dark theme, plus one darker blue derived for links (chosen and contrast-checked in Phase 1). The logo file itself is never recoloured.
- **PWA maskable icon:** Android crops "maskable" icons to a circle. The supplied PNGs have rounded transparent corners, so a maskable version needs the logo centred on a full navy square with padding. That is placing the logo, not redrawing it, but I want your OK (open question Q2).
- `docs/brand.md` (clear space, minimum size) is written in Phase 1.

## 4. Phase 1 plan (what I will build after approval)

Vertical slices, each with tests and screenshots at phone (375 px) and desktop (1440 px), light and dark, Live and Demo:

1. **Repo + CI:** monorepo skeleton, TS strict, lint, commitlint, Vitest, Playwright, GitHub Actions (if you give me a GitHub repo), Docker Compose for Postgres/Redis.
2. **Design tokens + theme:** light default, Dark / Match system toggle in header and settings, persisted; reduced motion respected.
3. **App shell + logo:** header, splash, favicon, PWA manifest and icons, Open Graph card, 404/error pages, footer.
4. **Contact footer:** from `config/contact.yaml`; mobile "Contact" bar above bottom nav opening a sheet.
5. **Navigation menu:** desktop sidebar / mobile account sheet ending with Settings · Help · For Partners → **Limits & Disclaimers** → **Log out**; same relative place for signed-out visitors. Dev-only sign-in stub so Log out is real.
6. **Limits & Disclaimers page:** from `content/limits.en.yaml` and `limits.hi.yaml` (Hindi copy needs a human reviewer, see Q5); Live/Estimated/Demo legend.
7. **i18n scaffold:** English + Hindi, language switcher.
8. **Mode system:** `APP_MODE`, capability flags, `Sourced<T>`, chips, Demo banner, production guard.
9. **Acceptance run:** Playwright checks on every page for logo, footer, menu order and theme; Lighthouse accessibility score recorded and reported.

Phase 1 uses no paid APIs and no cloud resources.

## 5. First regions (proposal, decided in Phase 4 by data availability)

Candidates with the most promising open data, all to be verified: **Delhi NCR** (open transit data portal with bus GTFS and realtime), **Kochi** (metro GTFS), **Bengaluru** (bus/metro GTFS, availability to verify). Nothing in code depends on this choice.

## 6. Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | Cab providers (Uber, Ola, Rapido) never grant price/ETA APIs | No Live cab prices | Estimated model from notified fares + deep links; ONDC/Beckn sellers; Demo Cab Network for pitches |
| 2 | No official open API for Indian Railways live status, platforms or booking | Trains feature limited to timetables + guidance | Licensed provider under contract (cost), IRCTC/UTS deep links, honest "not available" |
| 3 | Google Maps cost grows with users | Budget overrun | Lazy loading, field masks, session tokens, budget caps with automatic failover to Profile O |
| 4 | India boundary depiction wrong on any profile | Legal exposure | Boundary checklist in Phase 2, legal review before launch (launch blocker) |
| 5 | Transit data uneven across cities; some feeds stale | Wrong times | Validator + quality badges + freshness shown; scheduled-only labels |
| 6 | Phone OTP blocked by TRAI DLT registration | No phone login at launch | Start DLT registration early; Google sign-in first |
| 7 | DPDP Act obligations (consent, deletion, grievance officer, children's data) | Regulatory | Consent flows and deletion built in from Phase 1 data model; legal review |
| 8 | ONDC participation needs registration and certification | R8 stays demo-only | Build against mock BPP; start onboarding when a legal entity exists |
| 9 | Field testing (metro trips, GPS in tunnels) needs someone in a city | Phase 5 acceptance blocked | Owner or tester does recorded test rides; GPS traces replayed in CI |
| 10 | Scope is very large for a small team | Slow delivery | Strict phase gates; depth over breadth (one region, one great metro + auto trip first) |

## 7. What I need from you

| Needed | When |
|---|---|
| Approval of this plan and ADR-001…004 (or changes) | Now |
| A GitHub repository (or say "local git only") | Phase 1 |
| Answers to the open questions below | Phase 1 |
| Google Maps Platform billing account + approval to spend, with a monthly cap | Phase 2 |
| A domain name (for Demo and later production hosts) | Phase 2 |
| Legal entity details (needed for ONDC, DLT, Terms/Privacy, grievance officer) | Before Phase 6 |
| Legal review (boundaries, DPDP, Terms) | Before launch |

## 8. Open questions

- **Q1.** The logo folder is named `himalgo_icon_all_sizes`. Please confirm this snowflake mark is the ScarRide logo, and that I may use it everywhere in §4.1.
- **Q2.** May I make a maskable PWA icon by placing the unchanged logo on a full navy square with padding?
- **Q3.** Light-theme brand colour: OK to use navy `#0B1F3A` as primary and `#7CC4FF` as accent (because light blue text on white is unreadable)?
- **Q4.** Repo hosting: GitHub (public or private?) or local only for now?
- **Q5.** Who can review Hindi copy? Until then Hindi strings are marked "needs review" in the catalogue.
- **Q6.** The brief puts your personal phone and email in the public footer. That is fine technically; just confirming you want personal contacts public rather than a dedicated support number/email.
