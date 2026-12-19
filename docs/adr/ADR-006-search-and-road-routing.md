# ADR-006: Place search and road routing runtime

- Status: Accepted for Phase 3 (owner review with the Phase 3 report)
- Date: 2026-12-17

## Context

ADR-003 chose Valhalla for Profile O road routing. Phase 3 had to put search and routing behind the API, keep ADR-002's rule (one profile serves a request end to end), show tolls honestly, and add the cost-versus-time control (R7).

## Decision

1. **The map session decides the data source.** `/v1/places/*` and `/v1/routes` take the `sessionId` of the map on screen. A Google map gets Google Places and Routes; an open map gets Photon and Valhalla. If Google can't answer (switched off, over its cap), the API answers `409 profile-unavailable` and the browser switches maps. It never puts open-map results on a Google map or the other way round. An unknown or expired session gets `409 session-expired`, and the browser renews it on the same map.
2. **Every Google call is a billable event.** Place suggestions, place details, reverse geocoding and routes each have their own cap in `config/budgets.yaml`. All are 0 until the owner sets them.
3. **Open-profile engines are self-hosted.** Valhalla (routes) and Photon (search) run from public OSM data (Geofabrik, the GraphHopper Photon build) in containers (`infra/routing/`). OSRM runs only as the benchmark reference.
4. **Labels:**
   - **Road times:** Estimated on the open map ("OpenStreetMap road speeds, no live traffic"); Live on Google with traffic.
   - **Place results:** carry their source.
   - **Toll fees:** Official only when typed in by hand from the authority's or operator's own published notice, with link, validity and the date checked (`config/tolls/<region>.yaml`). Otherwise "Toll road: fee not available".
   - **Google toll prices:** Estimated.
   - **Totals:** take the weakest label of their parts.
5. **Toll-free alternative:** when the fastest route uses a toll road, a second request asks the same engine to avoid tolls. The planner shows "adds N min, saves ₹X". The saving is shown only when the toll fee is known.
6. **R7 ranking:** cost to you = money + minutes × your value of an hour. Money means tolls, plus running cost per km if the rider enters one. An option whose money is unknown is shown but never ranked, so an unknown fee can't make a route look free. The default value of an hour (₹300) is shown on the slider and kept only on the device.
7. **Times typed by the rider are India time (IST).**
8. **Coverage:** Delhi and nearby cities (each its own entry since [ADR-009](ADR-009-cities-and-areas.md)), Mumbai, Bengaluru, Chennai. Stops outside the chosen city's area (padded by about 2 km) are refused with a clear message.

## Consequences

- Open-map routes have no live traffic. The UI says so next to every result.
- Toll fees are sparse until official notices can be read for more plazas (see the Phase 3 report). This is deliberate: no figures from news sites or third-party toll calculators.
- Routing data has to be refreshed (monthly download and rebuild, then the benchmark again).
- Photon must run in a container: the project folder name contains `!`, which breaks `java -jar` on Windows.
