# ADR-009: Cities and shared areas

- **Status:** accepted (owner's request, 2026-12-19)
- **Replaces:** the single "Delhi NCR" region of Phases 2 to 5

## Context

ScarRide treated Delhi NCR as one city. That hid real differences: in the official bus file Noida has 186 stops with service, Gurugram 83 and Faridabad none. But people travel between these cities every day, so cutting the data at city limits would break trips such as Noida to Delhi.

## Decision

1. **Every city is its own entry** (`config/regions/<id>.yaml`), with its own name, state or union territory, centre and timetable coverage. There is no "Delhi NCR" entry. The twelve cities are Delhi; Bahadurgarh, Faridabad, Gurugram, Palwal and Sonipat (Haryana); Bulandshahr, Ghaziabad, Greater Noida, Hapur, Meerut and Noida (Uttar Pradesh).
2. **Neighbouring cities share files, not identity.** `config/areas/<area>.yaml` holds the bbox and pack version they share. Visitors never see an area's name. The folder is still called `in-dl-ncr`, because the pack, engine and benchmark files use that name.
3. **A trip may start and end anywhere in the area**, whichever of its cities is chosen. The chosen city sets the map's centre, which places are suggested first, and the coverage shown.
4. **Cities are classified by state and by what the data holds.** The city list and `/coverage` are grouped by state. The timetable build counts the stops with service in each city (`infra/transit/cities.mjs`) and writes them to `transit.yaml`. A city lists only the feeds that stop there.
5. **Public transport is live only where a timetable in use has stops.** These are Delhi, Bahadurgarh, Ghaziabad, Gurugram, Noida and Sonipat. The flags say so, and a test fails if flags and data disagree.
6. **City limits for counting** are OpenStreetMap boundaries, which can be wider than the municipal city (district or tehsil). Bahadurgarh, Hapur and Bulandshahr have no usable boundary in the extract, so a 6 km circle is used. The page therefore says "in or around".
7. **Pack 2026.12.1** widens the map to 76.80,28.05 → 77.90,29.10, so that Meerut, Sonipat, Hapur, Palwal and Bulandshahr are on it. Roads and the MOTIS dataset were rebuilt for the same area.
8. **One offline copy per area.** Saving the map in Noida also serves Delhi. Saving a new version removes the old one.

## Consequences

- The saved map for this area grows from 49 MB to 57 MB.
- Towns that are not in the list, such as Manesar or Modinagar, can still be used as From and To. Their stops count towards Gurugram and Ghaziabad.
- Someone who picks Meerut, Faridabad or another city without timetables gets road routes only, even for a trip whose other end has buses.
- The route benchmark of Phase 3 was run on the old extract and was not repeated.
