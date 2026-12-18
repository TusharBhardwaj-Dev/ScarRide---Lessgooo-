#!/usr/bin/env node
/**
 * Builds the timetable part of a region pack (ADR-007):
 *   1. picks the owner-downloaded GTFS zips listed in infra/transit/feeds.yaml
 *   2. validates each with MobilityData's GTFS validator (Docker)
 *   3. writes packs/<region>/<version>/transit.yaml: sources, licence, dates, quality
 *   4. builds the OpenTripPlanner graph in data/otp/<region>/ (GTFS + the region's OSM extract)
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
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync, strFromU8 } from 'fflate';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'packages/config/package.json'));
const { parse, stringify } = require('yaml');

export const OTP_IMAGE = 'opentripplanner/opentripplanner:2.10.0';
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
    'JAVA_TOOL_OPTIONS=-Xmx3g',
    '-v',
    `${mount(dir)}:/var/opentripplanner`,
    OTP_IMAGE,
    '--build',
    '--save',
  ]);
  return dir;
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
  const regionCfg = parse(readFileSync(join(root, 'config/regions', `${arg}.yaml`), 'utf8'));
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
    const dest = join(packDir, 'gtfs', `${feed.id}.zip`);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    const d = describeFeed(buf);
    const v = validate(arg, feed.id, dest);
    const feedDate = d.feedVersion && /^\d{8}$/.test(d.feedVersion) ? d.feedVersion : null;
    const described = {
      ...d,
      feedDate: feedDate
        ? `${feedDate.slice(0, 4)}-${feedDate.slice(4, 6)}-${feedDate.slice(6, 8)}`
        : null,
    };
    feeds.push({
      ...feed,
      path: dest,
      sha256: sha256(buf),
      bytes: buf.length,
      file: name,
      described,
      validation: v,
      quality: qualityBadge(described, v),
    });
    console.log(
      `OK ${feed.id}: ${d.routes} routes, ${d.stops} stops, ${v.errors} errors, ${v.warnings} warnings`,
    );
  }

  const manifest = {
    region: arg,
    version: regionCfg.pack.version,
    builtOn: today,
    engine: OTP_IMAGE,
    feeds: feeds.map((f) => ({
      id: f.id,
      mode: f.mode,
      publisher: f.publisher,
      url: f.url,
      licence: f.licence,
      licenceCheckedOn: f.licenceCheckedOn,
      attribution: f.attribution,
      file: f.file,
      fetchedOn: today,
      sha256: f.sha256,
      bytes: f.bytes,
      agencies: f.described.agencies,
      routes: f.described.routes,
      stops: f.described.stops,
      serviceFrom: f.described.serviceFrom,
      serviceTo: f.described.serviceTo,
      feedDate: f.described.feedDate,
      fares: f.described.fares.v1 || f.described.fares.v2 ? 'in feed' : 'not in feed',
      validator: {
        errors: f.validation.errors,
        warnings: f.validation.warnings,
        codes: f.validation.errorCodes,
      },
      quality: f.quality,
    })),
  };
  writeFileSync(join(packDir, 'transit.yaml'), stringify(manifest));
  console.log(`wrote ${join(packDir, 'transit.yaml')}`);
  if (feeds.length === 0) {
    console.log('No usable feeds: no OTP graph built.');
    return;
  }
  buildOtp(arg, feeds, join(root, 'data/osm/cities', `${arg}.osm.pbf`));
  console.log(`graph built in data/otp/${arg}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
