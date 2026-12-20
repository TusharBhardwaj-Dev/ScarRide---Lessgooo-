import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { ContactSchema, LimitsContentSchema, type Contact, type LimitsContent } from './schemas.js';
import { FlagsSchema, type Flags } from './flags.js';
import {
  OsmPlacesSchema,
  PassesSchema,
  type OsmPlaces,
  type Passes,
  CityLimitsSchema,
  type CityLimits,
  BudgetsSchema,
  FareCardsSchema,
  type FareCard,
  listRegionFiles,
  RegionIndexSchema,
  AreaSchema,
  CityFileSchema,
  type Budgets,
  type Region,
  TollTableSchema,
  type TollTable,
  PackFaresSchema,
  PackStationsSchema,
  TicketRulesSchema,
  type TicketRules,
  type PackStations,
  TransitManifestSchema,
  type FareTable,
  type TransitManifest,
} from './regions.js';

/** Finds the repository root (the folder holding config/contact.yaml). */
export function findRepoRoot(start: string = process.cwd()): string {
  if (process.env.SCARRIDE_ROOT)
    return resolve(/* turbopackIgnore: true */ process.env.SCARRIDE_ROOT);
  let dir = resolve(/* turbopackIgnore: true */ start);
  for (;;) {
    if (existsSync(join(/* turbopackIgnore: true */ dir, 'config', 'contact.yaml'))) return dir;
    const parent = dirname(/* turbopackIgnore: true */ dir);
    if (parent === dir) throw new Error(`Could not find config/contact.yaml above ${start}`);
    dir = parent;
  }
}

export function readYaml<S extends z.ZodType>(file: string, schema: S): z.infer<S> {
  const raw: unknown = parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8'));
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid ${file}:\n${result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`,
    );
  }
  return result.data;
}

export function loadContact(root = findRepoRoot()): Contact {
  return readYaml(join(/* turbopackIgnore: true */ root, 'config', 'contact.yaml'), ContactSchema);
}

export function loadFlags(root = findRepoRoot()): Flags {
  return readYaml(join(/* turbopackIgnore: true */ root, 'config', 'flags.yaml'), FlagsSchema);
}

export const CONTENT_LANGS = ['en', 'hi'] as const;
export type ContentLang = (typeof CONTENT_LANGS)[number];

export function loadLimits(lang: ContentLang, root = findRepoRoot()): LimitsContent {
  return readYaml(
    join(/* turbopackIgnore: true */ root, 'content', `limits.${lang}.yaml`),
    LimitsContentSchema,
  );
}

/** Every city, each its own entry. Cities of one area get the bbox and files they share. */
export function loadRegions(root = findRepoRoot()): { defaultId: string; regions: Region[] } {
  const regions = listRegionFiles(root).map((f): Region => {
    const city = readYaml(
      join(/* turbopackIgnore: true */ root, 'config', 'regions', f),
      CityFileSchema,
    );
    if (`${city.id}.yaml` !== f)
      throw new Error(`config/regions/${f}: id must match the file name`);
    if (!('area' in city)) return { ...city, area: city.id };
    const file = join(/* turbopackIgnore: true */ root, 'config', 'areas', `${city.area}.yaml`);
    const { bbox, minZoom, pack } = readYaml(file, AreaSchema);
    return { ...city, bbox, minZoom, pack };
  });
  const index = readYaml(
    join(/* turbopackIgnore: true */ root, 'config', 'regions', '_index.yaml'),
    RegionIndexSchema,
  );
  if (!regions.some((r) => r.id === index.default)) {
    throw new Error(
      `config/regions/_index.yaml: default region "${index.default}" has no config file`,
    );
  }
  return { defaultId: index.default, regions };
}

/** City limits per area. Areas that are a single city have none. */
export function loadCityLimits(regions: Region[], root = findRepoRoot()): Map<string, CityLimits> {
  const out = new Map<string, CityLimits>();
  for (const area of new Set(regions.map((r) => r.area))) {
    const name = `${area}.limits.json`;
    const file = join(/* turbopackIgnore: true */ root, 'config', 'areas', name);
    const ids = regions.filter((r) => r.area === area).map((r) => r.id);
    if (!existsSync(/* turbopackIgnore: true */ file)) {
      if (ids.length > 1)
        throw new Error(
          `config/areas/${name} is missing: node infra/transit/build-city-limits.mjs ${area}`,
        );
      continue;
    }
    const { cities } = readYaml(file, CityLimitsSchema);
    if (
      cities
        .map((c) => c.id)
        .sort()
        .join() !== ids.sort().join()
    )
      throw new Error(`config/areas/${name}: must list exactly the cities of ${area}`);
    out.set(area, cities);
  }
  return out;
}

/** Railway stations and station car parks, by area (packs/<area>/osm-places.json). */
export function loadOsmPlaces(
  regions: readonly Region[],
  packsDir: string,
): Map<string, OsmPlaces> {
  const out = new Map<string, OsmPlaces>();
  for (const area of new Set(regions.map((r) => r.area))) {
    const file = join(/* turbopackIgnore: true */ packsDir, area, 'osm-places.json');
    if (existsSync(/* turbopackIgnore: true */ file))
      out.set(area, readYaml(file, OsmPlacesSchema));
  }
  return out;
}

/** Travel passes on sale. A pass for an unknown city or a repeated id is a mistake. */
export function loadPasses(regions: readonly Region[], root = findRepoRoot()): Passes {
  const file = join(/* turbopackIgnore: true */ root, 'config', 'passes.yaml');
  const all = readYaml(file, PassesSchema);
  const ids = all.passes.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw new Error('config/passes.yaml: duplicate id');
  for (const id of [...all.passes, ...all.others].flatMap((p) => p.regions))
    if (!regions.some((r) => r.id === id))
      throw new Error(`config/passes.yaml: unknown city "${id}"`);
  return all;
}

/** Toll fee tables per region (config/tolls/<region>.yaml). Regions without a file have none. */
export function loadTolls(root = findRepoRoot()): Map<string, TollTable> {
  const dir = join(/* turbopackIgnore: true */ root, 'config', 'tolls');
  const out = new Map<string, TollTable>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.yaml'))) {
    const table = readYaml(join(/* turbopackIgnore: true */ dir, f), TollTableSchema);
    if (`${table.region}.yaml` !== f)
      throw new Error(`config/tolls/${f}: region must be "${f.slice(0, -5)}"`);
    const ids = new Set<string>();
    for (const p of table.plazas) {
      if (ids.has(p.id)) throw new Error(`config/tolls/${f}: duplicate plaza id "${p.id}"`);
      ids.add(p.id);
    }
    out.set(table.region, table);
  }
  return out;
}

/** Notified auto and taxi fares. A card for an unknown city or a repeated id is a mistake. */
export function loadFareCards(regions: Region[], root = findRepoRoot()): FareCard[] {
  const file = join(/* turbopackIgnore: true */ root, 'config', 'cab-fares.yaml');
  const { cards } = readYaml(file, FareCardsSchema);
  const seen = new Set<string>();
  for (const c of cards) {
    if (seen.has(c.id)) throw new Error(`config/cab-fares.yaml: duplicate id "${c.id}"`);
    seen.add(c.id);
    const unknown = c.regions.find((id) => !regions.some((r) => r.id === id));
    if (unknown) throw new Error(`config/cab-fares.yaml: ${c.id} names unknown city "${unknown}"`);
  }
  return cards;
}

/** Budgets file; SCARRIDE_BUDGETS_FILE overrides it (used by tests with small caps). */
export function loadBudgets(
  root = findRepoRoot(),
  override = process.env.SCARRIDE_BUDGETS_FILE,
): Budgets {
  const file = override ?? join(/* turbopackIgnore: true */ root, 'config', 'budgets.yaml');
  return readYaml(file, BudgetsSchema);
}

/**
 * Timetable manifests for every region whose pack has one (packs/<id>/<version>/transit.yaml).
 * The manifest must name the same region and version as the region config.
 */
export function loadTransitManifests(
  regions: readonly Region[],
  packsDir: string,
): Map<string, TransitManifest> {
  const out = new Map<string, TransitManifest>();
  for (const r of regions) {
    const file = join(/* turbopackIgnore: true */ packsDir, r.area, r.pack.version, 'transit.yaml');
    if (!existsSync(/* turbopackIgnore: true */ file)) continue;
    const m = readYaml(file, TransitManifestSchema);
    if (m.region !== r.area || m.version !== r.pack.version)
      throw new Error(`${file} is for ${m.region} ${m.version}, not ${r.area} ${r.pack.version}`);
    out.set(r.id, m);
  }
  return out;
}

/** Fare tables for every region whose pack has them (packs/<id>/<version>/fares.yaml). */
export function loadFareTables(
  regions: readonly Region[],
  packsDir: string,
): Map<string, FareTable[]> {
  const out = new Map<string, FareTable[]>();
  for (const r of regions) {
    const file = join(/* turbopackIgnore: true */ packsDir, r.area, r.pack.version, 'fares.yaml');
    if (!existsSync(/* turbopackIgnore: true */ file)) continue;
    const f = readYaml(file, PackFaresSchema);
    if (f.region !== r.area || f.version !== r.pack.version)
      throw new Error(`${file} is for ${f.region} ${f.version}, not ${r.area} ${r.pack.version}`);
    out.set(r.id, f.tables);
  }
  return out;
}

/** Station guides for every region whose pack has them (packs/<id>/<version>/stations.yaml). */
export function loadStationGuides(
  regions: readonly Region[],
  packsDir: string,
): Map<string, PackStations> {
  const out = new Map<string, PackStations>();
  for (const r of regions) {
    const file = join(
      /* turbopackIgnore: true */ packsDir,
      r.area,
      r.pack.version,
      'stations.yaml',
    );
    if (!existsSync(/* turbopackIgnore: true */ file)) continue;
    const g = readYaml(file, PackStationsSchema);
    if (g.region !== r.area || g.version !== r.pack.version)
      throw new Error(`${file} is for ${g.region} ${g.version}, not ${r.area} ${r.pack.version}`);
    out.set(r.id, g);
  }
  return out;
}

/** A timetable phones may save (packs/<area>/<version>/timetable.json). */
export interface TimetableFile {
  /** Path under /packs/, with the content's own mark so that a changed file is noticed. */
  path: string;
  mark: string;
  bytes: number;
  area: string;
  feed: string;
  publisher: string;
  feedDate: string;
  /** Last date it has trains for. */
  to: string;
}

const TimetableHeadSchema = z.object({
  format: z.literal(1),
  area: z.string(),
  feed: z.string(),
  publisher: z.string(),
  attribution: z.string().min(1),
  feedDate: z.iso.date(),
  to: z.iso.date(),
});

export function loadTimetables(
  regions: readonly Region[],
  packsDir: string,
): Map<string, TimetableFile> {
  const out = new Map<string, TimetableFile>();
  for (const r of regions) {
    const dir = `${r.area}/${r.pack.version}`;
    const file = join(/* turbopackIgnore: true */ packsDir, dir, 'timetable.json');
    if (!existsSync(/* turbopackIgnore: true */ file)) continue;
    const raw = readFileSync(/* turbopackIgnore: true */ file);
    const head = TimetableHeadSchema.parse(JSON.parse(raw.toString('utf8')));
    if (head.area !== r.area) throw new Error(`${file} is for ${head.area}, not ${r.area}`);
    const mark = createHash('sha256').update(raw).digest('hex').slice(0, 12);
    const { area, feed, publisher, feedDate, to } = head;
    const path = `${dir}/timetable.json?v=${mark}`;
    out.set(r.id, { path, mark, bytes: raw.length, area, feed, publisher, feedDate, to });
  }
  return out;
}

/** Ticket rules per region and feed (packs/<id>/tickets/<feed>.yaml). */
export function loadTicketRules(
  regions: readonly Region[],
  packsDir: string,
): Map<string, TicketRules[]> {
  const out = new Map<string, TicketRules[]>();
  for (const r of regions) {
    const dir = join(/* turbopackIgnore: true */ packsDir, r.area, 'tickets');
    if (!existsSync(/* turbopackIgnore: true */ dir)) continue;
    out.set(
      r.id,
      readdirSync(/* turbopackIgnore: true */ dir)
        .filter((f) => f.endsWith('.yaml'))
        .map((f) => {
          const rules = readYaml(join(/* turbopackIgnore: true */ dir, f), TicketRulesSchema);
          if (`${rules.feed}.yaml` !== f) throw new Error(`${f}: feed must match the file name`);
          return rules;
        }),
    );
  }
  return out;
}
