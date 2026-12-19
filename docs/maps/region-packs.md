# Region packs: build, refresh and serve

A region pack is the open-map data for one area, served by the API at `/packs/` and saved on the phone for offline use. Format: `docs/data-pack-format.md`.

## What's in the repo and what is not

| Path | In git? | What |
|---|---|---|
| `packs/<region>/<version>/manifest.yaml` | yes | Sources, licence, fetch date, bbox, size |
| `packs/<region>/<version>/basemap.pmtiles.sha256` | yes | Checksum of the pack file |
| `packs/<region>/<version>/basemap.pmtiles` | **no** (57 MB for the Delhi area) | Base map tiles. Rebuild with the steps below, or copy from object storage once it exists |
| `packs/_assets/fonts`, `packs/_assets/sprites` | **no** (19 MB) | Map fonts (Noto Sans, OFL) and icons from `protomaps/basemaps-assets` |
| `.tools/pmtiles/pmtiles.exe` | **no** | go-pmtiles CLI |

## Rebuild the pack for Delhi and nearby cities (Windows, from the repo root)

1. Get the `pmtiles` CLI (v1.31.2 used): download the Windows x86_64 zip from https://github.com/protomaps/go-pmtiles/releases, check its sha256 against the release page, unzip `pmtiles.exe` to `.tools/pmtiles/`.
2. Pick a daily build from https://maps.protomaps.com/builds/ (2026.12.1 used `20261216.pmtiles`).
3. Extract only the region (range requests, about 59 MB downloaded, not the whole planet):
   ```powershell
   .tools\pmtiles\pmtiles.exe extract https://build.protomaps.com/20261216.pmtiles packs\in-dl-ncr\2026.12.1\basemap.pmtiles --bbox=76.80,28.05,77.90,29.10
   ```
4. Check it:
   ```powershell
   .tools\pmtiles\pmtiles.exe show packs\in-dl-ncr\2026.12.1\basemap.pmtiles
   ```
   ```powershell
   (Get-FileHash packs\in-dl-ncr\2026.12.1\basemap.pmtiles -Algorithm SHA256).Hash.ToLower()
   ```
   The hash must match `basemap.pmtiles.sha256` when rebuilding the same version.
5. Fonts and icons: download https://github.com/protomaps/basemaps-assets/archive/refs/heads/main.zip, then copy `fonts/Noto Sans Regular`, `fonts/Noto Sans Medium`, `fonts/Noto Sans Italic`, `fonts/Noto Sans Devanagari Regular v1`, the font licence, and `sprites/v4` into `packs/_assets/`.

## Refresh to a new version

1. Use a new version folder (`YYYY.MM.N`), never overwrite a published one: phones that saved the old pack keep working, and the URL is cache-safe.
2. Update `manifest.yaml` (build URL, `fetchedOn`, `osmReplicationTime`, `basemapVersion`, bytes) and the `.sha256` file.
3. Point `pack.version` in `config/regions/<region>.yaml`, or `config/areas/<area>.yaml` for cities that share a pack, at the new folder.
4. Re-run the boundary check (`docs/maps/india-boundary-checklist.md`) and the e2e suite.

## Add a region

Copy `config/regions/in-tg-hyderabad.yaml`, set `id`, names and state (en/hi), `center`, `zoom`, `minZoom`, `bbox` and `maps.order`, build its pack as above, and add it to the boundary sign-off table.

For a city close to one ScarRide already has, so that people travel between them, copy `config/regions/in-up-noida.yaml` instead. It names the shared `area` and, in `within`, the city limits used to count its stops. Then widen the area if needed, re-run the timetable build, and set the city's flag (ADR-009).

## Serving

Locally the API serves `packs/` with HTTP range requests (`/packs/...`, `Accept-Ranges`, long cache on versioned files). In production this moves to object storage + CDN; the browser code only needs the URL the API returns in the map session.

## Public transport timetables (Phase 4, ADR-007)

A region gets public transport only from its operators' own GTFS files, listed in `infra/transit/feeds.yaml`.

1. **Owner:** download each feed into the folder `feeds.yaml` names (for example `data/_downloads/hyderabad/`). Accounts, licence acceptance and forms are the owner's to do.
2. **Licence:** read the feed's licence and record it in `feeds.yaml` (`licenceReviewed: true`, `licence`, `attribution`, `licenceCheckedOn`). The builder refuses any feed whose licence is not reviewed.
3. **Build:** `node infra/transit/build-transit.mjs <region>`. It:
   - checks each feed with MobilityData's GTFS validator (report in `data/transit/validation/<region>/<feed>/`);
   - writes `packs/<region>/<version>/transit.yaml`, with source, dates, counts, fares and quality;
   - writes `stations.yaml` (platforms, entrances and the order of stations on each line, shown at `/metro` and in the trip guide) when the feed has `stationGuides: true`. Set this only if the licence allows passing the data on;
   - applies the feed's `fixes`, such as leaving out trains after the operator's published last train, and stops if a last-train rule no longer matches anything;
   - builds `fares.yaml` next to it from the hand-typed `packs/<region>/fares/<feed>.yaml`, and stops if a zone fare does not fit the track distance;
   - builds the engine data (Docker): an OpenTripPlanner graph in `data/otp/<region>/` (about 3 GB of memory while building), or, for a region with `engine: motis`, a MOTIS dataset in the Docker volume `scarride-motis-<region>`.
4. **Run:** start the region's engine and name it in the API's `OTP_URLS` or `MOTIS_URLS` (never both), for example:

   ```
   docker run -d --name scarride-otp-hyd -p 8081:8080 -v "<repo>/data/otp/in-tg-hyderabad:/var/opentripplanner" opentripplanner/opentripplanner:2.10.0 --load --serve
   OTP_URLS="in-tg-hyderabad=http://localhost:8081"

   docker run -d --name scarride-motis-delhi -p 8083:8080 -v scarride-motis-in-dl-ncr:/data -w /data --entrypoint /motis ghcr.io/motis-project/motis:2.11.4 server /data/data
   MOTIS_URLS="in-dl-ncr=http://localhost:8083"
   ```

5. **Ticket rules** (optional): type the operator's own rules into `packs/<region>/tickets/<feed>.yaml`, with the page and the date checked. The trip guide shows them.
6. **Check:** `/coverage` lists the feed with its date and quality badge, and a trip in that city shows Scheduled times and the feed's attribution.

The engine test uses a small made-up feed (`infra/transit/fixture-gtfs/`, built with `--fixture`). Its agency says it is not a real service, and it is never put in a pack.

Refresh: download the new feed, re-run the build (bump the pack version if the region's other files change), restart that region's engine, re-run `bench/transit/run-transit.mjs <region>`, and add a line to the Trust center's change log.
