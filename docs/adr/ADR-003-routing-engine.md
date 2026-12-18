# ADR-003: Routing engines and multimodal composition

- Status: Proposed (awaiting owner approval with Phase 0)
- Date: 2026-12-17

## Context

ScarRide must combine road modes (walk, cycle, own vehicle, auto, bike taxi, cab) with scheduled transit (metro, bus, suburban and long-distance rail) and rank options on many criteria: time, cost, transfers, walking, crowding, tolls, reliability, safety (brief §7). Writing a production RAPTOR from day one is risky; relying only on Google transit is impossible where Google has no feed and couples us to one vendor.

## Decision

Three layers, each behind a `geo-core` interface.

### 1. Road routing

- Profile G: Google Routes API (traffic-aware, tolls, avoid-tolls).
- Profile O: **Valhalla** (self-hosted, one graph per region pack); OSRM as a lightweight fallback for car only.
- Output per leg: duration (free-flow and, where available, traffic), distance, polyline, toll plazas crossed.

### 2. Transit routing

- **OpenTripPlanner 2** as the first in-house transit engine, one instance or router per region pack, fed by GTFS + OSM, with GTFS-Realtime where a feed exists. OTP2 already implements multi-criteria Range RAPTOR, transfers, walking and GTFS fares. *Update 2026-12-18: Delhi NCR uses MOTIS instead, because OpenTripPlanner missed the speed gate there (ADR-007).*
- Profile G transit is used as a **comparison baseline** in tests, and as a source only when Profile G is active for that session.
- **Benchmark gate (Phase 4):** if OTP2 misses p95 < 800 ms on the region test set, or cannot model Indian fare rules we need, we evaluate **MOTIS** (fast, intermodal, open source) or an in-house RAPTOR. Decision recorded in a follow-up ADR with numbers.

### 3. Journey composer (our code, `apps/api` journey module)

- Builds candidates: direct road options (auto, cab, bike taxi, own vehicle), pure transit, and **access/egress combinations** (e.g. auto to metro, metro then walk; cab to the station).
- Attaches per-leg fares from the Fare service (official tables → Live/Official; rate-card models → Estimated; demo adapters → Demo), tolls, crowding and reliability where they exist.
- Computes **door-to-door time** (R2): ride + walk + in-station walk + ticketing + expected wait, each part shown in the breakdown bar.
- **Pareto filter** over the active criteria, then ranks by the user's filter or the cost-vs-time slider (R7). The slider converts minutes to rupees with a user-chosen value of time; no hidden weights.
- Every number keeps its provenance (`Sourced<T>`, ADR-004). A route's total is labelled with the weakest label among its parts (any Estimated leg → total Estimated; any Demo leg → total Demo).

## Consequences

- Fast path to a working transit planner using proven open-source engines.
- Java service in the stack (OTP2); acceptable, runs in Docker.
- The composer is ours, so ranking logic, honesty labels and India-specific rules (auto fares, interchange discounts) stay under our control.
- Memory per region for OTP and Valhalla must be measured in Phase 4 to size hosting.

## Alternatives considered

- **In-house RAPTOR only:** maximum control, highest risk; kept as a later option behind the same interface.
- **Google transit only:** coverage gaps, cost, cannot be stored or combined with our data on our map. Rejected as the sole source.
- **Conveyal R5:** built for accessibility analysis rather than consumer trip planning. Not chosen.
