# ADR-007: Public transport engine and timetable packs

- Status: Accepted for Phase 4 (owner review with the Phase 4 report)
- Date: 2026-12-18

## Context

Phase 4 adds metro, bus and rapid-rail options (brief R2, R19). ADR-003 picked OpenTripPlanner for public transport. The brief rules: only real, licensed data in Live; no scraping or private APIs; every figure labelled; and when data is missing, say so. The plan in `docs/plan-phase4.md` chose Delhi NCR and Hyderabad because their operators publish official GTFS files. Bengaluru, Mumbai and Chennai have no official open timetable today. Their community feeds are partly built from operators' apps, which the brief rules out.

## Decision

1. **Engine:** OpenTripPlanner 2.10.0, one container per region, reached through its GTFS GraphQL API (`planConnection`). The API names each region's engine in `OTP_URLS` (`region=url,…`). A region uses the engine only when its timetable pack exists (`packs/<region>/<version>/transit.yaml`) **and** a URL is set. Otherwise it gets `coverage: no-timetables`. If OTP is too slow (p95 over 800 ms on the 50-trip test), MOTIS is the planned alternative.
2. **Timetable packs** are built by `infra/transit/build-transit.mjs` from operator downloads listed in `infra/transit/feeds.yaml`:
   - Every feed is checked with MobilityData's GTFS validator. The report is kept under `data/transit/validation/`.
   - The feed gets a quality badge (good / fair / poor; rules on `/coverage`).
   - `transit.yaml` records publisher, licence, attribution, feed date, service dates, counts and whether fares are in the feed.
   - A feed whose licence has not been read (`licenceReviewed: false`) is never built into a pack. Delhi's `LicenceAgreement1.0.pdf` must be read first.
   - The raw GTFS and the OTP graph stay out of git.
3. **Labels:**
   - Timetable times: **Scheduled** (no live delays yet).
   - Fares from the feed's GTFS fare files: **Official**. If a feed has no fares, the fare is **Not available** ("Fare not in the operator feed"), and that option is never ranked on money.
   - The door-to-door allowances (below): **Estimated**.
   - Totals: the weakest label of their parts.
   - Every result shows its source, attribution and timetable date.
4. **Door-to-door time (R2):** walk + in-station + ticket + wait + ride.
   - In-station: 4 min per metro or rail ride.
   - Ticket: 2 min once per trip that uses metro or rail.
   - Both are ScarRide allowances, documented at `/trust#door-to-door` and linked from each figure. They come from no survey data; they are kept simple until footfall or gate data can calibrate them.
5. **One profile end to end (ADR-002):** a Live request from a Google map session gets `coverage: open-map-only`. Its points come from Google places, which are Google content, and must not be fed to our own engine. The rider is asked to switch to the open map.
6. **Demo mode (ADR-004):** `DemoTransitProvider` lays out made-up lines for each trip near From and To: a direct metro, a bus, and a metro with one change. It uses a regular 05:30–23:30 IST timetable and made-up fare slabs. Every name says "Demo" and every figure is labelled Demo. In demo it fills in where no real timetable exists. It is never built in Live.
7. **Crowd levels:** Not available. DMRC hourly footfall is approval-only; if the owner gets it, it would give an Estimated station crowd level. Nothing is shown until then.
8. **R19 pages:**
   - `/coverage` lists each city's mode, feeds, dates, fares and quality, from `GET /v1/transit/coverage`.
   - `/trust` explains labels, road times, tolls, timetables, fares, door-to-door allowances, demo mode and known limits, and keeps a dated change log.

## Consequences

- Live public transport appears only after the owner downloads the operator files and the licence is reviewed. Until then Live says plainly that the city has no timetables.
- Each region's OTP graph needs about 1–3 GB of memory. Only one or two regions can run on the dev machine at a time.
- The allowance figures are a simplification. The Trust center says so, and they can change without changing the API.
- Acceptance is the pre-registered test in `docs/plan-phase4.md`: fares, first and last trains, headways and ride times against official sources, entered by hand in `bench/transit/<region>.yaml`.
