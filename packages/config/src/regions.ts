import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const LngLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const BBox = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(([w, s, e, n]) => w < e && s < n, 'bbox must be [west, south, east, north]');

export const RegionSchema = z.object({
  id: z.string().regex(/^in-[a-z]{2}-[a-z0-9-]+$/),
  name: z.object({ en: z.string(), hi: z.string() }),
  /** State or union territory; the city list is grouped by it. */
  state: z.object({ en: z.string().min(1), hi: z.string().min(1) }),
  /** Folder of the map and timetable files (packs/<area>). Neighbouring cities share one. */
  area: z.string(),
  /** Where the city's stops are counted, for an area with several cities. */
  within: z
    .union([
      /** OpenStreetMap boundaries as "admin level:name". */
      z.strictObject({ admin: z.array(z.string()).min(1), except: z.array(z.string()).optional() }),
      /** Distance from the centre, where the map has no boundary. */
      z.strictObject({ km: z.number().positive() }),
    ])
    .optional(),
  center: LngLat,
  zoom: z.number().min(0).max(22),
  /** Keeps the open map inside the pack so it never shows areas or borders the pack does not cover. */
  minZoom: z.number().min(0).max(22),
  bbox: BBox,
  maps: z.object({
    order: z.array(z.enum(['G', 'O', 'I'])).min(1),
  }),
  pack: z.object({ version: z.string(), basemap: z.string() }),
});
export type Region = z.infer<typeof RegionSchema>;

/** Files shared by neighbouring cities, so that trips can cross from one to the next. */
export const AreaSchema = RegionSchema.pick({ bbox: true, minZoom: true, pack: true }).extend({
  id: z.string(),
});
const LimitPolygon = z.array(z.array(LngLat).min(4)).min(1);
/** Simplified city boundaries (infra/transit/build-city-limits.mjs), in the order to try them. */
export const CityLimitsSchema = z.strictObject({
  source: z.string().min(1),
  cities: z.array(
    z.union([
      z.strictObject({
        id: z.string(),
        inside: z.array(LimitPolygon).min(1),
        outside: z.array(LimitPolygon),
      }),
      z.strictObject({ id: z.string(), center: LngLat, km: z.number().positive() }),
    ]),
  ),
});
export type CityLimits = z.infer<typeof CityLimitsSchema>['cities'];

const Bilingual = z.strictObject({ en: z.string().min(1), hi: z.string().min(1) });

/** Railway stations and station car parks from OpenStreetMap (infra/osm/build-places.mjs). */
export const OsmPlacesSchema = z.strictObject({
  source: z.string().min(1),
  extractedOn: z.iso.date(),
  railStations: z.array(
    z.strictObject({
      id: z.string(),
      name: z.strictObject({ en: z.string().min(1), hi: z.string().optional() }),
      code: z.string().optional(),
      at: LngLat,
      halt: z.literal(true).optional(),
    }),
  ),
  parking: z.array(
    z.strictObject({
      id: z.string(),
      at: LngLat,
      station: z.string().min(1),
      stationM: z.number().int(),
      name: z.string().optional(),
      forStation: z.boolean(),
      fee: z.enum(['free', 'charged', 'unknown']),
      capacity: z.number().int().positive().optional(),
    }),
  ),
});
export type OsmPlaces = z.infer<typeof OsmPlacesSchema>;

const PassSource = z.strictObject({
  title: z.string().min(1),
  url: z.url(),
  /** The operator's own page, not a news report. */
  official: z.boolean(),
  checkedOn: z.iso.date(),
});
/** Passes for the pass calculator (config/passes.yaml). */
export const PassesSchema = z.strictObject({
  passes: z.array(
    z.strictObject({
      id: z.string(),
      regions: z.array(z.string()).min(1),
      name: Bilingual,
      covers: z.array(z.enum(['metro', 'bus', 'rail'])).min(1),
      price: z.number().positive(),
      days: z.number().int().positive(),
      source: PassSource,
    }),
  ),
  others: z.array(
    z.strictObject({ regions: z.array(z.string()).min(1), text: Bilingual, source: PassSource }),
  ),
});
export type Passes = z.infer<typeof PassesSchema>;

/** A city file names its area, or has its own bbox and pack. */
export const CityFileSchema = z.union([
  RegionSchema.omit({ bbox: true, minZoom: true, pack: true }).strict(),
  RegionSchema.omit({ area: true }).strict(),
]);

export const RegionIndexSchema = z.object({ default: z.string() });

export const BudgetsSchema = z.object({
  thresholds: z.array(z.number().int().min(1).max(100)).default([50, 80, 100]),
  caps: z.record(z.string(), z.record(z.string(), z.number().int().min(0))),
  rateLimits: z.object({
    mapSessionsPerMinutePerIp: z.number().int().min(1),
    /** Browser map-health reports; extra reports are dropped, never counted. */
    mapHealthReportsPerMinutePerIp: z.number().int().min(1).default(20),
    /** Place search is called while typing (debounced), so this is higher. */
    placeSearchesPerMinutePerIp: z.number().int().min(1).default(120),
    routesPerMinutePerIp: z.number().int().min(1).default(30),
    /** All requests that aren't plain reads, together: a net under the limits above. */
    writesPerMinutePerIp: z.number().int().min(1).default(240),
  }),
});
export type Budgets = z.infer<typeof BudgetsSchema>;

/** Official toll fees, entered by hand from a cited source (brief §2: "official NHAI/state tables"). */
const FeeSchema = z.number().min(0).nullable();
export const TollPlazaSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.object({ en: z.string().min(1), hi: z.string().optional() }),
  /** [lng, lat] of the plaza on the carriageway. */
  location: z.tuple([z.number(), z.number()]),
  operator: z.string().min(1),
  /** Rupees for one single journey; null = we have no official figure; 0 = exempt (still cited). */
  fees: z.object({ car: FeeSchema, twoWheeler: FeeSchema }),
  /** Fee year the figures apply to, e.g. "2026-27" or a date range. */
  validity: z.string().min(1),
  source: z.object({
    title: z.string().min(1),
    url: z.url(),
    checkedOn: z.iso.date(),
    note: z.string().optional(),
  }),
});
export type TollPlaza = z.infer<typeof TollPlazaSchema>;
export const TollTableSchema = z.object({
  region: z.string(),
  plazas: z.array(TollPlazaSchema),
});
export type TollTable = z.infer<typeof TollTableSchema>;

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** Fares a transport authority has notified, typed in from a cited page (ADR-010). */
export const FareCardSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  regions: z.array(z.string()).min(1),
  vehicle: z.enum(['auto', 'taxi', 'cab']),
  minimum: z.strictObject({ fare: z.number().positive(), km: z.number().positive() }),
  perKm: z.number().positive(),
  /** Dearer rate for air-conditioned taxis, where the notice has one. */
  perKmAc: z.number().positive().optional(),
  waitingPerMin: z.number().positive().optional(),
  night: z.strictObject({ from: Clock, to: Clock, times: z.number().min(1).max(2) }).optional(),
  taxPct: z.number().min(0).max(28).optional(),
  /** The order does not allow dearer fares at busy times. */
  noSurge: z.literal(true).optional(),
  effective: z.iso.date(),
  authority: z.string().min(1),
  source: z.strictObject({
    title: z.string().min(1),
    url: z.url(),
    checkedOn: z.iso.date(),
    note: z.string().optional(),
  }),
});
export const FareCardsSchema = z.object({ cards: z.array(FareCardSchema) });
export type FareCard = z.infer<typeof FareCardSchema>;

export function listRegionFiles(root: string): string[] {
  const dir = join(/* turbopackIgnore: true */ root, 'config', 'regions');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.yaml') && !f.startsWith('_'));
}

/** Timetable part of a region pack, written by infra/transit/build-transit.mjs (ADR-007). */
export const TransitFeedSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  mode: z.enum(['metro', 'bus', 'rail']),
  publisher: z.string().min(1),
  url: z.url(),
  licence: z.string().min(1),
  licenceCheckedOn: z.union([
    z.iso.date(),
    z.date().transform((d) => d.toISOString().slice(0, 10)),
  ]),
  attribution: z.string().min(1),
  file: z.string(),
  fetchedOn: z.union([z.iso.date(), z.date().transform((d) => d.toISOString().slice(0, 10))]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
  agencies: z.array(z.string()),
  routes: z.number().int().min(0),
  stops: z.number().int().min(0),
  serviceFrom: z.string().nullable(),
  serviceTo: z.string().nullable(),
  feedDate: z.string().nullable(),
  /** 'out of date': the file has fares, but they disagree with the operator's own figures. */
  /** 'operator table': typed in from the operator's published fares (fares.yaml in the pack). */
  fares: z.enum(['in feed', 'not in feed', 'out of date', 'operator table']),
  validator: z.object({
    errors: z.number().int().min(0),
    warnings: z.number().int().min(0),
    codes: z.array(z.string()),
  }),
  quality: z.enum(['good', 'fair', 'poor']),
  /** 'expired': the feed's own service dates have ended, so it is listed but not used. */
  status: z.enum(['in use', 'expired']).default('in use'),
  /** What ScarRide changed in the feed (licence integrity clause), shown on /coverage. */
  changes: z.array(z.string()).default([]),
  /** Stops with service per city, for an area with several cities. */
  cities: z.record(z.string(), z.number().int().min(0)).optional(),
  /** Known gaps in the operator's data, in plain words, shown on /coverage. */
  notes: z.array(z.string()).default([]),
});
export type TransitFeed = z.infer<typeof TransitFeedSchema>;
export const TransitManifestSchema = z.object({
  region: z.string(),
  version: z.string(),
  builtOn: z.union([z.iso.date(), z.date().transform((d) => d.toISOString().slice(0, 10))]),
  engine: z.string(),
  feeds: z.array(TransitFeedSchema),
});
export type TransitManifest = z.infer<typeof TransitManifestSchema>;

/** Station-to-station fares from an operator's published figures, built by infra/transit. */
export const FareTableSchema = z
  .object({
    feed: z.string(),
    source: z.string().min(1),
    url: z.url(),
    effectiveFrom: z.iso.date().nullable(),
    checkedOn: z.iso.date(),
    /** Station pairs joined by a walkway, where one ticket covers the change. */
    interchanges: z.array(z.tuple([z.string(), z.string()])),
    stations: z.array(z.string()).min(2),
    /** rows[i][j] is the fare in rupees from station i to station i + 1 + j; null when unknown. */
    rows: z.array(z.array(z.number().positive().nullable())),
  })
  .refine(
    (t) =>
      t.rows.length === t.stations.length &&
      t.rows.every((r, i) => r.length === t.stations.length - 1 - i),
    'rows must have one fare for every later station',
  );
export type FareTable = z.infer<typeof FareTableSchema>;
export const PackFaresSchema = z.object({
  region: z.string(),
  version: z.string(),
  tables: z.array(FareTableSchema),
});

/** Station guides built from the operator's own file by infra/transit/stations.mjs (Phase 5). */
export const StationGuideSchema = z.object({
  /** The operator's station code, e.g. "AME". */
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().min(1),
  location: LngLat,
  lines: z
    .array(
      z.object({
        name: z.string().min(1),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        textColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        directions: z.array(
          z.object({
            towards: z.string().min(1),
            /** More than one when trains leave from either, so the platform depends on the train. */
            platforms: z.array(z.string().min(1)).min(1),
          }),
        ),
      }),
    )
    .min(1),
  /** Platform number per stop id in the timetable. */
  platforms: z.record(z.string(), z.string()),
  entrances: z
    .array(
      z.object({
        id: z.string(),
        /** The operator's name for one leg of the station, "A" to "F". */
        arm: z.string().min(1),
        kinds: z.array(z.enum(['stairs', 'escalator', 'lift'])).min(1),
        location: LngLat,
        /** Why the position needs a check on the spot; absent when nothing looks wrong. */
        doubt: z.enum(['shared position', 'far from station']).optional(),
      }),
    )
    .min(1),
});
export type StationGuide = z.infer<typeof StationGuideSchema>;
export const PackStationsSchema = z.object({
  region: z.string(),
  version: z.string(),
  feed: z.string(),
  source: z.string().min(1),
  attribution: z.string().min(1),
  feedDate: z.iso.date(),
  /** Station ids of every line in order, so the app knows the stop after yours. */
  lines: z.array(z.object({ name: z.string().min(1), stations: z.array(z.string()).min(2) })),
  stations: z.array(StationGuideSchema).min(1),
});
export type PackStations = z.infer<typeof PackStationsSchema>;

/** Ticket and station rules typed in from an operator's page (packs/<region>/tickets/<feed>.yaml). */
export const TicketRulesSchema = z.strictObject({
  feed: z.string(),
  publisher: z.string().min(1),
  url: z.url(),
  checkedOn: z.iso.date(),
  buy: z.array(z.enum(['paper-qr', 'token', 'smart-card', 'phone'])).min(1),
  pay: z.array(z.enum(['cash', 'card', 'upi'])).min(1),
  sameDayOnly: z.boolean(),
  exitWithinMin: z.number().int().positive(),
  sameStationExitWithinMin: z.number().int().positive(),
  overtravelPaysDifference: z.boolean(),
  lostTicketExtra: z.number().positive(),
  photography: z.boolean(),
  /** The operator's own statement. We have not checked it. */
  liftsToAllLevels: z.boolean(),
});
export type TicketRules = z.infer<typeof TicketRulesSchema>;
