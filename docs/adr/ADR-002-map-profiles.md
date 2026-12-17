# ADR-002: Map profiles, isolation and failover

- Status: Proposed (awaiting owner approval with Phase 0)
- Date: 2026-12-17

## Context

Maps are the product's core dependency (brief §3). Google gives the best traffic and transit coverage but costs per use and forbids mixing its content with other maps or storing it beyond its terms. The open stack is cheap, offline-capable and fully ours, but has no live traffic. India-native providers may be strong on addresses and boundary compliance but are unevaluated.

## Decision

### 1. Three profiles behind one interface

`packages/geo-core` defines `MapRenderer`, `GeocodingProvider`, `PlacesProvider`, `RoutingProvider`, `TransitProvider`, `TrafficProvider`, `TollProvider`. Each profile (`G` Google, `O` Open, `I` India-native) supplies a full set or declares a capability as unsupported. The UI never imports a vendor SDK directly.

### 2. One profile per request, end to end

- A **map session** is pinned to one profile when the map first loads. Every search, route and overlay in that session comes from the same profile.
- Results are **profile-tagged at the type level**: `ProfileScoped<'G', Route>` cannot be passed to an `O` renderer; the compiler rejects it. A runtime guard double-checks and logs a violation as an error.
- When a session switches profile (failover or user choice), all profile-scoped results are dropped and re-requested from the new profile. Nothing from Google is redrawn on MapLibre or vice versa.
- **Exception, our own data:** region-pack data we hold under an open licence (GTFS, OSM-derived stations, toll tables we built) is profile-neutral and may be drawn on any map, with its own attribution.

### 3. Google content handling

- No server-side storage of Google Places/Routes responses except identifiers the terms allow (e.g. `place_id`). Exact clauses are copied into `docs/integrations/google.md` when the row in MATRIX reaches `verified`.
- In-memory request dedup only, within a single user session, no shared cache of Google content.
- Field masks on every Routes call; Places Autocomplete uses session tokens.
- Attribution and logo as required.

### 4. Selection

`config/regions/<region>.yaml` sets the profile order per capability, for example:

```yaml
maps:
  order: [G, O]          # try G, fall back to O
  lazyLoad: true         # static preview until the user interacts
traffic: { order: [G] }  # O has no live traffic: show "not available" instead
```

Feature flags can override per environment, per region and per percentage of users.

### 5. Health, circuit breakers and failover

- Each provider has a circuit breaker (closed → open after N failures/timeouts in a window → half-open probe).
- Triggers to fail over: breaker open, quota error, **budget cap reached**, provider switched `off` by an admin.
- The client shows a small "Using alternate map" notice; the trip in progress is re-planned on the new profile and the user is told if any figure changed.
- If every map profile fails, the app keeps working as a list + step view (no map).

### 6. Cost guardrails (Profile G and any paid provider)

- Monthly budget per provider in `config/budgets.yaml`; usage counted server-side per SKU.
- Alerts at 50/80/100 %. At 100 % the provider is treated as `off` until the next cycle or an admin raises the cap (audited).
- Per-user and per-IP rate limits on every paid call.
- Lazy map loading, static preview first.
- Usage dashboard in the admin console.

### 7. India boundaries

Each profile must be configured for Indian boundary depiction (e.g. region/locale parameters for Google; for Profile O, our own tile build must use boundary data that follows Survey of India depiction). This is a **launch blocker pending legal review**; Phase 2 produces a boundary review checklist with screenshots of each profile at the relevant areas.

## Consequences

- Strong legal footing with Google's terms and clean switching between vendors.
- Failover costs a re-plan and can visibly change times/prices; the UI must explain that.
- Profile O has no live traffic, so failover from G loses traffic. That is shown, not hidden.

## Open items

- Verify Google India pricing and caching clauses (MATRIX §1.1).
- Profile I evaluation → ADR-005 in Phase 2.
- Source for India-compliant boundary geometry for Profile O tiles.
