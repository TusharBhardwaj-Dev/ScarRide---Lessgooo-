# Phase 4 report: public transport and region packs

Date: 2026-12-18. **Status: built, waiting for the owner's decision. The pre-set acceptance test did not pass.**

Brief: "Transit engine and region packs. GTFS/OSM ingest for the first regions (chosen by data availability), fares, transfers, crowd estimates, coverage and Trust pages (R19), door-to-door time (R2). *Accept:* verified against official timetables and fares per region."

**Short version:** Public transport works in Live mode for Hyderabad (metro) and Delhi NCR (buses and part of Namo Bharat), from the operators' own files. Speed passes in both cities. **Fares fail in both, so the app shows none. Delhi Metro is missing, because the file published for it ended on 31 December 2025.**

## What was built

| Area | What works | Label |
|---|---|---|
| Trips by metro, bus and rail | Up to 5 options with changes, walking and stops passed; leave now, depart at, arrive by | Times **Scheduled**; no live delays |
| Door-to-door time (R2) | Walk, in-station, ticket, wait and ride, in one bar | Allowances **Estimated** |
| Fares | "Fare not available" in every Live city today (see below) | Not available |
| Coverage page (R19) | Each city's files, dates, quality, what we changed and known gaps | n/a |
| Trust center (R19) | How each figure is worked out, known limits, dated change log | n/a |
| Demo mode | Made-up network for each trip, always labelled | **Demo** |
| Crowd levels | Not built: the only official source (DMRC footfall) needs approval | Not available |

## The files you downloaded

| File | Used? | Dated | What we found |
|---|---|---|---|
| Hyderabad Metro | Yes | 2026-12-01 | Clean. Fares disagree with the operator's own calculator |
| Delhi buses (DTC and cluster) | Yes | 2026-11-13 | 2,574 routes. No fares, although the dataset page says they are included |
| Namo Bharat (NCRTC) | Yes | 2024-12-02 | Trains for only 7 of its 16 stations, Sahibabad to Modinagar North. No fares |
| Delhi Metro (DMRC) | **No** | 2024-12-02 | Service dates ended 2025-12-31; 558 validator errors; no fares |
| Delhi Metro gate locations | Kept for Phase 5 | 2024-12-02 | Station entrances, useful for metro guidance |
| Delhi licence (PDF) | Read | n/a | Allows use in an app, with credit and with our changes stated. The data may not be passed on by itself |

The licence check found a real problem, now fixed: the API would have served any file in the packs folder, including operators' raw data. It now serves map files only.

## Acceptance test

Full results: [benchmarks/phase4-transit.md](benchmarks/phase4-transit.md).

| Check | Hyderabad | Delhi NCR |
|---|---|---|
| Fares, 100 % equal | **FAIL**, 0 of 20 | **FAIL**, no fares |
| First and last trains, ≥ 95 % within 1 min | **FAIL**, 22 of 24 | Not run |
| Frequency | Not run | Not run |
| Ride times | Not run | Not run |
| Speed, p95 ≤ 800 ms | PASS, 199 ms | PASS, 138 ms |

"Not run" means no official published figure was found to compare with. **The brief's bar, "verified against official timetables and fares per region", is therefore not met in either city.**

Delhi first failed the speed check at 2,267 ms. As the plan set out, MOTIS, another open-source planner, was tested and now runs Delhi. Hyderabad stays on OpenTripPlanner.

## Tests

- Unit tests: 21 shared library, 22 config and 54 API tests pass, including one against a running OpenTripPlanner. Lint and type checks are clean.
- Browser tests, phone and desktop, both themes, Live and Demo: the last full run had 243 passes and 3 failures, on a PC with under 1 GB of memory free. Two were Live trip tests that ran out of time; both passed 3 of 3 repeats on a lighter load. The third was the Hindi switch test, which also failed once in the run before. It passes when run alone (24 of 24). **The cause is not found**, so a fast double tap on the language button may sometimes be ignored on a slow device.
- Fixed on the way: long desktop pages could scroll into blank space below the app.

## Known limits

- Delhi trips ignore the metro, so they are often much slower than what a rider would really do. Every Delhi result says Delhi Metro is not included and why.
- Hyderabad's last Green Line trains on weekdays are 7 and 13 minutes later in the file than on the operator's website. A rider could miss the last train.
- Some changes between buses allow only 2 or 3 minutes.
- Delhi bus numbers appear as the file writes them, with the direction attached ("166DOWN" for bus 166).
- Notes about operators' files on the Coverage page are in English on the Hindi page too.
- The new Hindi text has not been checked by a Hindi reviewer.

## In the plan but not built

- Simulated delays and crowding in Demo mode.
- A "Crowd level not available" line on each trip. Only the Trust center says it.
- Fares typed in from official fare tables, and notes on smart-card discounts and free bus travel for women (decision 2 below).
- Public transport and road options side by side. Today you switch between them with the travel mode buttons.
- In-station times from the official gate locations. With Delhi Metro off, there is nothing to use them for yet.

## Decisions for the owner

1. **Accept Phase 4 as recorded, or hold it** until fares and Delhi Metro are fixed.
2. **Hyderabad fares.** Recommended: ask the operator for a current fare table, or type in its full official fare chart with link and date, as we do for tolls. Either one must then pass the 20-pair check.
3. **Delhi Metro.** Recommended: keep it off until a current file is published. The builder can use the old file (`useExpired`), but its times are from 2024.

## Messages for you to send

The Delhi licence (3.3.2) asks users to report defects. Draft for the Delhi Transport Stack:

> While using your open GTFS data we found these problems:
> 1. DMRC metro: calendar service dates end on 2025-12-31, so the feed has no current service. The GTFS validator also reports 558 errors, mainly stop times whose distances do not increase.
> 2. NCRTC: routes are coded as bus (route_type 3) instead of rail (2). A row in attributions.txt has 3 of 5 columns. Nine of the 16 stations have no trips.
> 3. Buses: the dataset page mentions fares, but the download has no fare files.
>
> Could you tell us when updated files are planned?

Draft for Hyderabad Metro Rail:

> Your GTFS file of 1 December 2026 differs from the L&T Metro website. Fares are ₹1 to ₹6 higher than the website's fare calculator on 19 station pairs we checked, for example Miyapur to L B Nagar (₹75 against ₹69). JBS Parade Ground to MG Bus Station has no fare. Weekday last Green Line trains are 23:42 and 23:48 in the file, against 23:35 on the website. Which is correct, and can the file be updated?

## Not started

Phase 5 (metro guidance and live tracking) needs your separate approval.
