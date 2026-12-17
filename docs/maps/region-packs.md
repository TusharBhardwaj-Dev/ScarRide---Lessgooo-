# Region packs: build, refresh and serve

A region pack is the open-map data for one area, served by the API at `/packs/` and saved on the phone for offline use. Format: `docs/data-pack-format.md`.

## What's in the repo and what is not

| Path | In git? | What |
|---|---|---|
| `packs/<region>/<version>/manifest.yaml` | yes | Sources, licence, fetch date, bbox, size |
| `packs/<region>/<version>/basemap.pmtiles.sha256` | yes | Checksum of the pack file |
| `packs/<region>/<version>/basemap.pmtiles` | **no** (49 MB) | Base map tiles. Rebuild with the steps below, or copy from object storage once it exists |
| `packs/_assets/fonts`, `packs/_assets/sprites` | **no** (19 MB) | Map fonts (Noto Sans, OFL) and icons from `protomaps/basemaps-assets` |
| `.tools/pmtiles/pmtiles.exe` | **no** | go-pmtiles CLI |

## Rebuild the Delhi NCR pack (Windows, from the repo root)

1. Get the `pmtiles` CLI (v1.31.2 used): download the Windows x86_64 zip from https://github.com/protomaps/go-pmtiles/releases, check its sha256 against the release page, unzip `pmtiles.exe` to `.tools/pmtiles/`.
2. Pick a daily build from https://maps.protomaps.com/builds/ (2026.12.0 used `20261216.pmtiles`).
3. Extract only the region (range requests, about 49 MB downloaded, not the whole planet):
   ```powershell
   .tools\pmtiles\pmtiles.exe extract https://build.protomaps.com/20261216.pmtiles packs\in-dl-ncr\2026.12.0\basemap.pmtiles --bbox=76.80,28.20,77.75,28.95
   ```
4. Check it:
   ```powershell
   .tools\pmtiles\pmtiles.exe show packs\in-dl-ncr\2026.12.0\basemap.pmtiles
   ```
   ```powershell
   (Get-FileHash packs\in-dl-ncr\2026.12.0\basemap.pmtiles -Algorithm SHA256).Hash.ToLower()
   ```
   The hash must match `basemap.pmtiles.sha256` when rebuilding the same version.
5. Fonts and icons: download https://github.com/protomaps/basemaps-assets/archive/refs/heads/main.zip, then copy `fonts/Noto Sans Regular`, `fonts/Noto Sans Medium`, `fonts/Noto Sans Italic`, `fonts/Noto Sans Devanagari Regular v1`, the font licence, and `sprites/v4` into `packs/_assets/`.

## Refresh to a new version

1. Use a new version folder (`YYYY.MM.N`), never overwrite a published one: phones that saved the old pack keep working, and the URL is cache-safe.
2. Update `manifest.yaml` (build URL, `fetchedOn`, `osmReplicationTime`, `basemapVersion`, bytes) and the `.sha256` file.
3. Point `pack.version` in `config/regions/<region>.yaml` at the new folder.
4. Re-run the boundary check (`docs/maps/india-boundary-checklist.md`) and the e2e suite.

## Add a region

Copy `config/regions/in-dl-ncr.yaml`, set `id`, names (en/hi), `center`, `zoom`, `minZoom`, `bbox` and `maps.order`, build its pack as above, and add it to the boundary sign-off table.

## Serving

Locally the API serves `packs/` with HTTP range requests (`/packs/...`, `Accept-Ranges`, long cache on versioned files). In production this moves to object storage + CDN; the browser code only needs the URL the API returns in the map session.
