# ScarRide - Lessgooo! — Phase 4 plan: transit engine and region packs

Date: 2026-12-18 · Status: **approved as planned and, once built, accepted as recorded on 2026-12-18** ([report](phase4-report.md)) · Brief: [BRIEF.md](BRIEF.md) §12

> **Phase 4, Transit engine and region packs.** GTFS/OSM ingest for the first regions (chosen by data availability), fares, transfers, crowd estimates, coverage and Trust pages (R19), door-to-door time (R2). *Accept:* verified against official timetables and fares per region.

## 1. What Phase 4 delivers

- **Region packs with timetables:** fetch, validate, quality-score and publish official GTFS feeds as packs ([data-pack-format.md](data-pack-format.md)), each with its licence, attribution and check date.
- **Transit routing:** OpenTripPlanner 2 per region (ADR-003), behind a `TransitProvider` interface in `geo-core`, with a speed gate.
- **Metro, bus and rapid-rail options in the planner,** next to the Phase 3 road options. Walking to and from stops is included. Auto or cab to the station waits for Phase 6, which brings auto and cab fares.
- **Fares:** from the feed's fare files, or from official fare tables entered by hand with source and date. Labelled Official or Scheduled; otherwise "Fare not available".
- **Transfers,** with "Fewest changes" and "Least walking" filters.
- **Door-to-door time (R2),** shown as a breakdown bar: walk, in-station walk, ticketing, waiting and riding. Each part carries its own label.
- **Crowd levels:** only from real data (see §4). Otherwise "Crowd level not available". Demo mode shows labelled simulated crowding.
- **Trust center (R19) and Coverage page:** how times and prices are computed, every source with its licence and attribution, data quality by region, a change log, and known limits, including the Phase 3 route benchmark.
- **Demo region pack:** a small synthetic GTFS network, loudly labelled, so Demo mode shows transit everywhere.

**Not in Phase 4:**
- Live delays (GTFS-Realtime) and departure boards: Phase 7.
- First-timer station guidance and live tracking: Phase 5.
- Auto and cab legs: Phase 6.
- Long-distance and suburban rail: Phase 7.

## 2. What open data exists (checked 2026-12-18)

Only operator-published data counts. Feeds scraped from apps, or rebuilt by third parties from operators' apps, are excluded (brief §2: no scraping, no private APIs).

| Region | Data | Publisher and terms | Use in Phase 4 |
|---|---|---|---|
| **Delhi NCR** | Delhi Metro GTFS (DMRC); DTC and cluster bus GTFS with fares; Namo Bharat rapid rail GTFS (NCRTC); metro gate locations | [Delhi Transport Stack](https://delhi.transportstack.in/data-services) (Transport Department, Delhi Government). Marked "Open" and "Free". Its [terms of use](https://delhi.transportstack.in/termsofuse) require users to state the content, intent and manner of use, and leave each dataset to its own licence (`LicenceAgreement1.0.pdf`, **not yet read**: it needs a download, and you have to register). The metro feed was last updated 2024-12-02, so it may miss newer stations. | **Yes, first region** |
| **Hyderabad** | Hyderabad Metro GTFS (schedules, fares, routes, stops) | [HMRL open data](https://hmrl.co.in/open-data/): free, commercial use allowed, attribution "Contains data provided by Hyderabad Metro Rail Ltd." required. Downloaded through a Google Form, which may ask for personal details. | **Yes, proposed second region** (new region with a road pack) |
| **Kochi** | Kochi Metro GTFS | [KMRL open data](https://kochimetro.org/open-data): commercial use allowed, attribution "Contains data provided by Kochi Metro Rail Limited". Last update unknown; catalogues show a 2025 fetch. | Optional third region, only if the feed is current |
| Bengaluru | Bus and metro GTFS were announced in 2024; no official download found | — | Road options only; coverage page says so |
| Mumbai | No official bus or metro GTFS found | — | Road options only |
| Chennai | No official GTFS found; community feeds are partly scraped from operators' apps | — | Road options only |

Where no timetable exists, ScarRide shows road options and an honest "Public transport timetables not available for this city yet". It never guesses a timetable.

## 3. How it is built (vertical slices, each tested and shown on phone and desktop, both themes, Live and Demo)

1. **Pack pipeline.**
   - `infra/packs/`: fetch, unpack, validate with MobilityData's GTFS validator (Docker), score quality, write the manifest with source, licence, attribution and checksums, then publish.
   - Feeds that need registration are downloaded by you and dropped into `data/_downloads/`. The pipeline never logs in for you.
   - Quality badge per region: feed age, validator errors, coverage of stops and fares.
2. **Transit engine.**
   - OTP2 in Docker, one graph per region (GTFS + OSM extract), plus a `TransitProvider` adapter and API endpoint.
   - **Speed gate:** p95 ≤ 800 ms on the region test set. If OTP2 misses it, I evaluate MOTIS and record the numbers in ADR-007.
   - The OSRM container from Phase 3 (benchmark only) is stopped to free memory.
3. **Fares.**
   - GTFS fare files where present.
   - Otherwise `packs/<region>/fares/<operator>.yaml`, entered by hand from official fare notices with link and date (like the toll tables).
   - Smart-card discounts and free bus travel for women are shown as notes when an official notice states them. They are applied only if you choose a fare type in settings.
4. **Journey composer and door-to-door time (R2).**
   - Transit plus walking, compared with the existing road options.
   - The breakdown bar uses these parts and labels:
     - Walk and ride times: Scheduled, from the timetable.
     - Waiting: Scheduled, from the timetable's departure gap at that time.
     - In-station walk: Estimated, from official gate locations where available, otherwise a documented allowance.
     - Ticketing: Estimated, a documented allowance.
   - The total takes the weakest label.
5. **Planner UI.**
   - Metro, bus and rapid-rail mode chips. Result cards with line colours, number of changes and fare chip. Step timeline. The breakdown bar.
   - Filters: Fewest changes, Least walking. Transit routes drawn on the open map.
   - Hindi strings, axe checks, evidence screenshots.
6. **Crowd levels.** See §4.
7. **Trust center and Coverage page (R19).**
   - Public pages linked from the menu and Limits & Disclaimers.
   - Content: per region, sources, licences, required attribution text, feed dates and the quality badge. How each figure is computed. Change log. Known limits.
8. **Demo pack.** A synthetic "Demo City" GTFS network with simulated delays and crowding, and the Demo banner, never loaded in Live mode.
9. **Acceptance run and Phase 4 report.**

New ADR: **ADR-007 Transit engine and region packs** (engine choice with benchmark numbers, pack pipeline, fare model, door-to-door allowances).

## 4. Crowd estimates: honest options

- **Delhi Metro:** DMRC's hourly station footfall is on the Delhi Transport Stack, but it is "Approval-based". If you apply and DMRC approves, I'll turn it into a documented, labelled Estimated crowd level by station and hour. Until then: "Crowd level not available".
- **Other regions:** no crowd data found, so "Not available".
- I won't build a crowd model from guesses (brief §2).

## 5. Acceptance test (pre-registered before any run)

For each region, reference values are taken by hand from official sources: the operator's published timetable, fare chart or fare calculator. Each value gets its URL and the date it was checked. Nothing is fetched automatically from operator websites.

| Check | Sample per region | Pass |
|---|---|---|
| Fare between two stations or stops | 20 station pairs (metro), 10 trips (bus) where present | **100 %** equal to the official fare |
| First and last departure per line and direction | every line | within 1 min for ≥ 95 % |
| Departure gap (frequency) at peak and off-peak | 2 time bands per line | within 1 min of the published value for ≥ 90 % |
| Station-to-station ride time | 20 pairs | within max(2 min, 10 %) for ≥ 90 % |
| Transit planner speed (OTP2) | 50 trips | p95 ≤ 800 ms |

The pass marks are fixed before any run. If the official feed disagrees with the operator's own website, for example because the feed is out of date, the test fails and the report says so; it isn't adjusted. Reference values go in `bench/transit/<region>.yaml`, and results go to `docs/benchmarks/phase4-transit.md`.

## 6. Downloads and resources (all free, local)

- OpenTripPlanner 2 Docker image (about 400 MB) and MobilityData GTFS validator image (about 300 MB).
- GTFS feeds: Delhi (3 feeds, small), Hyderabad and optionally Kochi (each under 5 MB).
- Hyderabad and Kochi road packs: extracted from the India OSM file already downloaded, plus clipped PMTiles base maps. No new large download.
- No paid APIs and no cloud resources. No personal data is stored.

## 7. Risks

- **Licence PDF unread:** Delhi's dataset licence (`LicenceAgreement1.0.pdf`) is only available after registration. If it forbids public app use, Delhi drops out and Hyderabad becomes the first region.
- **Stale feeds:** Delhi Metro last updated 2024-12-02. Newer stations will be missing, and the acceptance test will likely catch it. The app shows the feed date on every transit result.
- **Memory:** OTP2 for Delhi NCR may need 3–4 GB; Docker has 7.6 GB. I'll measure it and stop the OSRM container first.
- **Fare rules:** DMRC fares depend on distance, day (Sunday and holiday fares) and payment method. Whatever the fare files don't cover is entered by hand, or shown as "Fare not available" for that case.
- **Coverage:** three of the four Phase 3 cities have no official transit timetable, so most users there will see road options only until operators publish data.

## 8. What I need from you

1. **Approve the Phase 4 plan.**
2. **Choose the regions:** Delhi NCR + Hyderabad (recommended), Delhi NCR only, or add Kochi.
3. **Register on the Delhi Transport Stack** (account creation is yours), accept the dataset licence, and download the three static GTFS files and the gate-location file into `data/_downloads/delhi/`. I'll then read the licence and report before using the data.
4. **Hyderabad:** fill HMRL's Google Form yourself (it may ask for your details) and save the GTFS zip into `data/_downloads/hyderabad/`.
5. **Optional:** apply on the Delhi Transport Stack for DMRC's approval-based hourly footfall data, for real crowd estimates.
