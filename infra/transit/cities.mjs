/**
 * Counts each feed's stops per city, for an area whose map and timetables are shared by several
 * cities (config/areas). Only stops that some trip serves count. A city's limits are the
 * OpenStreetMap boundaries named in its config file, or a distance from its centre.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Is a point inside a closed ring of [lng, lat] points? */
export function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPolygon = (at, [outer, ...holes]) => inRing(at, outer) && !holes.some((h) => inRing(at, h));
const inGeometry = (at, g) =>
  (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]).some((p) => inPolygon(at, p));

const km = (a, b) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  return Math.hypot((a[1] - b[1]) * 110.574, (a[0] - b[0]) * 111.32 * Math.cos(lat));
};

/** Returns a function that names the city of a point, or null. Boundaries win over distances. */
export function cityFinder(cities, boundaries) {
  const find = (key) => {
    const hits = boundaries.features.filter((f) => {
      const p = f.properties;
      return [p['name:en'], p.name].some((n) => `${p.admin_level}:${n}` === key);
    });
    if (hits.length === 0) throw new Error(`No boundary "${key}" in the map data`);
    return hits.map((f) => f.geometry);
  };
  const tests = cities.map((c) => {
    if (!c.within) throw new Error(`${c.id}: "within" is needed to count its stops`);
    if (c.within.km) return { id: c.id, byKm: true, test: (at) => km(at, c.center) <= c.within.km };
    const yes = c.within.admin.flatMap(find);
    const no = (c.within.except ?? []).flatMap(find);
    return {
      id: c.id,
      byKm: false,
      test: (at) => yes.some((g) => inGeometry(at, g)) && !no.some((g) => inGeometry(at, g)),
    };
  });
  tests.sort((a, b) => Number(a.byKm) - Number(b.byKm));
  return (at) => tests.find((t) => t.test(at))?.id ?? null;
}

/** The cities of an area, or an empty list when the area is a single city. */
export function citiesOf(root, area, parse) {
  const dir = join(root, 'config/regions');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
    .map((f) => parse(readFileSync(join(dir, f), 'utf8')))
    .filter((c) => c.area === area);
}

export function loadCityFinder(root, area, parse) {
  const cities = citiesOf(root, area, parse);
  if (cities.length === 0) return null;
  const file = join(root, 'data/osm/admin', `${area}.geojson`);
  if (!existsSync(file)) throw new Error(`${file} is missing: run infra/routing/build.sh`);
  return { cities, find: cityFinder(cities, JSON.parse(readFileSync(file, 'utf8'))) };
}

/** { city id: stops with service }, one entry per city, 0 included. */
export function countStops({ cities, find }, stops, served) {
  const out = Object.fromEntries(cities.map((c) => [c.id, 0]));
  for (const s of stops) {
    if (!served.has(s.stop_id)) continue;
    const id = find([Number(s.stop_lon), Number(s.stop_lat)]);
    if (id) out[id] += 1;
  }
  return out;
}
