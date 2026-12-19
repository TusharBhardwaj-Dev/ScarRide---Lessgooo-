# ADR-007: Public transport engine and timetable packs

- Status: Accepted for Phase 4 (owner review with the Phase 4 report)
- Date: 2026-12-18

## Context

Phase 4 adds metro, bus and rapid-rail options (brief R2, R19). ADR-003 picked OpenTripPlanner for public transport. The brief rules: only real, licensed data in Live; no scraping or private APIs; every figure labelled; and when data is missing, say so. The plan in `docs/plan-phase4.md` chose Delhi NCR and Hyderabad because their operators publish official GTFS files. Bengaluru, Mumbai and Chennai have no official open timetable today. Their community feeds are partly built from operators' apps, which the brief rules out.

## Decision

1. **Engine, chosen per region.** One container per region, behind one `TransitProvider` interface:
   - **OpenTripPlanner 2.10.0** is the default, reached through its GTFS GraphQL API (`planConnection`) and named in `OTP_URLS` (`region=url,…`). Hyderabad uses it (p95 199 ms).
   - **MOTIS 2.11.4** (MIT licence) is used where OpenTripPlanner misses the speed gate, reached through its REST API (`/api/v5/plan`) and named in `MOTIS_URLS`. Delhi NCR uses it (`engine: motis` in `feeds.yaml`).
   - Both adapters feed the same composer (`apps/api/src/transit/compose.ts`), so labels, fares and door-to-door parts are identical.
   - A region in both lists stops the API at start-up. A region gets live options only when its pack has a feed in use **and** a URL is set; otherwise it gets `coverage: no-timetables`.

   **Why MOTIS for Delhi:** the gate is p95 ≤ 800 ms on 50 trips. OpenTripPlanner took 2,267 ms on Delhi's 2,574 bus routes. Tighter search limits brought it to 708–743 ms, but then it returned nothing for a real trip (Anand Vihar to Ghaziabad). MOTIS takes 138 ms with a 45-minute walk limit, uses a quarter of the memory, and reaches the destination at the same time (median difference 0 min). All runs: [phase4-transit.md](../benchmarks/phase4-transit.md).

   **MOTIS limits we accept:** its fare support is experimental, so the adapter never reads fares. Fares come from the operator fare tables below, which work with either engine. It also keeps searching into the next day, so the adapter drops options that leave more than 3 hours after the requested time (or arrive more than 3 hours before it).
2. **Timetable packs** are built by `infra/transit/build-transit.mjs` from operator downloads listed in `infra/transit/feeds.yaml`:
   - Every feed is checked with MobilityData's GTFS validator. The report is kept under `data/transit/validation/`.
   - The feed gets a quality badge (good / fair / poor; rules on `/coverage`).
   - `transit.yaml` records publisher, licence, attribution, feed date, service dates, counts and whether fares are in the feed.
   - A feed whose licence has not been read (`licenceReviewed: false`) is never built into a pack.
   - A feed whose own service dates have ended is listed as expired and not used, unless the owner sets `useExpired`. Delhi Metro's file ended on 2025-12-31, so it is off.
   - Repairs to a feed (`fixes`) are recorded in `transit.yaml` and shown on `/coverage`, as the Delhi licence requires.
   - The raw GTFS and the engine data stay out of git and out of `packs/`. The Delhi licence does not allow passing the data on by itself, so the API serves only map file types from `packs/`.
3. **Labels:**
   - Timetable times: **Scheduled** (no live delays yet).
   - Fares from an operator fare table (`fareTable`): **Official**. The table is made from the operator's published fares in `packs/<region>/fares/<feed>.yaml` and built into the pack's `fares.yaml` by `infra/transit/fares.mjs`. The app looks up the first and last station of a ticket (`apps/api/src/transit/fares.ts`) and ignores the engine's own fares. An unknown pair is **Not available**: an engine would add up two shorter tickets, a price nobody pays. The build checks every zone-based fare against the track distance and stops if one does not fit, because Hyderabad's file had 25 such faults.
   - Fares from the feed's GTFS fare files: **Official**. If a feed has no fares, or its fares disagree with the operator's own published fares (`faresDisagree`), the fare is **Not available**, and that option is never ranked on money. Today that is every feed. One ticket that covers several rides is counted once.
   - The door-to-door allowances (below): **Estimated**.
   - Totals: the weakest label of their parts.
   - Every result shows its source, attribution and timetable date.
4. **Door-to-door time (R2):** walk + in-station + ticket + wait + ride.
   - In-station: 4 min per metro or rail ride. Since 2026-12-18 it comes before the first train together with the ticket time, so "leave at" is early enough; at a change it uses up part of the gap between the trains ([ADR-008](ADR-008-guidance-and-on-phone-tracking.md) §10).
   - Ticket: 2 min once per trip that uses metro or rail.
   - Both are ScarRide allowances, documented at `/trust#door-to-door` and linked from each figure. They come from no survey data; they are kept simple until footfall or gate data can calibrate them.
5. **One profile end to end (ADR-002):** a Live request from a Google map session gets `coverage: open-map-only`. Its points come from Google places, which are Google content, and must not be fed to our own engine. The rider is asked to switch to the open map.
6. **Demo mode (ADR-004):** `DemoTransitProvider` lays out made-up lines for each trip near From and To: a direct metro, a bus, and a metro with one change. Metro lines go on past both ends of the trip, for the demo ride (ADR-008, decisions 31 to 33). It uses a regular 05:30–23:30 IST timetable and made-up fare slabs. Every name says "Demo" and every figure is labelled Demo. In demo it fills in where no real timetable exists. It is never built in Live.
7. **Crowd levels:** Not available. DMRC hourly footfall is approval-only; if the owner gets it, it would give an Estimated station crowd level. Nothing is shown until then.
8. **R19 pages:**
   - `/coverage` lists each city's mode, feeds, dates, fares and quality, from `GET /v1/transit/coverage`.
   - `/trust` explains labels, road times, tolls, timetables, fares, door-to-door allowances, demo mode and known limits, and keeps a dated change log.

## Consequences

- Live public transport appears only after the owner downloads the operator files and the licence is reviewed. Until then Live says plainly that the city has no timetables.
- There are two engines to keep up to date. MOTIS needs about 0.6 GB for Delhi and OpenTripPlanner about 0.9 GB for Hyderabad, so both cities run on the dev machine together.
- MOTIS data lives in a Docker volume, because its memory-mapped files fail on a Windows folder mounted into Docker.
- The allowance figures are a simplification. The Trust center says so, and they can change without changing the API.
- Acceptance is the pre-registered test in `docs/plan-phase4.md`: fares, first and last trains, headways and ride times against official sources, entered by hand in `bench/transit/<region>.yaml`.
