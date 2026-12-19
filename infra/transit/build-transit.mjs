#!/usr/bin/env node
/**
 * Builds the timetable part of a region pack (ADR-007):
 *   1. picks the owner-downloaded GTFS zips listed in infra/transit/feeds.yaml
 *   2. tidies each one (files at the top level, no OS junk) and applies the fixes listed
 *      in feeds.yaml, recording every change; the result stays in data/transit/feeds/
 *      (never in packs/, never served: the raw data is not ours to pass on)
 *   3. validates it with MobilityData's GTFS validator (Docker)
 *   4. writes packs/<region>/<version>/transit.yaml: sources, licence, dates, quality, changes
 *      and fares.yaml, the operators' own station-to-station fares (see fares.mjs)
 *      and stations.yaml, the station guides (see stations.mjs), where the licence allows it
 *      and timetable.json, the timetable for phones (see timetable.mjs), on the same condition
 *   5. builds the region's engine data from the feeds in use and the region's OSM extract:
 *      an OpenTripPlanner graph in data/otp/<region>/, or with `engine: motis` in feeds.yaml
 *      a MOTIS dataset in the Docker volume scarride-motis-<region>.
 *      Feeds whose service dates have ended are left out.
 *
 *   node infra/transit/build-transit.mjs in-tg-hyderabad
 *   node infra/transit/build-transit.mjs --fixture     # engine test graph, not a real service
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync, strFromU8 } from 'fflate';
import { countStops, loadCityFinder } from './cities.mjs';
import { buildFareTable } from './fares.mjs';
import { buildLines, buildStationGuides, guideFacts } from './stations.mjs';
import { buildTimetable } from './timetable.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'packages/config/package.json'));
const { parse, stringify } = require('yaml');

export const OTP_IMAGE = 'opentripplanner/opentripplanner:2.10.0';
export const MOTIS_IMAGE = 'ghcr.io/motis-project/motis:2.11.4';
const VALIDATOR_IMAGE = 'ghcr.io/mobilitydata/gtfs-validator:latest';
const today = new Date().toISOString().slice(0, 10);
const docker = (args) =>
  execFileSync('docker', args, {
    stdio: 'inherit',
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
const mount = (p) => p.replace(/\\/g, '/');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Minimal CSV reader (GTFS: comma separated, optional quotes, header row). */
export function csv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') ((cell += '"'), i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      (row.push(cell), rows.push(row), (row = []), (cell = ''));
    } else cell += c;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim() !== ''));
  const keys = (head ?? []).map((k) => k.trim().replace(/^﻿/, ''));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** GTFS CSV writer: quotes a field only when it needs it. */
export function toCsv(rows, keys) {
  const cell = (v) => {
    const t = String(v ?? '');
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return (
    [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n') + '\n'
  );
}

/** Line colours named in a feed's route names (Delhi Metro: "PINK_Shiv Vihar to Majlis Park"). */
const LINE_WORDS = {
  RED: ['Red Line', 'Red', 'E31E24', 'FFFFFF'],
  YELLOW: ['Yellow Line', 'Yellow', 'F2C200', '000000'],
  BLUE: ['Blue Line', 'Blue', '1E5AA8', 'FFFFFF'],
  GREEN: ['Green Line', 'Green', '2E8B47', 'FFFFFF'],
  VIOLET: ['Violet Line', 'Violet', '7E3F98', 'FFFFFF'],
  MAGENTA: ['Magenta Line', 'Magenta', 'B0247B', 'FFFFFF'],
  PINK: ['Pink Line', 'Pink', 'E5649A', '000000'],
  GRAY: ['Grey Line', 'Grey', '8A8A8A', '000000'],
  'ORANGE/AIRPORT': ['Airport Express Line', 'Airport', 'F28C28', '000000'],
  AQUA: ['Aqua Line', 'Aqua', '00A3B4', '000000'],
  RAPID: ['Rapid Metro', 'Rapid', '1C9AD6', '000000'],
};

/**
 * Tidies a downloaded GTFS zip and applies the fixes from feeds.yaml.
 * Returns the new zip and a plain-language list of every change, for the manifest.
 */
export function normaliseFeed(zipBuf, fixes = {}) {
  const files = unzipSync(new Uint8Array(zipBuf));
  const changes = [];
  const out = {};
  const dropped = [];
  const nested = new Set();
  for (const [path, data] of Object.entries(files)) {
    const name = path.split('/').pop();
    if (!name || path.startsWith('__MACOSX/') || name.startsWith('.')) {
      if (name) dropped.push(path);
      continue;
    }
    if (!name.endsWith('.txt')) {
      dropped.push(path);
      continue;
    }
    if (path.includes('/')) nested.add(path.split('/').slice(0, -1).join('/'));
    out[name] = data;
  }
  if (dropped.length)
    changes.push(`Removed ${dropped.length} files that are not GTFS (macOS system files).`);
  if (nested.size)
    changes.push(`Moved the GTFS files out of the folder ${[...nested].join(', ')}.`);

  for (const name of fixes.padShortRows ?? []) {
    const data = out[name];
    if (!data) continue;
    const rows = csv(strFromU8(data));
    const keys = Object.keys(rows[0] ?? {});
    // csv() already fills missing trailing cells with ''; rewriting gives full-length rows.
    out[name] = new TextEncoder().encode(toCsv(rows, keys));
    changes.push(`Filled in the missing empty columns in ${name} so every row matches its header.`);
  }

  const routesTxt = out['routes.txt'];
  if (routesTxt && (fixes.routeType !== undefined || fixes.lineNames)) {
    const routes = csv(strFromU8(routesTxt));
    const keys = Object.keys(routes[0] ?? {});
    for (const k of ['route_color', 'route_text_color'])
      if (fixes.lineNames && !keys.includes(k)) keys.push(k);
    if (fixes.routeType !== undefined) {
      const was = [...new Set(routes.map((r) => r.route_type))].join(', ');
      for (const r of routes) r.route_type = String(fixes.routeType);
      changes.push(
        `Route type changed from ${was} (bus) to ${fixes.routeType} (rail) for ${routes.length} routes: the service is a train.`,
      );
    }
    if (fixes.lineNames === 'colour-prefix') {
      let n = 0;
      for (const r of routes) {
        const m = /^([A-Z/]+)_(.*)$/.exec(r.route_long_name);
        const w = m && LINE_WORDS[m[1]];
        if (!m || !w) continue;
        const [line, short, colour, text] = w;
        r.route_long_name = `${line}: ${m[2].replace(/\s+/g, ' ').trim()}`;
        r.route_short_name = short;
        r.route_color ||= colour;
        r.route_text_color ||= text;
        n++;
      }
      changes.push(
        `Line names tidied ("PINK_Shiv Vihar to Majlis Park" → "Pink Line: Shiv Vihar to Majlis Park") and line colours added from the colour named in each line (${n} of ${routes.length} routes).`,
      );
    }
    out['routes.txt'] = new TextEncoder().encode(toCsv(routes, keys));
  }
  if (routesTxt && fixes.lines) {
    const routes = csv(strFromU8(out['routes.txt']));
    const renamed = [];
    for (const r of routes) {
      const name = fixes.lines[r.route_id];
      if (!name) continue;
      renamed.push(`"${r.route_short_name}" → "${name}"`);
      r.route_short_name = name;
      r.route_long_name = name;
    }
    out['routes.txt'] = new TextEncoder().encode(toCsv(routes, Object.keys(routes[0])));
    changes.push(`Line names made readable: ${renamed.join(', ')}.`);
  }

  for (const rule of fixes.lastTrains ?? []) changes.push(dropLateTrains(out, rule));
  return { zip: zipSync(out, { level: 6 }), changes };
}

/**
 * Leaves out trains that start after the last one the operator publishes. Sending someone
 * to a train that may not run is worse than showing one train too few.
 */
export function dropLateTrains(out, { route, published, graceMin = 1 }) {
  const sec = (t) => {
    const [h, m, s = 0] = t.split(':').map(Number);
    return h * 3600 + m * 60 + s;
  };
  const limit = sec(published) + graceMin * 60;
  const trips = csv(strFromU8(out['trips.txt']));
  const times = csv(strFromU8(out['stop_times.txt']));
  const onRoute = new Set(trips.filter((t) => t.route_id === route).map((t) => t.trip_id));
  const first = new Map();
  for (const st of times) {
    if (!onRoute.has(st.trip_id)) continue;
    const s = sec(st.departure_time);
    if (s < (first.get(st.trip_id) ?? Infinity)) first.set(st.trip_id, s);
  }
  const late = new Set([...first].filter(([, s]) => s > limit).map(([id]) => id));
  if (late.size === 0) throw new Error(`lastTrains: no ${route} train starts after ${published}`);
  const write = (name, rows) => {
    const keys = Object.keys(rows[0]);
    out[name] = new TextEncoder().encode(
      toCsv(
        rows.filter((r) => !late.has(r.trip_id)),
        keys,
      ),
    );
  };
  write('trips.txt', trips);
  write('stop_times.txt', times);
  return `Left out ${late.size} ${route} trains that start after ${published}, the last train the operator publishes, because they may not run.`;
}

/** What the feed says about itself: service dates, operators, stops, fares. */
export function describeFeed(zipBuf) {
  const files = unzipSync(new Uint8Array(zipBuf));
  const read = (name) => {
    const key = Object.keys(files).find((k) => k.split('/').pop() === name);
    return key ? csv(strFromU8(files[key])) : null;
  };
  const cal = read('calendar.txt') ?? [];
  const dates = (read('calendar_dates.txt') ?? []).map((d) => d.date);
  const starts = [...cal.map((c) => c.start_date), ...dates].filter(Boolean).sort();
  const ends = [...cal.map((c) => c.end_date), ...dates].filter(Boolean).sort();
  const iso = (d) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null);
  const info = (read('feed_info.txt') ?? [])[0];
  const routes = read('routes.txt') ?? [];
  return {
    agencies: (read('agency.txt') ?? []).map((a) => a.agency_name),
    routes: routes.length,
    routeTypes: [...new Set(routes.map((r) => r.route_type))].sort(),
    stops: (read('stops.txt') ?? []).length,
    serviceFrom: iso(starts[0]),
    serviceTo: iso(ends.at(-1)),
    feedVersion: info?.feed_version || null,
    fares: {
      v1: Boolean(read('fare_attributes.txt')?.length),
      v2: Boolean(read('fare_products.txt')?.length),
    },
    files: Object.keys(files).map((k) => k.split('/').pop()),
  };
}

function validate(region, id, zipPath) {
  const out = join(root, 'data/transit/validation', region, id);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  docker([
    'run',
    '--rm',
    '-v',
    `${mount(dirname(zipPath))}:/in:ro`,
    '-v',
    `${mount(out)}:/out`,
    VALIDATOR_IMAGE,
    '-i',
    `/in/${zipPath.split(/[\\/]/).pop()}`,
    '-o',
    '/out',
    '-c',
    'in',
  ]);
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  const count = (sev) =>
    (report.notices ?? [])
      .filter((n) => n.severity === sev)
      .reduce((a, n) => a + (n.totalNotices ?? 0), 0);
  const codes = (sev) =>
    (report.notices ?? []).filter((n) => n.severity === sev).map((n) => n.code);
  return {
    errors: count('ERROR'),
    warnings: count('WARNING'),
    errorCodes: codes('ERROR'),
    report: `data/transit/validation/${region}/${id}/report.html`,
  };
}

/** good: clean, current, fares present; fair: warnings, old or no fares; poor: errors or expired. */
export function qualityBadge(f, v, on = today) {
  if (v.errors > 0 || !f.serviceTo || f.serviceTo < on) return 'poor';
  const ageDays = f.feedDate ? (Date.parse(on) - Date.parse(f.feedDate)) / 86400_000 : Infinity;
  if (v.warnings > 0 || !(f.fares.v1 || f.fares.v2) || ageDays > 365) return 'fair';
  return 'good';
}

function otpConfigs(feeds) {
  return {
    'build-config.json': {
      transitServiceStart: '-P30D',
      transitServiceEnd: 'P1Y',
      transitFeeds: feeds.map((f) => ({ type: 'gtfs', feedId: f.id, source: `${f.id}-gtfs.zip` })),
      osm: [{ source: 'region.osm.pbf' }],
      // GTFS fares v1 (fare_attributes + fare_rules) become per-leg fare products.
      fares: 'gtfs',
    },
    'router-config.json': {
      routingDefaults: { numItineraries: 5, walkSpeed: 1.25 },
      server: { apiProcessingTimeout: '5s' },
    },
    'otp-config.json': { otpFeatures: { GtfsGraphQlApi: true } },
  };
}

function buildOtp(region, feeds, osm) {
  const dir = join(root, 'data/otp', region);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(osm, join(dir, 'region.osm.pbf'));
  for (const f of feeds) copyFileSync(f.path, join(dir, `${f.id}-gtfs.zip`));
  for (const [name, body] of Object.entries(otpConfigs(feeds)))
    writeFileSync(join(dir, name), JSON.stringify(body, null, 2));
  docker([
    'run',
    '--rm',
    '-e',
    `JAVA_TOOL_OPTIONS=-Xmx${process.env.OTP_BUILD_MEMORY ?? '3g'}`,
    '-v',
    `${mount(dir)}:/var/opentripplanner`,
    OTP_IMAGE,
    '--build',
    '--save',
  ]);
  return dir;
}

export function motisConfig(feeds) {
  return {
    osm: 'region.osm.pbf',
    timetable: {
      first_day: 'TODAY',
      num_days: 365,
      railviz: false,
      with_shapes: true,
      datasets: Object.fromEntries(feeds.map((f) => [f.id, { path: `${f.id}-gtfs.zip` }])),
    },
    street_routing: true,
    geocoding: false,
    reverse_geocoding: false,
  };
}

/**
 * MOTIS writes memory-mapped files, which fail on a Windows folder mounted into Docker, so
 * its data lives in a Docker volume. The inputs are kept in data/motis/<region>/.
 */
function buildMotis(region, feeds, osm) {
  const dir = join(root, 'data/motis', region);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(osm, join(dir, 'region.osm.pbf'));
  for (const f of feeds) copyFileSync(f.path, join(dir, `${f.id}-gtfs.zip`));
  writeFileSync(join(dir, 'config.yml'), stringify(motisConfig(feeds)));
  const volume = `scarride-motis-${region}`;
  docker([
    'run',
    '--rm',
    '-v',
    `${volume}:/data`,
    '-v',
    `${mount(dir)}:/src:ro`,
    '-w',
    '/data',
    '--entrypoint',
    'sh',
    MOTIS_IMAGE,
    '-c',
    'rm -rf /data/* && cp /src/* /data/ && /motis import',
  ]);
  return volume;
}

/** Stop ids used by any trip. Reads one column, because bus files have millions of rows. */
function servedStops(data) {
  const lines = strFromU8(data).split(/\r?\n/);
  const col = (lines[0] ?? '')
    .replace(/^\uFEFF/, '')
    .split(',')
    .indexOf('stop_id');
  if (col < 0) throw new Error('stop_times.txt has no stop_id column');
  return new Set(
    lines.slice(1).flatMap((l) => (l ? [l.split(',')[col]?.replaceAll('"', '')] : [])),
  );
}

function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('usage: build-transit.mjs <region-id> | --fixture');
    process.exit(2);
  }

  if (arg === '--fixture') {
    // Tiny made-up line in Hyderabad, only to test the engine adapter. Never a region pack.
    const src = join(root, 'infra/transit/fixture-gtfs');
    const files = Object.fromEntries(
      readdirSync(src).map((n) => [n, new Uint8Array(readFileSync(join(src, n)))]),
    );
    const tmp = join(root, 'data/transit/fixture-gtfs.zip');
    mkdirSync(dirname(tmp), { recursive: true });
    writeFileSync(tmp, zipSync(files));
    buildOtp(
      'fixture',
      [{ id: 'FIX', path: tmp }],
      join(root, 'data/osm/cities/in-tg-hyderabad.osm.pbf'),
    );
    console.log('fixture graph built in data/otp/fixture');
    return;
  }

  const config = parse(readFileSync(join(root, 'infra/transit/feeds.yaml'), 'utf8'));
  const region = config.regions[arg];
  if (!region) throw new Error(`No feeds configured for ${arg}`);
  // Neighbouring cities share an area file; a city on its own keeps these settings itself.
  const areaFile = join(root, 'config/areas', `${arg}.yaml`);
  const regionCfg = parse(
    readFileSync(
      existsSync(areaFile) ? areaFile : join(root, 'config/regions', `${arg}.yaml`),
      'utf8',
    ),
  );
  const finder = loadCityFinder(root, arg, parse);
  const packDir = join(root, 'packs', arg, regionCfg.pack.version);
  const downloads = join(root, region.downloads);
  const zips = existsSync(downloads) ? readdirSync(downloads).filter((n) => /\.zip$/i.test(n)) : [];

  const feeds = [];
  for (const feed of region.feeds) {
    if (!feed.licenceReviewed) {
      console.log(`SKIP ${feed.id}: licence not yet reviewed (feeds.yaml)`);
      continue;
    }
    const name = zips.find((z) => new RegExp(feed.match, 'i').test(z));
    if (!name) {
      console.log(`MISSING ${feed.id}: no zip matching /${feed.match}/ in ${region.downloads}`);
      continue;
    }
    const src = join(downloads, name);
    const buf = readFileSync(src);
    const { zip, changes } = normaliseFeed(buf, feed.fixes);
    // Kept on this machine only: data/ is not in git and not served.
    const dest = join(root, 'data/transit/feeds', arg, `${feed.id}.zip`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, zip);
    const d = describeFeed(zip);
    const v = validate(arg, feed.id, dest);
    const ymd = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : x ? String(x) : null);
    const described = { ...d, feedDate: ymd(feed.feedDate) };
    const expired = !!d.serviceTo && d.serviceTo < today;
    const status = expired && !feed.useExpired ? 'expired' : 'in use';
    const files = finder ? unzipSync(new Uint8Array(zip)) : {};
    feeds.push({
      ...feed,
      ...(finder
        ? {
            cities: countStops(
              finder,
              csv(strFromU8(files['stops.txt'])),
              servedStops(files['stop_times.txt']),
            ),
          }
        : {}),
      fetchedOn: statSync(src).mtime.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
      path: dest,
      sha256: sha256(buf),
      bytes: buf.length,
      file: name,
      described,
      validation: v,
      quality: qualityBadge(described, v),
      status,
      changes,
    });
    console.log(
      `${status === 'in use' ? 'OK' : 'EXPIRED'} ${feed.id}: ${d.routes} routes, ${d.stops} stops, service to ${d.serviceTo}, ${v.errors} errors, ${v.warnings} warnings`,
    );
    for (const c of changes) console.log(`   changed: ${c}`);
  }

  const manifest = {
    region: arg,
    version: regionCfg.pack.version,
    builtOn: today,
    engine: region.engine === 'motis' ? MOTIS_IMAGE : OTP_IMAGE,
    feeds: feeds.map((f) => ({
      id: f.id,
      mode: f.mode,
      publisher: f.publisher,
      url: f.url,
      licence: f.licence,
      licenceCheckedOn: f.licenceCheckedOn,
      attribution: f.attribution,
      file: f.file,
      fetchedOn: f.fetchedOn,
      sha256: f.sha256,
      bytes: f.bytes,
      agencies: f.described.agencies,
      routes: f.described.routes,
      stops: f.described.stops,
      ...(f.cities ? { cities: f.cities } : {}),
      serviceFrom: f.described.serviceFrom,
      serviceTo: f.described.serviceTo,
      feedDate: f.described.feedDate,
      fares: f.fareTable
        ? 'operator table'
        : f.faresDisagree
          ? 'out of date'
          : f.described.fares.v1 || f.described.fares.v2
            ? 'in feed'
            : 'not in feed',
      validator: {
        errors: f.validation.errors,
        warnings: f.validation.warnings,
        codes: f.validation.errorCodes,
      },
      quality: f.quality,
      status: f.status,
      changes: f.changes,
      notes: [...(f.faresDisagree ? [f.faresDisagree] : []), ...(f.notes ?? [])],
    })),
  };
  writeFileSync(join(packDir, 'transit.yaml'), stringify(manifest));
  const tables = feeds
    .filter((f) => f.fareTable && f.status === 'in use')
    .map((f) => {
      const files = unzipSync(new Uint8Array(readFileSync(f.path)));
      const read = (n) => (files[n] ? csv(strFromU8(files[n])) : []);
      return buildFareTable(parse(readFileSync(join(root, f.fareTable), 'utf8')), {
        stops: read('stops.txt'),
        stopTimes: read('stop_times.txt'),
        fareAttributes: read('fare_attributes.txt'),
        fareRules: read('fare_rules.txt'),
      });
    });
  if (tables.length) {
    const body = { region: arg, version: regionCfg.pack.version, tables };
    writeFileSync(
      join(packDir, 'fares.yaml'),
      `# Built by infra/transit/build-transit.mjs from packs/${arg}/fares/. Do not edit.\n${stringify(body, { collectionStyle: 'flow', lineWidth: 100 })}`,
    );
    for (const t of tables) {
      const all = t.rows.flat();
      console.log(
        `fares ${t.feed}: ${all.length} station pairs, ${all.filter((x) => x === null).length} unknown`,
      );
    }
  }
  // Station guides are served to phones, so only from feeds whose licence allows passing data on.
  const guided = feeds.find((f) => f.stationGuides && f.status === 'in use');
  if (guided) {
    const files = unzipSync(new Uint8Array(readFileSync(guided.path)));
    const read = (n) => csv(strFromU8(files[n]));
    const tables = {
      stops: read('stops.txt'),
      stopTimes: read('stop_times.txt'),
      trips: read('trips.txt'),
      routes: read('routes.txt'),
    };
    const stations = buildStationGuides(tables);
    const body = {
      region: arg,
      version: regionCfg.pack.version,
      feed: guided.id,
      source: guided.publisher,
      attribution: guided.attribution,
      feedDate: guided.described.feedDate,
      lines: buildLines(tables),
      stations,
    };
    writeFileSync(
      join(packDir, 'stations.yaml'),
      `# Built by infra/transit/build-transit.mjs from the operator's file. Do not edit.\n${stringify(body, { collectionStyle: 'flow', lineWidth: 100 })}`,
    );
    console.log('station guides', JSON.stringify(guideFacts(stations)));
  }
  // Phones download this file, so the same licence condition applies.
  const offline = feeds.find((f) => f.offlineTimetable && f.status === 'in use');
  if (offline) {
    const files = unzipSync(new Uint8Array(readFileSync(offline.path)));
    const read = (n) => (files[n] ? csv(strFromU8(files[n])) : []);
    const body = JSON.stringify({
      format: 1,
      area: arg,
      feed: offline.id,
      publisher: offline.publisher,
      attribution: offline.attribution,
      feedDate: offline.described.feedDate,
      from: offline.described.serviceFrom,
      to: offline.described.serviceTo,
      ...buildTimetable({
        stops: read('stops.txt'),
        stopTimes: read('stop_times.txt'),
        trips: read('trips.txt'),
        routes: read('routes.txt'),
        calendar: read('calendar.txt'),
        calendarDates: read('calendar_dates.txt'),
      }),
    });
    writeFileSync(join(packDir, 'timetable.json'), `${body}\n`);
    console.log(`timetable for phones: ${Math.round(body.length / 1000)} KB`);
  }
  console.log(`wrote ${join(packDir, 'transit.yaml')}`);
  const inUse = feeds.filter((f) => f.status === 'in use');
  if (inUse.length === 0) {
    console.log('No usable feeds: no engine data built.');
    return;
  }
  if (process.argv.includes('--no-graph')) return;
  const osm = join(root, 'data/osm/cities', `${arg}.osm.pbf`);
  if (region.engine === 'motis')
    console.log(`MOTIS data built in the Docker volume ${buildMotis(arg, inUse, osm)}`);
  else {
    buildOtp(arg, inUse, osm);
    console.log(`graph built in data/otp/${arg}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
