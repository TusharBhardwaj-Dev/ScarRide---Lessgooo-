# Phase 4 acceptance: public transport

Run on 2026-12-18, then run again the same day after the fares were fixed. The checks and pass marks come from [plan-phase4.md §5](../plan-phase4.md) and were fixed before any run. **Result: still FAIL overall.** Hyderabad's fares now pass. Its last trains fail, Namo Bharat's ride times fail, and Delhi's buses have no official fares to check.

| Check | Pass mark | Hyderabad | Delhi NCR |
|---|---|---|---|
| Fares | 100 % equal | **PASS**, 20 of 20 (first run: 0 of 20) | Namo Bharat 21 of 21, but typed in from the same source; buses **have no official fares** |
| First and last departures | within 1 min for ≥ 95 % | **FAIL**, 22 of 24 (91.7 %) | Not run |
| Departure gap (frequency) | within 1 min for ≥ 90 % | Not run | Not run |
| Station-to-station ride time | within max(2 min, 10 %) for ≥ 90 % | Not run | **FAIL**, 9 of 21 (Namo Bharat) |
| Planner speed, 50 trips | p95 ≤ 800 ms | **PASS**, 166 ms in the final run, under 200 ms in each run | **PASS**, 231 ms or less with MOTIS (OpenTripPlanner failed: 2,267 ms) |

References, with links and the date checked: [in-tg-hyderabad.yaml](../../bench/transit/in-tg-hyderabad.yaml), [in-dl-ncr.yaml](../../bench/transit/in-dl-ncr.yaml). They were read by hand; no script touched an operator's website. Raw results are in the `*-result.json` files next to them.

## Fares

### Hyderabad

**What was wrong with the file.** Two faults, both checked against the operator's own [fare calculator](https://ltmetro.com/find-trip-details/):

1. **Old prices.** The file still has the fares from before the 10 % discount of 24 May 2025, so they are ₹1 to ₹6 too high. The operator published the current fare for each distance zone in a [notice of 23 May 2025](https://ltmetro.com/wp-content/uploads/2025/05/Hyderabad-Metro-Rail-Revised-Fare-Chart-Final.pdf).
2. **25 station pairs priced the long way round.** They link the northern Green Line with the central Red Line. RTC X Roads to Osmania Medical College is 4.4 km, but is priced as more than 18 km. The operator's own [station chart](https://ltmetro.com/wp-content/uploads/2025/05/New-Fare-Chart-Final.pdf) has the same mistake; its calculator does not.

The file also has no fares for JBS Parade Ground.

**How the app's table is made.** The file's pairs are repriced with the notice. JBS Parade Ground is typed in from the chart. Of the 25 faulty pairs, 20 were corrected from the calculator. The other 5 start at Secunderabad West, which the calculator cannot price, so they show "Fare not available". The build compares every one of the 1,596 pairs with the track distance and stops if one does not fit.

**Results.**

| Sample | Result |
|---|---|
| The 20 pairs fixed before the first run | **20 of 20** equal |
| 25 new pairs: 18 drawn at random, 7 at the edge of a distance zone | 23 equal, 2 not comparable |
| 2 of the 5 unknown pairs | Both show "not available" |

None of the 45 checked fares was used to make the table. In the two pairs that could not be compared, the app suggests getting off at a nearby station and walking. The fare it shows for that trip equals the official one.

The random sample alone would have missed the second fault: all its pairs matched. It was found by looking up one odd value in the chart.

The first run's figures are in [in-tg-hyderabad-feed-fares-result.json](../../bench/transit/in-tg-hyderabad-feed-fares-result.json).

### Delhi NCR

- **Namo Bharat:** Standard class fares for all 21 pairs of the 7 stations in the file, typed in from the operator's [fare calculator](https://namobharat.ncrtc.in/). The 21 of 21 shows they were entered and displayed correctly. It is not an independent check.
- **Buses:** no official fare table was found on DTC's website, and the file does not say which buses have AC, which changes the fare. Bus fares stay "not available".

## Ride times (Namo Bharat)

The operator's calculator also shows ride times. Only 9 of 21 pairs are within the limit. The file, dated December 2024, is slower on the rest, by 2.5 to 5.5 minutes: Sahibabad to Modinagar North takes 29 minutes in the file and 23.5 in the calculator. Departure times may have changed too. Only a newer file can fix this; the Coverage page says so.

## First and last departures (Hyderabad)

The operator says trains start at 06:00 daily, with last trains from the terminals at 23:00 (Red, Blue) and 23:35 (Green). 22 of 24 match within a minute. The two misses are both on the Green Line on a weekday, where the file has **later** last trains than the operator's website:

| From | Operator's website | File |
|---|---|---|
| JBS Parade Ground | 23:35 | 23:42 |
| MG Bus Station | 23:35 | 23:48 |

**Correction (2026-12-18, after acceptance):** the test sampled a weekday and a Sunday only. Saturday has the same fault: 23:42 from JBS Parade Ground and 23:41 from MG Bus Station. The Red and Blue lines match on Saturday. The 22 of 24 result is kept as it was run.

A rider who trusts the app could miss the last train. The difference is noted on the Coverage page.

## Checks that were not run

- **Hyderabad frequency and ride times:** the operator's website publishes neither.
- **Delhi NCR first/last and frequency, and bus ride times:** Delhi Metro is not in use because its file ended on 2025-12-31. No official per-route bus times were found. No Namo Bharat line timings were found on the operator's passenger site.

## Speed, and the choice of engine for Delhi

The plan said to evaluate MOTIS if OpenTripPlanner missed 800 ms. It did, on Delhi's bus network (2,574 routes, 6,862 stops).

Through our API, 50 trips per run:

| Engine and settings | p95 | Verdict |
|---|---|---|
| OpenTripPlanner, default settings | 2,267, 2,217 and 1,609 ms | Fail |
| OpenTripPlanner, walk ≤ 20 min, departures ≤ 1 h ahead | 1,186 and 1,498 ms | Fail |
| As above, plus ≤ 5 changes, 20–40 min window, walk-only ≤ 45 min | 888 and 646 ms | Mixed |
| As above, plus parallel routing | 743, 708 and 723 ms | Passes, but returned nothing for Anand Vihar to Ghaziabad |
| The same limits with walk ≤ 30 min, plus parallel routing | 759 and 837 ms | Mixed, and still lost that trip |
| **MOTIS 2.11.4, walk ≤ 45 min (used)** | **138 ms** | **Pass** |

Engine only, same 50 trips, after a warm-up pass ([in-dl-ncr-engines.json](../../bench/transit/in-dl-ncr-engines.json)):

| | OpenTripPlanner | MOTIS |
|---|---|---|
| p95, two passes | 1,929 and 1,827 ms | 112 and 104 ms |
| Memory while running | 2.4 GB | 0.6 GB |
| Data build | about 1 min | about 10 s |

**Are the answers as good?** On the 49 trips both engines answered, the median difference in earliest arrival is 0 minutes, and 47 of 49 are within 10 minutes. The largest are 11 minutes in MOTIS's favour and 14 in OpenTripPlanner's. This comparison used MOTIS's default settings, before the longer walk limit was added. The 50th trip leaves at 20:15 and only has buses the next morning; the app shows no option for it.

## Repeat the run

```powershell
node bench/transit/run-transit.mjs in-tg-hyderabad
```

```powershell
node bench/transit/run-transit.mjs in-dl-ncr
```

`bench/transit/compare-engines.mjs` times both engines on the trips the second command records.
