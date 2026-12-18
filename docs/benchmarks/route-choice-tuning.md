# Route choice tuning (Phase 3): rule fixed before measuring

Written 2026-12-18, **before** any tuning run.

## Why

Against both references, most distance misses were long detours onto ring roads, expressways and bypasses (Phase 3 report). Valhalla's route cost is not travel time alone: it adds preferences by road class. So its default can pick a route that is longer *and*, by its own estimate, slower. One example: BTM → Hennur, 27.1 km and 48 min by default; 16.7 km and 40 min with distance weighted in.

## What is tuned

One setting: Valhalla `auto` costing `use_distance` (0 = cost by time and road preferences only, 1 = shortest distance). Two-wheeler (`motorcycle`) gets the same value.

## Data used

- **Our own engine only.** Valhalla's distance and estimated time for each candidate, and Valhalla's shortest-distance route as the baseline.
- **No Google data.** Google Maps Platform terms (§3.2.3(c)) forbid creating content from Google results. Google is used only for the final measurement on the unchanged 80-route test set, and nothing is adjusted after it.
- **Not the 80 test routes.** The tuning set is `bench/routes/tuning-set.yaml`: 48 different routes, 12 per city (10 local, 2 cross-city).

## Candidates

`use_distance` = 0 (current), 0.1, 0.2, 0.3, 0.4, 0.5.

## Rule

For each candidate, over the 48 tuning routes:

- **detour** = chosen route distance ÷ shortest route distance − 1
- **time change** = chosen route's estimated time ÷ the current default's estimated time − 1

Choose the **smallest** candidate where:

1. 90th-percentile detour ≤ 15 %, and
2. median time change ≤ +2 % (routes don't get slower in our own estimate).

If none qualifies, keep the current setting (0) and report that.
