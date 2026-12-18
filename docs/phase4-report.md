# Phase 4 report: public transport and region packs

Date: 2026-12-18. **Status: accepted by the owner as recorded on 2026-12-18**, after a hold to fix fares. The pre-set acceptance test does not pass overall; the shortfalls below stand as known limits.

Brief: "Transit engine and region packs. GTFS/OSM ingest for the first regions (chosen by data availability), fares, transfers, crowd estimates, coverage and Trust pages (R19), door-to-door time (R2). *Accept:* verified against official timetables and fares per region."

**Short version:** Public transport works in Live mode for Hyderabad (metro) and Delhi NCR (buses and part of Namo Bharat), from the operators' own files. Speed passes in both cities. **Hyderabad Metro and Namo Bharat now show official fares; Delhi buses do not, because no official fare table was found. Hyderabad's last Green Line trains and Namo Bharat's ride times do not match the operators. Delhi Metro is missing, because the file published for it ended on 31 December 2025.**

## What was built

| Area | What works | Label |
|---|---|---|
| Trips by metro, bus and rail | Up to 5 options with changes, walking and stops passed; leave now, depart at, arrive by | Times **Scheduled**; no live delays |
| Door-to-door time (R2) | Walk, in-station, ticket, wait and ride, in one bar | Allowances **Estimated** |
| Fares | Hyderabad Metro and Namo Bharat (Standard class), from the operators' published fares | **Official** |
| Fares, Delhi buses | "Fare not available" | Not available |
| Coverage page (R19) | Each city's files, dates, quality, what we changed and known gaps | n/a |
| Trust center (R19) | How each figure is worked out, known limits, dated change log | n/a |
| Demo mode | Made-up network for each trip, always labelled | **Demo** |
| Crowd levels | Not built: the only official source (DMRC footfall) needs approval | Not available |

## The files you downloaded

| File | Used? | Dated | What we found |
|---|---|---|---|
| Hyderabad Metro | Yes | 2026-12-01 | Trains are clean. Fares are out of date, and 25 station pairs are priced the long way round; both put right (see the benchmark) |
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
| Fares, 100 % equal | PASS, 20 of 20 (was 0) | Namo Bharat 21 of 21, not an independent check; **buses have no fares** |
| First and last trains, ≥ 95 % within 1 min | **FAIL**, 22 of 24 | Not run |
| Frequency | Not run | Not run |
| Ride times | Not run | **FAIL**, 9 of 21 (Namo Bharat) |
| Speed, p95 ≤ 800 ms | PASS, 166 ms | PASS, 231 ms |

"Not run" means no official published figure was found to compare with. **The brief's bar, "verified against official timetables and fares per region", is therefore not met in either city.**

Delhi first failed the speed check at 2,267 ms. As the plan set out, MOTIS, another open-source planner, was tested and now runs Delhi. Hyderabad stays on OpenTripPlanner.

## Tests

- Unit tests: 21 shared library, 22 config and 61 API tests pass. One more needs the small test engine running; it was skipped this time and passed before the fare change. Lint and type checks are clean.
- Browser tests, phone and desktop, both themes, Live and Demo: 266 passed, 0 failed on the final build.
- Fixed on the way:
  - The language button could ignore a tap made before the page finished loading, or switch back by itself. This explains the two Hindi test failures recorded earlier.
  - If the map was too slow to load, place search stopped too. It now keeps working.
  - Long desktop pages could scroll into blank space below the app.

## Known limits

- Delhi trips ignore the metro, so they are often much slower than what a rider would really do. Every Delhi result says Delhi Metro is not included and why.
- Hyderabad's last Green Line trains, Monday to Saturday, are 6 to 13 minutes later in the file than on the operator's website. (Corrected after acceptance: the report first said weekdays only, because Saturday was not in the test.) A rider could miss the last train.
- Namo Bharat's file is from December 2024. Its rides take up to 5.5 minutes longer than the operator's calculator shows, and departure times may have changed.
- Fares were checked on 2026-12-18. Nothing tells the app when an operator changes them, so they need checking again from time to time.
- Five trips from Secunderabad West show no fare, because the operator's published fare for them is wrong and its calculator cannot price them.
- Some changes between buses allow only 2 or 3 minutes.
- Delhi bus numbers appear as the file writes them, with the direction attached ("166DOWN" for bus 166).
- Notes about operators' files on the Coverage page are in English on the Hindi page too.
- The new Hindi text has not been checked by a Hindi reviewer.

## In the plan but not built

- Simulated delays and crowding in Demo mode.
- A "Crowd level not available" line on each trip. Only the Trust center says it.
- Notes on smart-card discounts and free bus travel for women.
- Public transport and road options side by side. Today you switch between them with the travel mode buttons.
- In-station times from the official gate locations. With Delhi Metro off, there is nothing to use them for yet.

## Decisions

1. **Phase 4: accepted as recorded** by the owner on 2026-12-18. What still fails needs newer files from the operators.
2. **Delhi Metro: stays off** until a current file is published, as recommended; the owner has not asked for the old file. The builder can use the old file (`useExpired`), but its times are from 2024.

## Messages for you to send

The Delhi licence (3.3.2) asks users to report defects. Draft for the Delhi Transport Stack:

> While using your open GTFS data we found these problems:
> 1. DMRC metro: calendar service dates end on 2025-12-31, so the feed has no current service. The GTFS validator also reports 558 errors, mainly stop times whose distances do not increase.
> 2. NCRTC: routes are coded as bus (route_type 3) instead of rail (2). A row in attributions.txt has 3 of 5 columns. Nine of the 16 stations have no trips.
> 3. NCRTC: the timetable is from December 2024. Its ride times are up to 5.5 minutes longer than your website's fare calculator shows, for example Sahibabad to Modinagar North (29 against 23.5 minutes).
> 4. Buses: the dataset page mentions fares, but the download has no fare files. Where is the current fare table published?
>
> Could you tell us when updated files are planned?

Draft for Hyderabad Metro Rail:

> Your GTFS file of 1 December 2026 differs from the L&T Metro website. Fares are ₹1 to ₹6 higher than the website's fare calculator on 19 station pairs we checked, for example Miyapur to L B Nagar (₹75 against ₹69). It has no fares for JBS Parade Ground. In both the file and the website's fare chart, 25 pairs between the Green and Red lines are priced as if the trip went the long way round, for example RTC X Roads to Osmania Medical College (₹66 in the file, ₹28 in the calculator, for 4.4 km). The calculator cannot price trips from Secunderabad West. Last Green Line trains are 23:42 and 23:48 on weekdays and 23:42 and 23:41 on Saturdays in the file, against 23:35 on the website. Which is correct, and can the file be updated?

## Not started

Phase 5 (metro guidance and live tracking) needs your separate approval.
