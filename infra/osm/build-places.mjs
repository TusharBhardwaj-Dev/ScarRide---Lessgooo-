/**
 * Writes packs/<area>/osm-places.json: railway stations, and public car parks near a station, from
 * the OpenStreetMap city extract (infra/routing/build.sh). © OpenStreetMap contributors, ODbL.
 *
 * Usage: node infra/osm/build-places.mjs in-tg-hyderabad [more areas]
 */
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPbf } from './pbf.mjs';

const root = join(fileURLToPath(import.meta.url), '../../..');
const NEAR_M = 400;
const URBAN = /metro|rapidx|rrts|monorail/i;
const FREIGHT = /dfc/i;
const PUBLIC = new Set([undefined, 'yes', 'permissive', 'unknown']);

const metres = (a, b) =>
  Math.hypot(
    (a[1] - b[1]) * 110_574,
    (a[0] - b[0]) * 111_320 * Math.cos(((a[1] + b[1]) * Math.PI) / 360),
  );
const round = (at) => at.map((v) => Number(v.toFixed(5)));
const clean = (s) => s?.trim().replace(/\s+/g, ' ');

function build(area) {
  const file = join(root, 'data/osm/cities', `${area}.osm.pbf`);
  const stations = [];
  const parking = [];
  const wanted = new Map();
  const take = (kind, id, at, tags) => {
    if (/^(station|halt)$/.test(tags.railway ?? ''))
      stations.push({ id: `${kind}${id}`, at, tags });
    if (tags.amenity === 'parking') parking.push({ id: `${kind}${id}`, at, tags });
  };
  readPbf(file, {
    node: (id, lng, lat, tags) => tags && take('n', id, [lng, lat], tags),
    way: (id, refs, tags) => {
      if (!tags || (tags.amenity !== 'parking' && !/^(station|halt)$/.test(tags.railway ?? '')))
        return;
      const points = [];
      for (const r of refs.slice(0, -1)) wanted.set(r, [...(wanted.get(r) ?? []), points]);
      take('w', id, points, tags);
    },
  });
  // Second pass: where the corners of those areas are. Their middle stands for the area.
  readPbf(file, {
    node: (id, lng, lat) => wanted.get(id)?.forEach((points) => points.push([lng, lat])),
  });
  for (const x of [...stations, ...parking])
    if (Array.isArray(x.at[0]))
      x.at = [0, 1].map((i) => x.at.reduce((a, p) => a + p[i], 0) / x.at.length);

  const isUrban = ({ tags: g }) =>
    !!g.station?.match(/subway|metro|light_rail|monorail/i) ||
    g.subway === 'yes' ||
    URBAN.test(`${g.network} ${g.name}`);
  const rail = stations
    .filter((s) => s.tags.name && !isUrban(s) && !FREIGHT.test(`${s.tags.network} ${s.tags.name}`))
    .map(({ id, at, tags: g }) => ({
      id,
      name: {
        en: clean(g['name:en'] ?? g.name),
        ...(g['name:hi'] ? { hi: clean(g['name:hi']) } : {}),
      },
      ...(/^[A-Z]{2,5}$/.test(g.ref ?? '') ? { code: g.ref } : {}),
      at: round(at),
      ...(g.railway === 'halt' ? { halt: true } : {}),
    }))
    .filter((s, i, all) => !s.code || all.findIndex((x) => x.code === s.code) === i)
    .sort((a, b) => a.name.en.localeCompare(b.name.en, 'en'));

  const lots = parking.flatMap(({ id, at, tags: g }) => {
    if (!PUBLIC.has(g.access) || g.park_ride === 'no' || g.historic) return [];
    if (g.parking === 'lane' || /gate$/i.test(g.name ?? '')) return [];
    const near = stations
      .map((s) => ({ name: clean(s.tags['name:en'] ?? s.tags.name), m: metres(at, s.at) }))
      .filter((s) => s.name && s.m <= NEAR_M)
      .sort((a, b) => a.m - b.m)[0];
    if (!near) return [];
    const capacity = Number(g.capacity);
    return [
      {
        id,
        at: round(at),
        station: near.name,
        stationM: Math.round(near.m),
        ...(g.name ? { name: clean(g.name) } : {}),
        /** Marked as the station's own car park, not just one nearby. */
        forStation: g.park_ride === 'yes' || /(metro|station|railway).*park/i.test(g.name ?? ''),
        fee: /^(no|rs\.? ?0)$/i.test(g.fee ?? '') ? 'free' : g.fee ? 'charged' : 'unknown',
        ...(capacity > 0 ? { capacity } : {}),
      },
    ];
  });
  lots.sort((a, b) => a.station.localeCompare(b.station, 'en') || a.stationM - b.stationM);
  const out = join(root, 'packs', area, 'osm-places.json');
  writeFileSync(
    out,
    JSON.stringify(
      {
        source: '© OpenStreetMap contributors, ODbL',
        // The day the country file was published by Geofabrik (docs/integrations/MATRIX.md).
        extractedOn: statSync(file).mtime.toISOString().slice(0, 10),
        railStations: rail,
        parking: lots,
      },
      null,
      1,
    ) + '\n',
  );
  console.log(area, `${rail.length} railway stations,`, `${lots.length} car parks near a station`);
}

const areas = process.argv.slice(2);
if (!areas.length) throw new Error('Usage: node infra/osm/build-places.mjs <area> [more]');
areas.forEach(build);
