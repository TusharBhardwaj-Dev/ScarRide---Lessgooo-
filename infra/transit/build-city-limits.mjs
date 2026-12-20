/**
 * Writes config/areas/<area>.limits.json: the limits of each city of a shared area, simplified to
 * about 50 m, so the API can tell which city a ride starts in (each city has its own cab fares).
 * Source: OpenStreetMap boundaries in data/osm/admin (infra/routing/build.sh), © OpenStreetMap
 * contributors, ODbL.
 *
 * Usage: node infra/transit/build-city-limits.mjs in-dl-ncr
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { citiesOf } from './cities.mjs';

const root = join(fileURLToPath(import.meta.url), '../../..');
const { parse } = createRequire(join(root, 'packages/config/package.json'))('yaml');
const area = process.argv[2];
if (!area) throw new Error('Usage: node infra/transit/build-city-limits.mjs <area>');
const TOLERANCE_DEG = 0.0005;

/** Douglas-Peucker, without recursion. */
function simplify(points) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  // A closed ring starts and ends at one point: split it at the point farthest from there.
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const len = Math.hypot(bx - ax, by - ay);
    let far = 0;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const d = len
        ? Math.abs((by - ay) * x - (bx - ax) * y + bx * ay - by * ax) / len
        : Math.hypot(x - ax, y - ay);
      if (d > far) [far, at] = [d, i];
    }
    if (far > TOLERANCE_DEG) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => p.map((v) => Number(v.toFixed(5))));
}

const { features } = JSON.parse(
  readFileSync(join(root, 'data/osm/admin', `${area}.geojson`), 'utf8'),
);
const polygons = (key) => {
  const hits = features.filter(({ properties: p }) =>
    [p['name:en'], p.name].some((n) => `${p.admin_level}:${n}` === key),
  );
  if (!hits.length) throw new Error(`No boundary "${key}" in the map data`);
  return hits.flatMap(({ geometry: g }) =>
    (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates])
      .map((rings) => rings.map(simplify).filter((r) => r.length > 3))
      .filter((rings) => rings.length),
  );
};

const cities = citiesOf(root, area, parse).map((c) =>
  c.within.km
    ? { id: c.id, center: c.center, km: c.within.km }
    : {
        id: c.id,
        inside: c.within.admin.flatMap(polygons),
        outside: (c.within.except ?? []).flatMap(polygons),
      },
);
// Boundaries win over distances.
cities.sort((a, b) => Number('km' in a) - Number('km' in b));
const out = join(root, 'config/areas', `${area}.limits.json`);
writeFileSync(out, JSON.stringify({ source: '© OpenStreetMap contributors, ODbL', cities }) + '\n');
console.log(out, cities.map((c) => c.id).join(' '), `${JSON.stringify(cities).length} bytes`);
