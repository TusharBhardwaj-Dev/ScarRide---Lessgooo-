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

export const RegionIndexSchema = z.object({ default: z.string() });

export const BudgetsSchema = z.object({
  thresholds: z.array(z.number().int().min(1).max(100)).default([50, 80, 100]),
  caps: z.record(z.string(), z.record(z.string(), z.number().int().min(0))),
  rateLimits: z.object({
    mapSessionsPerMinutePerIp: z.number().int().min(1),
    /** Browser map-health reports; extra reports are dropped, never counted. */
    mapHealthReportsPerMinutePerIp: z.number().int().min(1).default(20),
  }),
});
export type Budgets = z.infer<typeof BudgetsSchema>;

export function listRegionFiles(root: string): string[] {
  const dir = join(/* turbopackIgnore: true */ root, 'config', 'regions');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.yaml') && !f.startsWith('_'));
}
