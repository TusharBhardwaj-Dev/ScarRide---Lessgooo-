# Phase 3 report: search and road routing

Date: 2026-12-18. **Status: accepted by the owner as recorded on 2026-12-18**, with the benchmark shortfalls below standing as known limits. Road times stay labelled Estimated.

Brief: "Places, FROM/TO, traffic-aware routes, tolls and toll-free alternative, cost-vs-time slider (R7). *Accept:* routes match the provider within a documented tolerance on a multi-city test set."

**Short version:** The planner works end to end in four cities: real place search, car, two-wheeler and walking routes, toll detection, the toll-free comparison, and the R7 slider. All of it carries Live, Official, Estimated or Demo labels. **The pre-set acceptance test did not pass; the owner accepted the phase as recorded.** Against Google (run 2026-12-18 with your demo key), 3 of 5 pre-set checks pass. Distance agreement (72.5 % within 10 %, need 90 %) and duration agreement (60 % within 20 %, need 80 %) are below the bar. Against OSRM, 4 of 6 pass. Official toll fees could be confirmed for only one plaza.

## What was built

| Area | What works | Labels |
|---|---|---|
| Place search | Search as you type (250 ms pause), keyboard and screen-reader combobox, "Use my location" (asks the browser, checks you're in the chosen city, names the nearest place). Open map: self-hosted Photon on OSM. Google map: Places API (New) through the API. | Results show their source ("OpenStreetMap (Photon)") |
| Trip form | City picker (Delhi NCR, Mumbai, Bengaluru, Chennai), From/To, swap, up to 3 stops, car / two-wheeler / walk, leave now / depart at / arrive by (India time) | n/a |
| Road routes | Open map: self-hosted Valhalla, up to 3 options, turn-by-turn steps in English or Hindi, "leave by" time for arrive-by. Google map: Routes API with traffic (built; not run against real Google). | Times **Estimated** on the open map, with "Live traffic isn't available on this map"; **Live** on Google |
| Tolls | Router says whether a toll road is used. Fees only from `config/tolls/*.yaml`, typed in from the operator's own page, with link, validity and date checked. Plaza list and fee source shown per route. | **Official** for a cited fee; "Toll road: fee not available" otherwise; Google's toll price **Estimated** |
| Toll-free option | When the fastest route uses tolls, a second request avoids them: "Toll-free adds N min, saves ₹X", or "No toll-free route was found". The saving is shown only when the fee is known. | Saving takes the fee's label |
| R7 slider | "What's an hour of your time worth?" (₹0–1,000, default ₹300, shown on screen, kept on the device only) plus optional running cost per km. "Best for you" = lowest money + time at your rate. Each slower option says "N min slower, saves ₹X (₹Y for each extra minute)". A route with an unknown fee is never ranked. | Uses the labelled figures only |
| Map | Routes drawn on the map that produced them (open map or Google, never mixed), selected one on top. Phone order: form, map, results. Desktop: map on the right, sticky. | n/a |
| Safety | Google calls each count against their own cap (all 0 now, so nothing is billed). An open-map answer is never put on a Google map: the API says "switch maps" and the page does. Per-IP limits: 120 searches and 30 route requests a minute. | n/a |

Data (all downloaded with your approval, checksums matched):

| File | Source | Checksum |
|---|---|---|
| India OSM extract, 1.72 GB, 2026-12-17 | Geofabrik | md5 168e4854… matches published |
| Photon India database, 613 MB, 2026-12-15 build | GraphHopper | md5 73ce6f42… matches published |
| Photon 1.3.0 jar, 98 MB | GitHub release | sha256 a89707c0… (size matches release) |
| Map packs Mumbai 23.5 MB, Bengaluru 40.4 MB, Chennai 20.4 MB | Protomaps build 20261216 | sha256 in each `.sha256` |

Setup and rebuild: [maps/routing-services.md](maps/routing-services.md). Decision record: [ADR-006](adr/ADR-006-search-and-road-routing.md).

## Acceptance test: route benchmark

Tolerances were written **before** the first run: [benchmarks/route-tolerance.md](benchmarks/route-tolerance.md). Test set: 80 car routes, 20 per city ([bench/routes/test-set.yaml](../bench/routes/test-set.yaml)). Full results: [benchmarks/phase3-routes.md](benchmarks/phase3-routes.md).

**Result against OSRM (same OSM data): FAIL, 4 of 6 checks pass.**

| Check | Result | Required | Pass |
|---|---|---|---|
| Route found by both | 80 / 80 | 80 / 80 | yes |
| Distance within 10 % | 77.5 % of routes | ≥ 90 % | **no** |
| Median distance difference | 2.5 % | ≤ 5 % | yes |
| Duration within 25 % | 11.3 % of routes | ≥ 80 % | **no** |
| Toll-road answer agrees | 91.3 % | ≥ 85 % | yes |
| Valhalla p95 speed | 51–97 ms (two runs) | ≤ 500 ms | yes |

What the failures mean:

1. **Durations:** on the same paths (distances within a few percent), Valhalla's times are 1.6–2× OSRM's in every city. OSRM's car profile is known to be optimistic in dense cities. Connaught Place → India Gate (4.2 km) is 6 min in OSRM, which is 42 km/h through central Delhi, and 12 min in Valhalla. So this comparison can't tell which is closer to reality. Only a real-world reference can (Google without traffic, or measured trips).
2. **Distance:** most gaps over 10 % are Valhalla choosing faster, bigger roads where OSRM takes shorter streets. Examples: Outer Ring Road for BTM → Hennur (27 vs 17 km), the Sea Link for CSMT → Airport, the toll bypass for Tambaram → Poonamallee. These are reasonable fastest-route choices, but they count against the bar as written.
3. **A real bug the benchmark caught, now fixed:** CSMT → Gateway of India came back as a 22 km car trip via the Elephanta ferry, because the stop snapped onto the ferry line at the jetty. Cars and two-wheelers now never use passenger ferries (unit test added). The route is now 2.3 km.

### Against Google (the provider), 2026-12-18: FAIL, 3 of 5 checks pass

Run by the owner with a Google Maps Platform demo key (80 Compute Routes calls, no charge; the key was never seen by Claude or stored). Google's `staticDuration` (no live traffic) is the reference, so both sides are traffic-free. Full results: [benchmarks/phase3-routes-google.md](benchmarks/phase3-routes-google.md).

| Check | Result | Required | Pass |
|---|---|---|---|
| Route found by both | 80 / 80 | 80 / 80 | yes |
| Distance within 10 % | 72.5 % of routes | ≥ 90 % | **no** |
| Duration within 20 % | 60.0 % of routes | ≥ 80 % | **no** |
| Toll-road answer agrees | 90.0 % | ≥ 90 % | yes |
| Valhalla p95 speed | 125 ms | ≤ 500 ms | yes |

| City | Median distance difference | Median duration difference | Toll answer agrees |
|---|---|---|---|
| Delhi NCR | 3.2 % | 10.5 % | 17 / 20 |
| Mumbai | 5.0 % | 27.4 % | 18 / 20 |
| Bengaluru | 4.2 % | 19.6 % | 19 / 20 |
| Chennai | 2.9 % | 12.5 % | 18 / 20 |

What it shows:

1. **Durations are much closer to Google than to OSRM** (60 % within 20 %, against 11 % within 25 % for OSRM). Delhi and Chennai are close, Mumbai is furthest off. The run did not record whether we are faster or slower than Google; the next run will (city medians only).
2. **The distance misses follow one pattern:** our engine picks ring roads, expressways and toll bypasses even when they add a lot of distance (BTM → Hennur, Tambaram → Poonamallee, Noida Sector 62 → Pari Chowk, Ghatkopar → Chembur). Google's routes are shorter. Valhalla weighs big roads more heavily than Indian city traffic justifies.
3. **Toll answers** agree on 72 of 80 routes, exactly at the bar.

**How Google data is kept:** per route, only our own figures and "within tolerance: yes/no". Differences appear only as medians over 20 routes, so no Google figure can be worked out from the report. The first version of this report listed each route's exact difference, which would have allowed that. It was corrected the same day, before any commit.

### Calibration attempt from open data, 2026-12-18: no change

You chose to calibrate from open city data rather than Google. Google's terms (§3.2.3(c)) forbid creating content from Google results, so the Google comparison can only measure, never tune.

1. **City speed corrections: not applied.** The official figures found are peak-hour surveys of congested corridors:
   - Mumbai: about 20 km/h peak, 27 km/h off-peak ([MCGM Comprehensive Mobility Plan](https://portal.mcgm.gov.in/irj/go/km/docs/documents/MCGM%20Department%20List/Roads%20and%20Traffic/Docs/CMP%20for%20Greater%20Mumbai/Executive%20Summary/Executive%20Summary.pdf)).
   - Bengaluru: 11 km/h for private vehicles on major corridors ([CMP 2020](https://data.opencity.in/dataset/f905b8fa-1ee5-4b7d-929b-c9a41f18c2f0/resource/6c25f042-62e3-400a-bab6-f3daa9728991/download/58f2bd6c-2b93-4300-8a14-2929430dcc34.pdf)).
   - Chennai: 17 km/h at peak (CUMTA CMP; only an unofficial copy was found).
   - Delhi: no official figure found.

   They come from different years and methods. Applied to whole trips, they would make every time far slower, including expressways, and move us further from a traffic-free reference.
2. **Route choice: rule applied, no candidate qualified.** The rule was fixed and committed before measuring ([route-choice-tuning.md](benchmarks/route-choice-tuning.md)): 48 separate tuning routes, our own engine's figures only. Result ([route-choice-tuning-result.md](benchmarks/route-choice-tuning-result.md)):
   - `use_distance` up to 0.4 barely changes routes.
   - 0.5 cuts the typical detour from 7.2 % to 4.8 % at no time cost, but the worst 10 % stay 19.3 % longer than the shortest route (the rule needed 15 %).
   - The setting stays at 0. The bar was not moved after seeing the result.

Because nothing changed, a second Google run would repeat the first, so it was not requested.

## Tolls: what could be confirmed

| Plaza | Fee | Source |
|---|---|---|
| ECR Toll Plaza, Uthandi (Chennai) | Car ₹50 one way, two-wheelers exempt. **Official.** | TNRDC toll rates page, read 2026-12-17 |
| ECR Toll Plaza, Kovalam (Chennai) | Not available | Same page gives one rate for the stretch and mentions passes for "crossing only one plaza"; whether a trip through both pays once or twice isn't stated |
| OMR plazas (ITEL, Chennai) | Not available | TNRDC's ITEL card (car ₹33, from 1 July 2022) doesn't say which plazas it covers or how fees add up; ITEL's own site shows a hosting default page |
| All NHAI plazas (Kherki Daula, Electronic City, Attibele, Hoskote, Devanahalli, Nelamangala, Sriperumbudur, Vanagaram…) | Not available | tis.nhai.gov.in timed out from this network every time (browser and fetch, several tries); nhai.gov.in itself loads |
| Bandra–Worli Sea Link (MSRDC), Atal Setu (MMRDA) | Not available | msrdc.in and mmrda.maharashtra.gov.in failed certificate checks |

News reports and toll-calculator sites give figures for most of these, but I did not use them: your decision was official notices only.

## Checks run

**Unit tests:** 123 pass (geo-core 21, design-tokens 31, config 22, map-platform 14, api 35).

**End-to-end:** 214 passed, 38 skipped (mode-specific and evidence-only), 0 failed. Live and Demo × phone and desktop × light and dark, plus the serial admin project. New planner tests:
- the form asks for both places;
- a car trip shows route cards with **Estimated** (Live) or **Demo** (Demo) labels, draws routes on the map, and passes axe;
- the Chennai toll trip shows the toll-free comparison and re-ranks with the slider.

Zero axe WCAG 2.2 A/AA violations with results on screen. Live tests run against the real Photon and Valhalla containers; Demo against the simulated Google stand-in.

**Lighthouse 13.9, home page** (headless, local): mobile 69 / 100 / 100 / 100 (FCP 1.1 s, TBT 4.7 s), desktop 71 / 100 / 100 / 100 (FCP 0.3 s, TBT 0.9 s). Same range as Phase 2. The planner adds no measurable cost; the map start-up is still the drag.

**Screenshots:** [evidence/phase3/](evidence/phase3/), 24 images. Search, routes and full page, for each of the 8 combinations. Live uses a Chennai toll trip; Demo uses a Delhi trip on the simulated Google map.

## Fixed along the way

- **Sessions ended too early:** the API dropped a map session as soon as the map reported it had loaded, so place search failed on a working map. Sessions now stay valid. An expired one gets its own answer (`session-expired`) and the page renews it on the same map instead of abandoning it.
- **Google stand-in routes never matched** (`\:` instead of Fastify's `::` for a literal colon). A test now calls the stand-in at Google's real paths.
- **MapLibre's controls** (zoom buttons, map title) are now in Hindi when the site is.

## Not done, deviations and risks

- **Acceptance not met** (above), against both OSRM and Google. You decide how to close it; options are below.
- **Real Google only partly verified:** the benchmark called Compute Routes with your demo key. The app's own Google adapters (Places, Routes with traffic, toll prices) have not run against real Google. The demo key is for prototyping only (Google's terms forbid production use), so the app's Google caps stay at 0.
- **Live traffic:** none on the open map, as designed. The brief's "traffic-aware routes" holds only on the Google profile.
- **Toll fees are sparse:** one official fee. NHAI's site has to be reachable to go further.
- **Two-wheeler** routes use Valhalla's motorcycle costing, which is not tuned for Indian two-wheelers. Not separately benchmarked.
- **Saved places and recent trips** were left out: they would store personal data, which needs your OK (brief §13.6).
- **Running the open profile** needs three containers and about 1 GB of routing data plus 830 MB of search data per environment. Hosting isn't set up (no cloud resources created).
- **Data refresh** is manual (monthly download and rebuild, then the benchmark again).

## What you need to decide or provide

1. **How to settle the acceptance test** (Google comparison and open-data calibration done):
   - **(a) Accept as recorded**, with the shortfalls listed under risks; routes stay labelled Estimated.
   - **(b) Calibrate on real trips:** you (or people you choose) log a few dozen real drives (start, end, time taken), and I calibrate on those, then one final Google measurement. This stores location data, so it needs your explicit OK.
2. **Tolls:** check whether tis.nhai.gov.in opens for you. If it does, I'll read the plaza pages there and enter the fees.
3. **Open Phase 0 items still pending:** maskable icon (Q2), GitHub repo (Q4), Hindi reviewer (Q5).
