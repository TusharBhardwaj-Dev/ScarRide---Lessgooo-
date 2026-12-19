#!/usr/bin/env bash
# Builds the Profile O routing data from data/osm/india-latest.osm.pbf (Geofabrik):
#   1. city extracts (osmium, bboxes = region packs + ~2 km margin)
#   2. toll booth list per city (for the toll fee research and plaza matching)
#   3. Valhalla graph (all cities in one tile set)       -> data/valhalla
#   4. OSRM graph (car, MLD) for the route benchmark      -> data/osrm
# Run from the repo root: bash infra/routing/build.sh   (needs Docker)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DATA="$ROOT/data"
# Docker on Windows needs a Windows-style path for bind mounts.
MOUNT="$(cygpath -m "$DATA" 2>/dev/null || echo "$DATA")"
INFRA="$(cygpath -m "$ROOT/infra/routing" 2>/dev/null || echo "$ROOT/infra/routing")"
CITIES="in-dl-ncr in-mh-mumbai in-ka-bengaluru in-tn-chennai in-tg-hyderabad"

echo "== 1-2. osmium: city extracts and toll booths"
mkdir -p "$DATA/osm/cities" "$DATA/osm/admin" "$DATA/tolls"
# Reading the 1.7 GB file through Docker Desktop's Windows file share fails ("Read failed:
# Cannot allocate memory"), so osmium works on a copy in a Docker volume (scarride-osm).
MSYS_NO_PATHCONV=1 docker run --rm -v "$MOUNT:/data" -v scarride-osm:/work -v "$INFRA:/infra:ro" ubuntu:24.04 bash -c '
  set -e
  apt-get update -qq >/dev/null && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq osmium-tool >/dev/null
  osmium --version | head -1
  cmp -s /data/osm/india-latest.osm.pbf /work/india-latest.osm.pbf || cp /data/osm/india-latest.osm.pbf /work/
  mkdir -p /work/cities
  # One city per pass: all of them at once needs more than the 8 GB Docker has.
  for c in '"$CITIES"'; do
    bbox=$(grep "\"$c.osm.pbf\"" /infra/extracts.json | sed "s/.*\[\(.*\)\].*/\1/" | tr -d " ")
    echo "   $c bbox $bbox"
    osmium extract -b "$bbox" --overwrite /work/india-latest.osm.pbf -o /work/cities/$c.osm.pbf
  done
  for c in '"$CITIES"'; do
    cp /work/cities/$c.osm.pbf /data/osm/cities/
    osmium tags-filter --overwrite /work/cities/$c.osm.pbf n/barrier=toll_booth -o /tmp/$c-tolls.osm.pbf
    osmium export --overwrite /tmp/$c-tolls.osm.pbf -f geojson -o /data/tolls/$c-booths.geojson
    # City and district boundaries, to count stops per city (infra/transit/cities.mjs).
    osmium tags-filter --overwrite /work/cities/$c.osm.pbf r/boundary=administrative -o /tmp/$c-admin.osm.pbf
    osmium export --overwrite /tmp/$c-admin.osm.pbf --geometry-types=polygon -f geojson -o /data/osm/admin/$c.geojson
  done
  osmium merge --overwrite /work/cities/*.osm.pbf -o /work/cities-merged.osm.pbf
  cp /work/cities-merged.osm.pbf /data/osm/
  ls -la /data/osm/cities /data/tolls
'

echo "== 3. Valhalla tiles"
mkdir -p "$DATA/valhalla"
cp "$DATA"/osm/cities/*.osm.pbf "$DATA/valhalla/"
MSYS_NO_PATHCONV=1 docker run --rm -v "$MOUNT/valhalla:/custom_files" \
  -e serve_tiles=False -e build_admins=True -e build_time_zones=True -e build_elevation=False \
  -e force_rebuild=True -e use_tiles_ignore_pbf=False \
  ghcr.io/valhalla/valhalla-scripted:latest

echo "== 4. OSRM (car, MLD)"
mkdir -p "$DATA/osrm"
cp "$DATA/osm/cities-merged.osm.pbf" "$DATA/osrm/cities.osm.pbf"
MSYS_NO_PATHCONV=1 docker run --rm -v "$MOUNT/osrm:/data" ghcr.io/project-osrm/osrm-backend:latest \
  bash -c 'osrm-extract -p /opt/car.lua /data/cities.osm.pbf && osrm-partition /data/cities.osrm && osrm-customize /data/cities.osrm'
echo "== done"
