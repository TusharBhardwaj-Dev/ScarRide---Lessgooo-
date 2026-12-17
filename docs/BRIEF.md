# ScarRide - Lessgooo! — Product brief (source of truth)

> Saved verbatim from the owner's brief on 2026-12-17. Changes to scope go through the owner, then this file is updated with a dated note at the bottom.

### One website for every journey in India: cab, auto, bus, metro, local train, rail, tolls and live traffic. Built demo-first, partner-ready.

Project and product name: **ScarRide - Lessgooo!** (short form in UI: **ScarRide**).
Logo: `assets/brand/` (supplied by the owner).

---

## 0. Role and scope

You are a **principal engineer, product designer and technical lead** at a top consumer-internet company, building **ScarRide**: a new, standalone **website (installable PWA)** for **everyone in India**.

- **Scope:** all of India. No city is special; cities and states are **data packs** added through configuration, never hardcoded.
- **Out of scope:** traffic simulation, SUMO, 3D digital twins, or any earlier ScarRide prototype. Start clean.
- **One line:** Google-Maps-style trip planning built for how India travels. It compares every way to get from A to B, shows the cheapest, fastest and toll-free options, and guides people step by step with live GPS, including how to use the metro and where to buy tickets.
- **Primary platform:** mobile-first website, installable as a PWA, structured so Android/iOS wrappers can come later.
- **Two operating modes** (see §9): **Live mode** (real, licensed data only) and **Demo mode** (clearly labeled simulated data so the full experience can be shown to companies and investors before partnerships exist).

---

## 1. Principles (non-negotiable)

1. **Never present invented data as real.** Every price, time, count, crowd level and availability is one of: **Live** (real provider/data), **Estimated** (documented model, labeled), or **Demo** (simulated, loudly labeled). If none applies, show an honest "Not available".
2. **Respect every provider's terms.** No scraping, no private or reverse-engineered APIs, no unauthorized use of Google, Uber, Ola, IRCTC, Rapido or others. Use official APIs, licensed/open datasets and deep links. Record the legal basis in `docs/integrations/`.
3. **Show source and freshness** on every number ("Updated 2 min ago · Source: …").
4. **Privacy first.** Location is sensitive. Contextual consent, minimal retention, on-device processing where possible, and compliance with India's **Digital Personal Data Protection Act, 2023** (consent, deletion, grievance contact).
5. **Safety first.** Never nudge users into unsafe actions; surface warnings (late night, closed stations, floods).
6. **Built for real India:** low-end phones, slow networks, patchy GPS in tunnels, many languages, mixed data quality. Performance and offline resilience are features.
7. **Depth over breadth.** A flawless "home to office by metro + auto" beats twenty half-working modes. Ship each phase fully tested.
8. **No single point of dependence.** Maps, routing, geocoding and every data provider sit behind adapters so any one can be replaced, throttled or switched off (see §3).

---

## 2. Capability and provider matrix

Every external capability has an adapter with three modes: **`live`**, **`demo`**, **`off`**, switchable per capability and per region from the admin console and config.

| Capability | Live approach | Honest fallback | Demo-mode behavior |
|---|---|---|---|
| Map, search, live traffic | Google Maps Platform, or MapLibre + OSM (see §3) | Alternate map profile | Same as live; maps are real in demo |
| Transit routing | Google Routes (transit) + in-house engine (OpenTripPlanner/RAPTOR) on GTFS | In-house engine only | Fixture GTFS region pack |
| Metro lines, stations, fares | Official/open data per operator; OSM relations | OSM, flagged "may be incomplete" | Sample region pack with quality badge |
| City buses | GTFS (+ GTFS-Realtime if offered) | Scheduled times labeled "scheduled" | Fixture schedules |
| Local/suburban and long-distance trains | Licensed/open timetables; deep links to **UTS** and **IRCTC** | Timetable + "where to buy" guidance | Replay engine with injected delays |
| Cab/auto/bike-taxi prices | Official partner APIs if granted (Uber, Ola, Rapido, others); open networks via **ONDC/Beckn** (e.g., Namma Yatri) | "Estimated ₹X–Y" rate-card model + deep links | **Demo Cab Network** (see §9) |
| Number of cabs nearby | Not public from Uber/Ola; use official/partner data if available | "Availability: Good / Moderate / Low (estimated)" | Synthetic supply, labeled Demo |
| Tolls | Google Routes toll info; official NHAI/state tables | Flagged estimate | Same as live (sourced from tables) |
| Live delay/crowd | Official feeds if licensed | Scheduled time; "live status unavailable" | Simulated feed, labeled Demo |
| Ticket purchase | Open ticketing via ONDC/Beckn or operator APIs where available; otherwise deep links | Guidance + deep link | **Mock ticketing** with "DEMO TICKET, NOT VALID FOR TRAVEL" |

Create `docs/integrations/MATRIX.md` (provider, API, auth, quota, cost, caching rules, ToS limits, fallback, status). Do not claim any integration works until it is verified.

---

## 3. Maps strategy (the product depends on it)

A website like this lives or dies on maps, so design maps as **replaceable infrastructure**, not a single vendor.

### 3.1 Abstraction layer
Define interfaces in `packages/geo-core`: `MapRenderer`, `GeocodingProvider`, `PlacesProvider`, `RoutingProvider`, `TransitProvider`, `TrafficProvider`, `TollProvider`. The UI and journey logic depend only on these. Each provider returns `{ value, source, freshness, isEstimate }`.

### 3.2 Map profiles (data and map must match, never mixed improperly)
- **Profile G, Google:** Google Maps JavaScript API + Places + Routes (traffic-aware, transit, toll info, avoid-tolls). Best traffic and transit quality; per-use cost; strict caching/usage terms.
- **Profile O, Open:** **MapLibre GL JS** + vector tiles from OpenStreetMap (self-hosted **PMTiles/OpenMapTiles** or a licensed tile host) + **Valhalla/OSRM/GraphHopper** routing + **Photon/Pelias/Nominatim** geocoding. No per-load fees, offline-capable, fully controllable.
- **Profile I, India-native (evaluate):** Indian map providers such as **Mappls (MapmyIndia)** and **Ola Maps**. Assess coverage, India-boundary accuracy, address quality, pricing, SLAs and terms before adopting. Do not assume capabilities; document findings in an ADR.

A request is served by **one profile end to end**. Never draw Google data on a non-Google map or vice versa, and never cache or store Google content beyond its terms. Record this in ADR-002.

### 3.3 Selection and failover
- Per-region and per-feature profile selection through config and feature flags.
- Health checks and **circuit breakers** per provider; on quota exhaustion, outage or cost-cap breach, **fail over to the next profile** (for example G to O) with a small "Using alternate map" notice, not a broken page.
- **Cost guardrails:** monthly budget caps, usage dashboards, per-user rate limits, lazy map loading (a static preview until the user interacts), Places session tokens, field masks on Routes requests, request deduplication, cache within terms, and alerts at 50/80/100% of budget.
- **Graceful degradation:** if the map cannot load, results still work as a list and step view; routing continues without a map.
- **Offline:** downloadable region packs (PMTiles base map, timetables, station guides) for tunnels and weak networks.
- **Performance:** vector tiles, WebGL with a raster fallback for low-end devices, tile and style caching via service worker, map bundle code-split so the first screen loads fast.

### 3.4 India-specific map requirements
- **Boundaries and labels must follow Indian law and Survey of India guidance** for the depiction of India's international boundaries and disputed territories. Get a legal review before launch; apply the correct region/boundary settings for each profile and test them.
- Indian address handling: landmarks, PIN codes, colonies, "near" descriptions, transliteration and multilingual labels, Plus Code/DIGIPIN-style codes where helpful.
- Metro/rail station entrances and gates are first-class map objects, not just points.
- **Own data moat (long term, with consent):** anonymous probe speeds and delay reports from ScarRide users improve ETA and traffic in cities where public data is thin. Design the schema now, enable later after legal review.

---

## 4. Brand, design and UX

### 4.1 Logo
Use the supplied custom logo files in `assets/brand/` (SVG preferred, plus PNGs). Place it in: header, splash/loading screen, onboarding, login, favicon, PWA icons and manifest, Open Graph share cards, email templates, 404/error pages, printable/PDF itineraries, partner portal and the footer. **Never redraw, recolor or distort it.** Document clear space and minimum size in `docs/brand.md`. If a logo file is missing, stop and ask.

### 4.2 Themes
- **Default: white (light) theme**: clean, high contrast, calm, with one accent color from the logo.
- A visible **dark-mode toggle** in the header and settings: **Light (default) / Dark / Match system**, persisted. Map style follows the theme.
- Design tokens (color, type, spacing, radius, elevation, motion) in a shared package with light and dark sets. WCAG AA minimum; colorblind-safe traffic and crowd colors; respects reduced motion.

### 4.3 Human-made, product-grade look (no AI tells)
- No "AI-powered" or "AI-generated" labels, no sparkle/robot/magic-wand icons, no purple AI gradients, no chatbot bubbles in primary flows, no template-looking hero sections, no lorem ipsum, no emoji as icons, no placeholder copy.
- Copy reads like a real product team wrote it: specific and short ("Take the Blue Line towards Dwarka Sector 21. Get off at Rajiv Chowk. 8 stops, about 14 min.").
- Smart features are named by what they do ("Best route", "Likely to be delayed", "Quieter option"), never by the technology.
- Code reads as professional engineering: consistent naming, meaningful commits, real tests.
- **Integrity limit:** if there is ever a conversational assistant, it must not claim to be human, and any legally or store-required disclosure must be honored.

### 4.4 Navigation and the bottom of the menu (exact order)
The account/navigation tab (sidebar on desktop, account sheet on mobile) ends with this order, bottom up:

1. **Log out** (last item)
2. **Limits & Disclaimers** (second-last, directly above Log out)
3. Settings / Help / For Partners above these

For visitors who are not logged in, **Limits & Disclaimers** appears in the same relative place at the bottom of the menu and in the page footer. A small link to it also appears next to any figure labeled Estimated or Demo.

### 4.5 Persistent footer: Contact us
A footer visible on **every page** (on mobile, a compact "Contact" bar above the bottom navigation that opens a sheet):
- **Phone:** +91 7305593931 (`tel:` link)
- **Email:** bhardwajtusharbworks@gmail.com (`mailto:` link)
- Plus links: Privacy, Terms, Help, Limits & Disclaimers, attributions (Google, OpenStreetMap, others in use).
Store in `config/contact.yaml`, not in components.

---

## 5. Limits & Disclaimers (page and in-context notices)

Build a dedicated **Limits & Disclaimers** page (reachable from §4.4 and the footer) and short **in-context notices** (info chip with tooltip/sheet) wherever a limit applies. Keep wording plain and non-defensive. Store copy in `content/limits.<lang>.yaml` so it is translatable and editable without code. Starting text (refine with legal review):

1. **Cab availability and prices.** "Uber, Ola and similar services do not share live prices or driver counts with ScarRide. Where we show fares, they are estimates from published rates unless marked Live. Availability is an estimate of how easy it is to find a ride. Open the provider app for the final price."
2. **Tickets.** "Railway and many metro tickets are sold by their official apps and counters. ScarRide shows you where and how to buy, and links to the official service. Where booking is available through an official partner, it is marked clearly."
3. **Data coverage.** "Timetable and station data differs between cities. Each region shows a data-quality badge. Some areas have limited or scheduled-only information."
4. **Live status.** "Live delays are shown only where an official feed exists. Otherwise you see the scheduled time."
5. **Maps and boundaries.** "Maps and routing come from the providers listed in Attributions. Traffic, tolls and road conditions change; always follow signs and local rules."
6. **Estimates, not guarantees.** "Times, fares, crowd levels and tolls are best-effort and can change. Plan extra time for important trips."
7. **Safety.** "Use judgment, especially at night or in unfamiliar areas. In an emergency, dial 112."
8. **Privacy.** "Location is used only with your permission to guide your trip. See Privacy for how to delete your data."
9. **Demo mode.** "When Demo mode is on, all prices, availability, tickets and delays are simulated for demonstration and are not real."
10. **Independence.** "ScarRide is an independent service and is not affiliated with or endorsed by any transport operator or ride provider unless stated."

Also show a **data-source legend** (Live / Estimated / Demo chips, defined once and reused everywhere).

---

## 6. Screens (mobile first, then tablet and desktop)

1. **Home:** full-screen map, "Where to?" search, saved places, recent trips, live traffic chip, mode chips.
2. **FROM/TO:** autocomplete, "Use my location", swap, Leave now / Depart at / Arrive by, multi-stop.
3. **Results:** one ranked list with filters (Fastest, Cheapest, Fewest changes, Toll-free, Least walking, Least crowded, Accessible, Safest). Each card shows time, price with Live/Estimated/Demo chip, mode icons, crowd level, delay risk, reliability score, cost-vs-time slider.
4. **Route detail:** step timeline with an animated "Play trip" map preview and illustrated station guides.
5. **Live navigation:** GPS-tracked guidance, next-action banner, voice and haptics, off-route re-routing, "Get off at the next stop".
6. **Cabs:** providers side by side with ETA and price (Live/Estimated/Demo) and "Open in app".
7. **Metro guide** and **Trains and buses** pages with network maps, departures, platforms, tickets guidance.
8. **Traffic and tolls:** congestion layer, incidents, toll plazas, avoid-tolls comparison.
9. **Trip kits:** pilgrimage, tourism and intercity itineraries with ticket checklists.
10. **Account and settings**, **Help**, **Trust center**, **Limits & Disclaimers**, **For Partners**, **Admin console** (role-restricted).

---

## 7. Core features

- **Journey planner:** GPS/saved/recent places/pin drop; modes: walk, cycle, own vehicle, auto, bike taxi, cab, bus, metro, local train, long-distance train, ferry where relevant, and combinations.
- **Cheapest path** across the multimodal graph using real or estimated fares per leg, including interchange discounts.
- **Multi-criteria search** (Pareto) over time, cost, transfers, walking, crowding, tolls, reliability, safety.
- **Time-aware:** now, depart at, arrive by; traffic and schedule aware.
- **Metro guidance for first-timers (signature):** plain-language steps with visuals, e.g. "Walk 450 m to <Station>, use Gate 2" then "Buy a ticket or tap your card" then "Platform 1 towards <Terminal> (<Line>)" then "Ride 6 stops, get off at <Interchange>" then "Change to <Line> towards <Terminal>, follow the <color> signs, lift available" then "Exit via Gate 4". Station mini-maps only from verified official/OSM indoor data or clean schematics drawn from verified information; never invented. GPS detects boarding and alighting; plan cached offline.
- **Trains:** nearest station, departures, platform, fare, where and how to get a ticket (counter, machine, UTS/IRCTC deep link, QR), "leave by" reminders.
- **Traffic and tolls:** live congestion, incidents, closures, rain alerts; toll-free route with the trade-off shown ("Toll-free adds 9 min, saves ₹85"); FASTag note.
- **India essentials:** English and Hindi at launch with a framework for all 22 scheduled languages, transliteration search, rupee formatting, Indian address and landmark search, rural and small-town coverage with data-quality badges.

---

## 8. The 20 recommendations, built in

Each is a real, tested feature (phase in §12). "Live" means real data only; "Demo" means labeled simulation.

| # | Feature | What to build |
|---|---|---|
| R1 | **First-timer mode** | Toggle for extra-visual, extra-plain steps with photos/illustrations, reassurance prompts, "what if I miss my stop" help. |
| R2 | **Door-to-door time** | Include in-station walking, queues, ticketing and waiting, not only ride time; show a breakdown bar. |
| R3 | **Reliability score** | Per route and time band ("Usually on time", "Often delayed 6–8 pm"), built from consented trip data; hidden until enough data exists, never fabricated (Demo mode shows labeled sample). |
| R4 | **Leave-by assistant** | Back-planned reminders for the train/bus to catch, adjusted live for traffic, with a notification and calendar export. |
| R5 | **Women's safety layer** | Prefer busy, well-lit routes at night when data exists, trusted-contact live sharing, one-tap SOS (112 and chosen contacts), safety notes on stations. Be explicit about data limits. |
| R6 | **Monsoon and waterlogging mode** | Rain/flood alerts from official feeds, avoid-flooded-roads routing, alternate options; user-reported hazards with moderation. |
| R7 | **Cost-versus-time slider** | One control re-ranks options and shows exactly what each extra minute saves. |
| R8 | **Open mobility (ONDC/Beckn)** | Implement a Beckn BAP client behind the ticketing/cab adapters (search, select, init, confirm, status), tested against a **mock BPP** in demo and ready for real partners. Verify which networks and operators are live before claiming support. |
| R9 | **Offline region packs** | Downloadable maps (PMTiles), timetables, station guides and cached trips; works in tunnels. |
| R10 | **Meet-in-the-middle** | Friends enter origins; the app proposes fair meeting points by travel time and cost, with shareable plan. |
| R11 | **Smart-card and pass advice** | Where operators allow: compare pay-per-trip vs. passes, show savings; no balance access without an official integration. |
| R12 | **Park-and-ride** | Show parking near stations with price/availability where data exists, plus combined cost and time vs. alternatives. |
| R13 | **Event and disruption mode** | Match days, festivals, processions, strikes, closures: banners, crowd-surge warnings, alternatives; sourced from official notices and moderated reports. |
| R14 | **Accessibility-first routing** | Step-free routes, lift/escalator status where known, tactile guidance info, wheelchair and senior filters, large-text and screen-reader-optimized flows. |
| R15 | **Voice-first navigation** | Spoken guidance and voice search in major Indian languages using browser/device speech features, with accessible controls. |
| R16 | **Trip kits** | Pilgrimage, tourism and intercity kits combining train, bus and local travel with tickets-to-buy checklists, packing and timing notes. |
| R17 | **Employer and campus mode** | Organizations publish shuttle schedules and staggered timings; members plan commutes against them; admin dashboard for the organization. |
| R18 | **WhatsApp-friendly itineraries** | One-tap share of a clean text/image plan ("Reach by 9:10, here is the plan") via Web Share and deep links, plus a live-trip link that expires. |
| R19 | **Trust center** | Public page explaining how prices and times are computed, where each source comes from, data-quality by region, change log and known limits. |
| R20 | **Honest revenue model** | Disclosed affiliate/deep-link commissions, optional premium (offline packs, family sharing), B2B/B2G insights from anonymized aggregates. Payments must never silently change ranking; show a "Sponsored" label if ever applicable. |

---

## 9. Demo mode and partner readiness

**Goal:** let ScarRide show the *complete* intended experience, including features that currently depend on partners, so it can be deployed, demonstrated to companies and later wired to real integrations with minimal code change.

### 9.1 Demo mode rules (honesty guardrails)
- Enabled only by explicit configuration (`APP_MODE=demo`) and an admin toggle; **never on by default in production**.
- When on: a persistent top banner ("Demo mode: prices, availability, tickets and delays are simulated"), a **Demo** chip on every simulated value, a watermark on any screenshot/PDF/share card generated, and the Limits page item 9 highlighted.
- Demo data is generated by clearly named `*-demo` adapters, never mixed silently with Live values. Each screen shows the mode of each data point.
- Demo tickets carry **"DEMO TICKET, NOT VALID FOR TRAVEL"**, cannot be redeemed, and never use real operator branding as if issued by that operator.
- Demo analytics are separated from real analytics.

### 9.2 Demo components (one per limit)
- **Demo Cab Network:** a simulator that produces plausible fares from rate-card models and a synthetic supply/demand model by area and time, with surge bands and ETAs. Its API shape mirrors the provider adapter interface, so swapping in a real partner is a configuration change.
- **Mock Beckn/ONDC gateway and BPPs:** local services implementing search/select/init/confirm/status for cab and metro ticket flows, with test payments and demo QR tickets.
- **Sample region packs:** small, well-labeled GTFS/OSM packs (real open data where licensed, otherwise clearly synthetic) with data-quality badges.
- **Realtime replay engine:** replays timetables with injected delays, cancellations and crowd changes to demonstrate alerts, re-routing and the leave-by assistant.
- **Demo map profile switch:** shows Google, Open and (if evaluated) India-native profiles, and failover when one is disabled.
- **Demo user journeys:** scripted, repeatable walkthroughs (first-time metro rider, monsoon commute, women's night trip, intercity pilgrimage, campus shuttle) with a presenter panel (reset data, change time of day, trigger a delay, switch language/theme).

### 9.3 Partner-ready architecture
- **Provider adapter contract + conformance test suite** (`packages/provider-contract`): any partner can be validated by running the same tests against their sandbox.
- **For Partners page and portal:** integration guides, sandbox keys, API reference, data-quality requirements, onboarding checklist, and a contact form that goes to the contact details above.
- **Capability flags per region:** switch each capability demo → live as agreements land, with audit logging.
- **Data agreements tracker** in the admin console: provider, status, license terms, expiry, quotas, owner.
- **Partner-facing reports:** coverage, usage and accuracy dashboards.
- Docs for each class of partner (transit operators, cab/auto networks, rail ticketing, map providers, city authorities) in `docs/partners/`, including data formats expected (GTFS, GTFS-Realtime, Beckn), SLAs and security expectations.

---

## 10. Architecture

```
Browser (Next.js + TypeScript PWA)  ·  later: Capacitor Android/iOS
        │ HTTPS · REST/GraphQL · WebSocket/SSE
API gateway (auth, rate limits, caching, request IDs, mode/flags)
 ├── Journey service     multimodal planning, Pareto ranking
 ├── Transit service     GTFS ingest, RAPTOR/OpenTripPlanner, realtime overlay
 ├── Fare & toll service official fare tables, cab estimate models
 ├── Provider adapters   Google · Open (MapLibre/OSM stack) · India-native · cabs · ONDC/Beckn · rail  (live | demo | off)
 ├── Places & geocoding  transliteration, Indian address handling
 ├── Safety & alerts     notifications, leave-by, hazard reports, SOS sharing
 ├── Partner portal      docs, sandbox keys, conformance runner
 └── Data pipeline       region packs: ingest, validate, quality-score, publish
Data: PostgreSQL + PostGIS · Redis · object storage · search (OpenSearch/Meilisearch)
Ops: OpenTelemetry, Prometheus/Grafana, Sentry, feature flags, CI/CD, Docker, IaC (AWS, Mumbai region)
```

- **Stack:** Next.js (React, TypeScript strict); backend in Python (FastAPI) or Node (NestJS), chosen in ADR-001; PostgreSQL + PostGIS; Redis; Docker.
- **Routing:** Dijkstra/A*/Contraction Hierarchies for roads, RAPTOR for transit, Pareto multi-criteria search; Google Routes as a baseline and comparison when Profile G is active.
- **Security:** OIDC/OAuth (Google, phone OTP), rotating JWTs, rate limits, input validation, secrets manager, dependency/container scanning, CSP, OWASP ASVS checklist, role-based admin and partner access, audit logs.
- **Performance targets:** first load under 2.5 s on a mid-range phone over 4G; p95 route response under 800 ms. Report only measured numbers.

Data model starting point: `users`, `saved_places`, `trips`, `trip_legs`, `route_options`, `regions`, `stops`, `stations`, `station_entrances`, `lines`, `services`, `fares`, `fare_rules`, `providers`, `provider_modes`, `quotes`, `tickets` (with `is_demo`), `toll_plazas`, `incidents`, `hazard_reports`, `predictions`, `reliability_stats`, `organizations`, `shuttles`, `feedback`, `audit_log`, `partner_keys`.

---

## 11. Quality, compliance and operations

- **Testing:** unit (routing, fares), contract tests for every adapter against recorded fixtures and the conformance suite, integration, e2e (Playwright) in both themes and multiple viewports, visual regression, accessibility (axe), load (k6), chaos tests for provider outages and map-profile failover.
- **Accuracy tracking:** with consent, compare predicted vs. actual times/fares; internal dashboard; feed R3.
- **Accessibility:** WCAG 2.2 AA target.
- **Legal:** Terms, Privacy Policy, DPDP-compliant consent/deletion/grievance flows, retention policy, attributions, provider branding rules, aggregator-regulation notes, boundary-depiction review, accessibility statement.
- **Release:** CI/CD, feature flags, staged rollouts, error and performance monitoring, SEO via server-rendered city and route pages, consented analytics.

---

## 12. Phases (each ends with a demo and acceptance tests)

**Phase 0, Plan.** `docs/plan-phase0.md`: integration matrix, ADRs (stack, map profiles, routing engine, demo-mode design), data-pack format, risks. *Wait for owner approval.*

**Phase 1, Foundation and brand.** Repo, CI, design system, logo placement, light-default theme with dark toggle, Contact footer, menu order from §4.4 including Limits & Disclaimers above Log out, i18n scaffolding, PWA shell, mode system (live/demo/off) and Demo banner. *Accept:* footer, logo, menu order and theme work on every page; Lighthouse accessibility score recorded.

**Phase 2, Maps platform.** Map abstraction layer, Profile G and Profile O, cost guardrails, failover, offline PMTiles pack, India boundary review checklist. *Accept:* map renders from either profile; killing a provider triggers failover; budget alert test passes.

**Phase 3, Search and road routing.** Places, FROM/TO, traffic-aware routes, tolls and toll-free alternative, cost-vs-time slider (R7). *Accept:* routes match the provider within a documented tolerance on a multi-city test set.

**Phase 4, Transit engine and region packs.** GTFS/OSM ingest for the first regions (chosen by data availability), fares, transfers, crowd estimates, coverage and Trust pages (R19), door-to-door time (R2). *Accept:* verified against official timetables and fares per region.

**Phase 5, Metro guidance and live tracking.** First-timer mode (R1), animated preview, GPS tracking, interchange prompts, offline cache (R9), accessibility routing (R14), voice (R15). *Accept:* field-tested on real metro trips with an interchange.

**Phase 6, Cabs, tickets and open mobility.** Provider adapters, estimate models, Demo Cab Network, mock Beckn gateway, ticket flows with demo tickets, cheapest-path ranking, Open mobility client (R8). *Accept:* every price carries a Live/Estimated/Demo chip; no fabricated counts in Live mode.

**Phase 7, Trains and buses.** Local and long-distance trains, buses, "where to buy" flows, leave-by assistant (R4), park-and-ride (R12), pass advice (R11). *Accept:* verified against official timetables.

**Phase 8, Safety, alerts and community.** Women's safety layer (R5), monsoon mode (R6), event/disruption mode (R13), reliability score (R3), sharing (R18), meet-in-the-middle (R10). *Accept:* replay-engine scenarios pass end to end.

**Phase 9, Organizations, kits and partners.** Employer/campus mode (R17), trip kits (R16), For Partners portal, conformance suite, admin console, revenue-model disclosures (R20). *Accept:* a partner sandbox passes the conformance suite.

**Phase 10, Hardening and launch.** Security review, load and chaos tests, accessibility audit, legal review, SEO, analytics, docs, demo scripts, support tooling, region expansion playbook.

---

## 13. How Claude must work

1. Plan first; wait for owner approval before each phase.
2. Small vertical slices, conventional commits, main always green.
3. After each slice: run tests, run the site, verify at phone and desktop sizes in **both themes** and **both Live and Demo modes**, and show evidence (screenshots, logs, benchmark tables).
4. Write ADRs for significant decisions.
5. When data or API access is missing, say so, build the adapter and ship an honest fallback or a clearly labeled demo. Never pass off simulated data as real.
6. Ask before using paid APIs, creating cloud resources or storing personal data.
7. Report honestly: what works, what is unverified, what is blocked, and what the owner must provide (API keys, licenses, partner agreements, logo files, legal review).

---

## 14. Definition of done

Anyone in India opens ScarRide in a browser on their phone. It loads fast in the white theme (dark mode one tap away) with the custom logo in place and the contact details always at the bottom. At the bottom of the menu they find **Limits & Disclaimers** just above **Log out**. They enter FROM and TO and see source-labeled options for cab, auto, bus, metro and train with time, price, tolls, crowding and reliability, choose the cheapest or toll-free route, and follow visual step-by-step guidance that tracks their GPS. If the map provider fails, the app switches to another and keeps working. In Demo mode, a company can see the whole experience, including cab availability, ticketing and live delays, with every simulated value clearly labeled, and later swap each demo adapter for a real partner through configuration. Nothing is ever presented as real unless it is.
