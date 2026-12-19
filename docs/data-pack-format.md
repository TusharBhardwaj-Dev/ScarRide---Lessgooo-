# Region data pack format (v0.1, draft)

A **region pack** is the unit by which ScarRide learns a city, metro area or state. Adding a region = adding a pack + a `config/regions/<id>.yaml`. No region is hardcoded in application code.

## Layout

```
packs/<region-id>/<version>/
  manifest.yaml            identity, sources, licences, quality, checksums
  gtfs/<feed-id>.zip       one or more static GTFS feeds (as published, unmodified)
  gtfs-rt.yaml             realtime feed endpoints, if any (no keys in the pack)
  stations/stations.geojson     stations with entrances/gates, lifts, step-free info
  stations/guides/<station-id>.yaml   first-timer guide content (R1), verified only
  fares/<operator>.yaml    fare tables / rules when not fully in GTFS
  tolls/tolls.csv          toll plazas + fees, with source and fetch date
  cab-rates/<city>.yaml    notified auto/taxi fares + published rate cards (for Estimated model)
  basemap.pmtiles          offline base map clipped to the region (Profile O)
  timetable.json           the timetable phones may save, only where the licence allows it (ADR-008)
  routing/valhalla.tar     prebuilt road graph (built in pipeline, not committed)
  demo/                    only in demo packs: synthetic supply, delay scenarios
```

`region-id` is a lowercase slug, e.g. `in-dl-ncr` (an area shared by several cities, ADR-009), `in-ka-blr`, `in-kl-kochi`. Prefix `in-` + state code keeps it unique across India.

## manifest.yaml

```yaml
id: in-xx-example
name: { en: "Example Metro Area", hi: "उदाहरण महानगर क्षेत्र" }
version: 2026.12.0
kind: real            # real | synthetic  (synthetic packs are demo-only)
bbox: [lon_min, lat_min, lon_max, lat_max]
timezone: Asia/Kolkata
sources:
  - id: example-metro-gtfs
    publisher: "Example Metro Rail Corporation"
    url: https://…
    licence: "<exact licence name + link>"
    licenceCheckedOn: 2026-12-17
    checkedBy: <name>
    fetchedOn: 2026-12-17
    attribution: "Data: Example Metro Rail Corporation"
    covers: [metro]
quality:              # filled by the validator, never by hand
  score: 0-100
  badges: [scheduled-only | realtime | fares-official | fares-estimated | entrances-verified | may-be-incomplete]
  validatorReport: reports/validation.json
checksums: { "gtfs/example.zip": "sha256:…" }
```

## Rules

1. **Licences first.** A source without a recorded licence and check date fails validation.
2. **Unmodified originals.** Published GTFS files are stored as received; fixes live in a separate patch file with reasons.
3. **Validation** in the pipeline: MobilityData GTFS validator (errors block publish), schema checks with Zod, geometry sanity (stops inside bbox, entrances within 300 m of their station).
4. **Quality score** combines coverage (modes present), freshness (feed end date, fetch date), completeness (fares, entrances, accessibility) and realtime availability. Shown to users as the region's data-quality badge and in the Trust center.
5. **Station guides** (R1) contain only facts traceable to a listed source (official signage photos we took, operator maps, verified OSM indoor data). Each step has a `sourceId`.
6. **Synthetic packs** (`kind: synthetic`) are loadable only when `APP_MODE=demo` (ADR-004).
7. **Versioning:** `YYYY.MM.patch`; clients download diffs for offline packs where possible.

## Open questions for Phase 4

- Fare rule extensions for Indian specifics (smart-card discounts, off-peak discounts, interchange rules) beyond GTFS-Fares v2.
- Crowd estimates: which official sources exist; otherwise only Demo or omitted.
