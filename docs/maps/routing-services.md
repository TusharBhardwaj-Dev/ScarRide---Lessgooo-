# Routing and place search services (Profile O)

The open profile (O) plans road routes with **Valhalla** and finds places with **Photon**, both on OpenStreetMap data, both run by us. **OSRM** runs only for the route benchmark. Profile G uses Google Routes and Places (API (New)) through `apps/api/src/routing/google-*.ts` and is off until the owner sets a key and caps (`config/budgets.yaml`).

| Service | Image / build | Port | Data | Used by |
|---|---|---|---|---|
| Valhalla | `ghcr.io/valhalla/valhalla-scripted:latest` | 8002 | `data/valhalla/` (tiles built from the four city extracts) | API `VALHALLA_URL` |
| Photon 1.3.0 | `eclipse-temurin:21-jre` running `photon-1.3.0.jar` | 2322 | `data/photon/photon_data` (Photon India database) | API `PHOTON_URL` |
| OSRM | `ghcr.io/project-osrm/osrm-backend:latest` | 5000 | `data/osrm/cities.osrm` (car profile, MLD) | `bench/run-route-bench.mjs` only |

`data/` is git-ignored. Everything below rebuilds it from public downloads.

## 1. Download (about 2.4 GB)

```bash
bash data/_downloads/fetch.sh
```

| File | From | Check |
|---|---|---|
| `data/osm/india-latest.osm.pbf` | Geofabrik, `download.geofabrik.de/asia/india-latest.osm.pbf` | `.md5` published next to it |
| `data/photon/photon-db-india-1.0-latest.tar.bz2` | GraphHopper, `download1.graphhopper.com/public/asia/india/` | `.md5` published next to it |
| `data/photon/photon-1.3.0.jar` | GitHub release `komoot/photon` 1.3.0 | size 98,219,380 bytes |

Licences: OSM data is ODbL (© OpenStreetMap contributors, attribution shown on the map and in results). Photon is Apache-2.0, Valhalla MIT, OSRM BSD-2.

Unpack the Photon database: `tar -xjf data/photon/photon-db-india-1.0-latest.tar.bz2 -C data/photon`.

## 2. Build routing data (about 15 minutes on the dev machine)

```bash
bash infra/routing/build.sh
```

1. Cuts the four city areas out of the India file with osmium (`infra/routing/extracts.json`; each area is a little larger than its map pack so trips near the edge still route). osmium works on a copy in the Docker volume `scarride-osm`, because reading the 1.7 GB file through Docker Desktop's Windows file share fails, and it cuts one city per pass, because all four at once need more than 8 GB.
2. Exports OSM toll booths per city to `data/tolls/<city>-booths.geojson`. These are used to place plazas in `config/tolls/*.yaml`; OSM has no fees.
3. Builds Valhalla tiles with admin areas and time zones (needed for toll and time-of-day handling).
4. Builds the OSRM car graph.

## 3. Run

```bash
docker compose -f infra/routing/docker-compose.yml up -d
```

Photon runs in a container on purpose: the project folder name contains `!`, which Java treats as a separator inside jar paths, so `java -jar` fails when run from the folder on Windows.

Check: `curl "localhost:8002/status"`, `curl "localhost:2322/api?q=india%20gate&limit=1"`, `curl "localhost:5000/route/v1/driving/77.21,28.63;77.23,28.61"`.

## What the app says about these results

- **Road times are Estimated.** Valhalla uses OSM road classes and speed defaults, not live traffic. The planner says "Live traffic isn't available on this map" for Profile O.
- **Places are labelled with their source**, "OpenStreetMap (Photon)".
- **Cars and two-wheelers never use passenger ferries** (`use_ferry: 0`, and stops don't snap to ferry lines). Without this, a stop at the Gateway of India jetty became a 22 km ferry ride.
- **Toll use** comes from the router (`has_toll`). Fees come only from `config/tolls/*.yaml`, entered by hand from official notices with link and date. Without one: "Toll road: fee not available".
- **Coverage:** Delhi and nearby cities, Mumbai, Bengaluru, Chennai, Hyderabad. A stop outside the chosen city's area is refused with a clear message.

## Updating

Refresh monthly: re-run the download and build, restart the containers, then re-run the benchmark (`node bench/run-route-bench.mjs`) and compare with the last report before deploying.
