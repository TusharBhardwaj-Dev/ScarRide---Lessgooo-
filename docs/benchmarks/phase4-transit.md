# Phase 4 acceptance: public transport

Run on 2026-12-18. The checks and pass marks come from [plan-phase4.md §5](../plan-phase4.md) and were fixed before any run. **Result: FAIL.** Speed passes in both cities. Fares fail in both cities, and Hyderabad's last trains fail. Four checks could not be run because no official reference was found.

| Check | Pass mark | Hyderabad | Delhi NCR |
|---|---|---|---|
| Fares | 100 % equal | **FAIL**, 0 of 20 | **FAIL**, no fares in any file |
| First and last departures | within 1 min for ≥ 95 % | **FAIL**, 22 of 24 (91.7 %) | Not run |
| Departure gap (frequency) | within 1 min for ≥ 90 % | Not run | Not run |
| Station-to-station ride time | within max(2 min, 10 %) for ≥ 90 % | Not run | Not run |
| Planner speed, 50 trips | p95 ≤ 800 ms | **PASS**, 199 ms | **PASS**, 138 ms with MOTIS (OpenTripPlanner failed: 2,267 ms) |

References, with links and the date checked: [in-tg-hyderabad.yaml](../../bench/transit/in-tg-hyderabad.yaml), [in-dl-ncr.yaml](../../bench/transit/in-dl-ncr.yaml). They were read by hand; no script touched an operator's website. Raw results are in the `*-result.json` files next to them.

## Fares

**Hyderabad.** The operator's file has fares, but every one of the 20 station pairs differs from the operator's own [fare calculator](https://ltmetro.com/find-trip-details/). On 19 pairs the file is ₹1 to ₹6 higher, for example Miyapur to L B Nagar ₹75 against ₹69. The 20th, JBS Parade Ground to MG Bus Station, has no fare in the file. The likely reason is the 10 % discount the operator describes on its ticketing page, which the file does not seem to include. Those figures are in [in-tg-hyderabad-feed-fares-result.json](../../bench/transit/in-tg-hyderabad-feed-fares-result.json).

Because the file is wrong, the app now shows "Fare not available" for Hyderabad instead of labelling a wrong fare Official. The later results file therefore shows no fare on all 20 pairs.

**Delhi NCR.** None of the files has fares. The dataset page for buses says fares are included, but the download has no fare files.

## First and last departures (Hyderabad)

The operator says trains start at 06:00 daily, with last trains from the terminals at 23:00 (Red, Blue) and 23:35 (Green). 22 of 24 match within a minute. The two misses are both on the Green Line on a weekday, where the file has **later** last trains than the operator's website:

| From | Operator's website | File |
|---|---|---|
| JBS Parade Ground | 23:35 | 23:42 |
| MG Bus Station | 23:35 | 23:48 |

A rider who trusts the app could miss the last train. The difference is noted on the Coverage page.

## Checks that were not run

- **Hyderabad frequency and ride times:** the operator's website publishes neither.
- **Delhi NCR first/last, frequency and ride times:** Delhi Metro is not in use because its file ended on 2025-12-31. No official per-route bus times were found. No Namo Bharat line timings were found on the operator's passenger site.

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
