# Route accuracy: test set and tolerances (Phase 3)

Written **before** the first benchmark run (2026-12-17), so the bar is not fitted to the results.

## What is compared

Phase 3's acceptance test: "routes match the provider within a documented tolerance on a multi-city test set".

- **Engine under test:** Valhalla (Profile O), `auto` costing, on our OSM extracts (Geofabrik India, 2026-12-17).
- **Reference now (owner decision 2026-12-17):** OSRM (`car` profile, MLD) on the *same* OSM extracts. This checks that our routing is sane and consistent with a second, independent open engine. It is **not** a check against real-world travel times: both engines use speed models, not measured traffic.
- **Reference later:** Google Routes API (`staticDuration`, i.e. no traffic, and distance), once the owner adds a key with a small cap. The script is ready (`bench/run-route-bench.mjs --google`); it reads the key from the environment and never prints it.

## Test set

`bench/routes/test-set.yaml`: 80 car routes, 20 in each of Delhi NCR, Mumbai, Bengaluru and Chennai. Short trips, cross-city trips, airports, and trips where a toll road is likely (Atal Setu, Bandra–Worli Sea Link, Electronic City flyover, OMR, NH 48 and others). Points are landmark coordinates; both engines snap them to the nearest road.

## Tolerances

Δ is the relative difference to the reference: |ours − reference| ÷ reference.

| Check | Against OSRM (now) | Against Google (later) |
|---|---|---|
| Route found | 80 / 80 | 80 / 80 |
| Distance | Δ ≤ 10 % for ≥ 90 % of routes, and median Δ ≤ 5 % | Δ ≤ 10 % for ≥ 90 % of routes |
| Duration | Δ ≤ 25 % for ≥ 80 % of routes | Δ ≤ 20 % vs `staticDuration` for ≥ 80 % of routes |
| Uses a toll road (yes/no) | Same answer for ≥ 85 % of routes | Same answer for ≥ 90 % of routes |
| Speed (ours) | p95 ≤ 500 ms per request on the local machine | same |

Why duration is looser than distance: the two engines use different default speeds and turn costs, so the same path can get different times. A large distance gap means a different path, which matters more.

A failed check is reported as failed, with the routes that caused it. The tolerances are not changed after seeing results without saying so in the report.
