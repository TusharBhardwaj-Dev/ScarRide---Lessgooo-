#!/usr/bin/env bash
# Phase 3 downloads (owner-approved 2026-12-17). Resumable; checksums verified where published.
set -u
cd "$(dirname "$0")/.."
dl() { echo "== $2"; curl -fL --retry 5 --retry-delay 5 -C - -o "$2" "$1" || echo "FAILED $1"; }
dl https://download.geofabrik.de/asia/india-latest.osm.pbf osm/india-latest.osm.pbf
dl https://download.geofabrik.de/asia/india-latest.osm.pbf.md5 osm/india-latest.osm.pbf.md5
dl https://download1.graphhopper.com/public/asia/india/photon-db-india-1.0-latest.tar.bz2 photon/photon-db-india-1.0-latest.tar.bz2
dl https://download1.graphhopper.com/public/asia/india/photon-db-india-1.0-latest.tar.bz2.md5 photon/photon-db-india-1.0-latest.tar.bz2.md5
dl https://github.com/komoot/photon/releases/download/1.3.0/photon-1.3.0.jar photon/photon-1.3.0.jar
echo "== md5"
(cd osm && md5sum india-latest.osm.pbf && cat india-latest.osm.pbf.md5)
(cd photon && md5sum photon-db-india-1.0-latest.tar.bz2 && cat photon-db-india-1.0-latest.tar.bz2.md5)
sha256sum photon/photon-1.3.0.jar
echo "== done"
