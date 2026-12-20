# Integration matrix

Last reviewed: 2026-12-17 (Phase 2: map rows updated). Owner: tech lead.

**Read this first.** Nothing in this file is verified yet. Every row below is a *candidate* written from general knowledge of the provider. Before an adapter may run in `live` mode for any region, its row must reach status `verified` with a dated link to the terms we checked and the person who checked them. Until then the adapter runs in `demo` or `off`, and the UI says so.

## Status values

| Status | Meaning | Allowed adapter modes |
|---|---|---|
| `candidate` | Listed, not researched | `demo`, `off` |
| `researching` | Terms, pricing and coverage being read | `demo`, `off` |
| `needs-agreement` | Usable only with a signed partnership/licence we do not have | `demo`, `off` |
| `verified-sandbox` | Terms read, keys work against sandbox/test data | `demo`, `off`, `live` in non-prod only |
| `verified` | Terms read and recorded, production keys/licence in place, contract tests pass | all |
| `rejected` | Terms or quality rule it out; reason recorded | `off` |

## Legend for the columns

- **Auth:** how we authenticate.
- **Quota / cost:** what we know about limits and price. "Verify" means we must read the current price page; prices change and must not be copied from memory.
- **Caching:** what the terms let us store and for how long.
- **ToS limits:** the rules most likely to bite us.
- **Fallback:** what the user sees if this is `off` or failing.

---

## 1. Maps, geocoding, places, road routing, traffic

### 1.1 Google Maps Platform (Profile G)

| Field | Value |
|---|---|
| APIs | Maps JavaScript API (map + traffic layer), Places API (New) Autocomplete + Details, Routes API `computeRoutes` / `computeRouteMatrix` (traffic-aware, `TRANSIT` mode, `extraComputations: TOLLS`, `avoidTolls`), Geocoding API |
| Auth | API key restricted by HTTP referrer (browser) and by IP (server); separate keys per environment |
| Quota / cost | Pay-as-you-go per SKU with a monthly free allowance per SKU. India-billed pricing differs from global. **Verify current SKU prices before enabling.** Owner approval required before any billable key is created (brief §13.6). |
| Caching | Generally no caching of Places/Routes content beyond what the terms allow; `place_id` may be stored. **Verify the exact clauses** and record them in ADR-002. |
| ToS limits | Google content shown on a map must be on a Google map; no mixing with other base maps; attribution and logo required; no pre-fetching or bulk export. |
| Toll data in India | Routes API returns toll info for supported countries. **Verify India coverage and accuracy** against NHAI fee tables on a test set. |
| Transit in India | Coverage varies by city. **Verify per region**; never assume. |
| Fallback | Profile O (MapLibre + OSM) with "Using alternate map" notice |
| Status | `candidate`. Adapter built (Phase 2) and tested only against a simulated script; no key exists and the budget cap is 0, so nothing can be billed. |

### 1.2 Open stack (Profile O)

| Component | Choice | Licence | Notes | Status |
|---|---|---|---|---|
| Renderer | MapLibre GL JS 6.22 | BSD-3 | WebGL; raster fallback still to build | `verified-sandbox` (licence file checked 2026-12-17) |
| Base data | OpenStreetMap | ODbL 1.0 | Attribution "© OpenStreetMap contributors" shown on the map and on the Attributions page; share-alike applies to derived *databases* we publish | `verified-sandbox` (in use in dev/test; legal review pending) |
| Tiles | Protomaps basemap as PMTiles, self-hosted (served by our API locally; object storage + CDN later) | ODbL data, BSD tools; fonts Noto Sans (OFL) | One PMTiles file per region pack; same file powers offline. Delhi NCR pack 2026.12.0 from build 20261216, sources in `packs/in-dl-ncr/2026.12.0/manifest.yaml` | `verified-sandbox` (legal review pending) |
| Road routing | Valhalla (self-hosted, `infra/routing/`); OSRM only as benchmark reference | MIT / BSD-2 | Car, two-wheeler (motorcycle costing), walk; `exclude_tolls` for the toll-free option; no live traffic, so times are Estimated. Graph from Geofabrik India extract 2026-12-17 (md5 checked), 4 cities | `verified-sandbox` (Phase 3; benchmark in `docs/benchmarks/`) |
| Geocoding | Photon 1.3.0, self-hosted (search-as-you-type and reverse) | Apache-2.0 (software), ODbL (data) | GraphHopper's Photon India database (2026-12-15 build, md5 checked); runs in a container. Nominatim not needed so far | `verified-sandbox` (Phase 3) |
| Live traffic | None in open data | n/a | Show "Live traffic not available on this map" honestly; later: consented probe data (brief §3.4) | n/a |

Fallback for the whole profile: list and step view without a map (brief §3.3).

### 1.3 India-native (Profile I, evaluation only)

| Provider | What to evaluate | Status |
|---|---|---|
| Mappls (MapmyIndia) | Map SDK for web, search/geocoding (incl. eLoc), routing with traffic, toll info, India boundary compliance, pricing, SLA, caching terms | `researching` in Phase 2 |
| Ola Maps (Krutrim) | Tiles, places, routing, traffic, free-tier terms, SLA, boundary compliance | `researching` in Phase 2 |

Findings go in ADR-005 (to be written in Phase 2). Neither is used until that ADR is accepted.

---

## 2. Transit: metro, bus, suburban rail

No city is assumed. Each region pack lists its own sources (see `docs/data-pack-format.md`). The candidates below are where to look first; every one needs its licence read and recorded.

| Source | Data | Format | Licence to verify | Status |
|---|---|---|---|---|
| Delhi Transport Stack (delhi.transportstack.in) | **In use:** DTC and cluster buses (dated 2026-11-13), NCRTC Namo Bharat (dated 2024-12-02, 7 of 16 stations served). **Not in use:** DMRC metro, whose service dates ended 2025-12-31. Metro gate locations kept for Phase 5. No file has fares | GTFS | Licence 1.0, read 2026-12-18: free, app use and derivatives allowed, attribution required, changes must be stated, data not passed on by itself, defects to be reported, no logos | `in use` (Phase 4, ADR-007) |
| Hyderabad Metro Rail (HMRL) | Metro schedules (dated 2026-12-01). Fares in the file are out of date, so fares come from the operator's published notices (checked 2026-12-18) | GTFS | Free, commercial use allowed; attribution "Contains data provided by Hyderabad Metro Rail Ltd."; download via the operator's form (owner) | `in use` (Phase 4, ADR-007) |
| DMRC hourly footfall | Station entries/exits by hour | CSV | Approval-based (owner may apply) | `candidate` (crowd levels) |
| Kochi Metro (KMRL) | Metro schedules | GTFS | Attribution "Contains data provided by Kochi Metro Rail Limited"; check the feed is current | `candidate` (optional Phase 4 region) |
| BMTC / BMRCL (Bengaluru) | Bus and metro schedules | GTFS (verify availability) | No official open GTFS found (Dec 2026) | `not available` |
| Other operators (Mumbai, Chennai, Kolkata, Pune, Ahmedabad, Lucknow, …) | Varies | GTFS where published; otherwise OSM relations | Per operator. Mumbai and Chennai: no official open GTFS found (Dec 2026); Chennai community feeds are partly taken from operator apps, so they are ruled out | `candidate` |
| OpenTripPlanner 2.10 | Public transport routing engine (self-hosted), Hyderabad | Software | LGPL-3.0 | `chosen` (ADR-007) |
| MOTIS 2.11.4 | Public transport routing engine (self-hosted), Delhi and nearby cities | Software | MIT | `chosen` (ADR-007) |
| MobilityData GTFS validator | Feed checks for the quality badge | Software | Apache-2.0 | `chosen` (ADR-007) |
| data.gov.in | Some transport datasets | CSV/JSON | Government Open Data Licence – India (verify per dataset) | `candidate` |
| OpenStreetMap | Metro lines, stations, entrances (`railway=subway_entrance`), indoor where mapped | OSM | ODbL | `candidate` |
| Google Routes `TRANSIT` | Itineraries where Google has the feed | API | Google ToS (Profile G only) | `candidate` |

Fallback: scheduled times labelled "Scheduled"; OSM-only networks labelled "May be incomplete"; no data → "Not available in this region yet".

Fares: from operator fare tables or GTFS `fare_*` files only. If a region has no fare source, fares show "Not available", never a guess, unless an estimate model for that operator is documented in the Trust center and labelled Estimated.

---

## 3. Indian Railways (long-distance and unreserved)

| Item | Approach | Status |
|---|---|---|
| Timetables | None usable found (2026-12-20). Railway material may be copied only with permission asked by mail. The data.gov.in timetable dates from about 2015 and its site refuses automated readers, so its licence is unchecked. Needs a licensed provider; plugs in through `RailProvider`. | `needs-agreement` |
| Live running status | No public official API known. Only via a licensed provider. We link to the railways' enquiry site (NTES). | `needs-agreement` |
| Reserved tickets | Link to irctc.co.in. Third-party booking needs an IRCTC agreement we do not have. | deep link only |
| Unreserved tickets | Counter, ticket machine, or the RailOne app. UTS closed on 1 March 2026 (newsonair.gov.in). RailOne's store link is unchecked, so we name the publisher, CRIS. | guidance only |
| Platform numbers | Only from a licensed source. Omitted in Live. | `needs-agreement` |
| Stations | OpenStreetMap, ODbL (`packs/<area>/osm-places.json`). | in use |
| Links to railway sites | Their terms may ask for written consent to link. | for legal review |

---

## 4. Cabs, autos, bike taxis

| Provider | Live approach | What we can do without a partnership | Status |
|---|---|---|---|
| Uber | Partner API only if granted | Public universal deep link to open the app with pickup/drop filled; no prices or ETAs. The link is built but hidden until the owner sets `UBER_CLIENT_ID` (format read 2026-12-20 on developer.uber.com) | `needs-agreement` |
| Ola | Partner API only if granted | Deep link if officially documented (verify) | `needs-agreement` |
| Rapido | Partner API only if granted | Verify whether any official deep link exists | `needs-agreement` |
| Namma Yatri and other ONDC mobility sellers | Beckn/ONDC as a buyer app (BAP) | Requires ONDC network-participant registration and certification | `needs-agreement` |
| Rate-card estimate model | Government-notified auto/taxi fares per city + published provider rate cards | Shown as "Estimated ₹X–Y", sources listed per city | `candidate` |
| Demo Cab Network | Simulator (`cab-demo` adapter) | Labelled Demo everywhere | built in Phase 6 |

Driver counts and "cabs nearby" are never shown in Live mode unless a partner supplies them. Without one: "Availability: Good / Moderate / Low (estimated)" with the method in the Trust center, or nothing.

---

## 5. Tolls

| Source | Use | Status |
|---|---|---|
| Google Routes toll info | Profile G only | `candidate` |
| NHAI toll plaza fee information (tis.nhai.gov.in) | Hand-entered toll table per region (`config/tolls/`), with link, validity and date checked; no scraping | `researching` (site timed out from our network on 2026-12-17, so no fees entered yet; NHAI plazas show "fee not available") |
| State highway authorities | Same, per state. TNRDC (Tamil Nadu) toll page read 2026-12-17: ECR Akkarai–Mahabalipuram entered. MSRDC and MMRDA sites failed certificate checks | `verified-sandbox` (TNRDC ECR only) |
| Mappls toll info | Profile I, if adopted | `researching` |

Fallback: Google's toll price is labelled Estimated; otherwise "Toll road: fee not available". Fees from news reports or third-party toll calculators are not used.

---

## 6. Alerts, weather, disruptions (R6, R13)

| Source | Data | Status |
|---|---|---|
| NDMA SACHET (Common Alerting Protocol feeds) | Official disaster/weather alerts by area | `candidate` |
| India Meteorological Department (IMD) | Rain warnings, nowcasts (API access needs registration, verify) | `candidate` |
| Operator service notices (metro/bus/rail) | Closures, diversions | per operator |
| City traffic police advisories | Diversions, events | per city, usually manual entry by moderators |
| User hazard reports | Waterlogging, closures | built in Phase 8 with moderation |

---

**Phase 8 status (2026-12-20):** official notices are entered by hand with their source. The CAP 1.2 reader is built but off: no reuse terms found for the IMD or NDMA feeds (ADR-012). Rider reports appear after moderation. Helplines: National Commission for Women page, checked 2026-12-20.

## 7. Language, speech, identity

| Capability | Candidate | Status |
|---|---|---|
| UI translation | Own message catalogues (ICU MessageFormat), human-reviewed | n/a |
| Transliteration search | AI4Bharat IndicXlit (open model, run server-side) or Bhashini APIs (registration) | `candidate` |
| Text-to-speech / voice search | Browser Web Speech API, in use since Phase 5: on-phone voices only, voice search asks first (ADR-008, decisions 26 to 29); Bhashini as optional server path | `candidate` |
| Phone OTP | An Indian SMS gateway. **SMS to Indian numbers requires TRAI DLT registration** of the sender ID and templates before launch. | `needs-agreement` |
| Google sign-in | Google Identity Services (OIDC) | `candidate` |

---

## 8. Open mobility (R8)

| Item | Approach | Status |
|---|---|---|
| Beckn protocol | Open specification. Buyer client built (`packages/open-mobility`: search, select, init, confirm, status, cancel, signed requests) and tested only with our own mock network (ADR-010) | `candidate` |
| Mock gateway + mock BPPs | Our own services for demo and contract tests | built in Phase 6 |
| ONDC mobility network | Real participation needs registration, certification and agreements. Do not claim support until done. ondc.org lists metro tickets as live in several cities (read 2026-12-20); ScarRide is not registered. | `needs-agreement` |

---

## Partner API

| Item | Approach | Status |
|---|---|---|
| ScarRide Partner API v1 (cabs, tickets, trains) | Contract, sandbox and conformance suite in `packages/provider-contract` (ADR-013). A cab company that speaks it needs only configuration. | `verified-sandbox` against our own sandbox; no company has connected |
| Agreements | `config/agreements.yaml`, shown in the admin console | in use |

---

## Change log

- 2026-12-17: First version, all rows `candidate`/`researching`/`needs-agreement`. No integration verified.
