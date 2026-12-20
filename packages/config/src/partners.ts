import { join } from 'node:path';
import { z } from 'zod';
import { CAPABILITIES, type Capability } from './flags.js';
import { findRepoRoot, readYaml } from './load.js';
import type { Region } from './regions.js';

const Bilingual = z.strictObject({ en: z.string().min(1), hi: z.string().min(1) });

/** The data agreements tracker (brief §9.3, config/agreements.yaml). */
export const AgreementsSchema = z.strictObject({
  agreements: z.array(
    z.strictObject({
      id: z.string().regex(/^[a-z0-9-]+$/),
      provider: z.string().min(1),
      use: z.string().min(1),
      status: z.enum(['open-licence', 'signed', 'needed', 'ended']),
      terms: z.string().min(1),
      url: z.url().optional(),
      checkedOn: z.iso.date().optional(),
      capabilities: z.array(z.enum(CAPABILITIES)).min(1),
      /** Cities it covers; all when left out. */
      regions: z.array(z.string()).min(1).optional(),
      expires: z.iso.date().optional(),
      quotas: z.string().optional(),
      owner: z.string().min(1),
    }),
  ),
});
export type Agreement = z.infer<typeof AgreementsSchema>['agreements'][number];

export const PartnersSchema = z.strictObject({
  partners: z.array(
    z.strictObject({
      id: z.string().regex(/^[a-z0-9-]+$/),
      class: z.literal('cab'),
      regions: z.array(z.string()).min(1),
      urlEnv: z.string().regex(/^[A-Z0-9_]+$/),
      keyEnv: z.string().regex(/^[A-Z0-9_]+$/),
      agreement: z.string().min(1),
    }),
  ),
});
export type PartnerEntry = z.infer<typeof PartnersSchema>['partners'][number];

/** What only a company or an authority can give us. It never goes live without an agreement. */
export const PARTNER_CAPABILITIES: readonly Capability[] = [
  'traffic',
  'cabQuotes',
  'cabAvailability',
  'ticketing',
  'trains',
  'liveDelays',
  'crowding',
];

/** The agreement that allows a capability today, if there is one. */
export function agreementFor(
  agreements: readonly Agreement[],
  capability: Capability,
  region: string | undefined,
  today: string,
): Agreement | undefined {
  return agreements.find(
    (a) =>
      (a.status === 'signed' || a.status === 'open-licence') &&
      a.capabilities.includes(capability) &&
      (!a.expires || a.expires >= today) &&
      (!a.regions || (region !== undefined && a.regions.includes(region))),
  );
}

const Line = z.strictObject({ en: z.string().min(1), hi: z.string().min(1) });
const Point = z.tuple([z.number().min(60).max(100), z.number().min(5).max(38)]);
const Place = z.strictObject({ name: z.string().min(1), at: Point });

/** Trip kits (R16, config/kits.yaml). */
export const KitsSchema = z.strictObject({
  kits: z.array(
    z.strictObject({
      id: z.string().regex(/^[a-z-]+$/),
      kind: z.enum(['pilgrimage', 'tourism', 'intercity']),
      title: Bilingual,
      from: z.string(),
      plan: z.strictObject({ from: Place, to: Place }).optional(),
      steps: z.array(Line.extend({ mode: z.enum(['rail', 'metro', 'bus', 'cab', 'walk']) })).min(1),
      tickets: z.array(Line.extend({ url: z.url().optional() })).min(1),
      timing: z.array(Line).min(1),
      pack: z.array(Line).min(1),
      unknown: z.array(Line),
      sources: z.array(z.strictObject({ title: z.string(), url: z.url() })).min(1),
      checkedOn: z.iso.date(),
    }),
  ),
});
export type Kit = z.infer<typeof KitsSchema>['kits'][number];

/** What we measured about our own answers (config/accuracy.yaml). */
export const AccuracySchema = z.strictObject({
  checks: z.array(
    z.discriminatedUnion('how', [
      z.strictObject({
        id: z.string().min(1),
        how: z.enum(['official', 'computed', 'simulated']),
        result: z.string().min(1),
        mark: z.string().min(1),
        passed: z.boolean(),
        on: z.iso.date(),
        report: z.string().min(1),
      }),
      z.strictObject({ id: z.string().min(1), how: z.literal('none') }),
    ]),
  ),
});
export type AccuracyCheck = z.infer<typeof AccuracySchema>['checks'][number];

const PopularSchema = z.object({
  routes: z.array(z.object({ region: z.string(), from: z.string(), to: z.string() })),
});
/** A trip with a page of its own, named by its stations. */
export type PopularRoute = z.infer<typeof PopularSchema>['routes'][number] & { id: string };

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const file = (name: string, root: string) => join(/* turbopackIgnore: true */ root, 'config', name);
const known = (ids: readonly string[] | undefined, regions: readonly Region[], where: string) => {
  for (const id of ids ?? [])
    if (!regions.some((r) => r.id === id)) throw new Error(`${where}: unknown city "${id}"`);
};

export function loadAgreements(regions: readonly Region[], root = findRepoRoot()): Agreement[] {
  const { agreements } = readYaml(file('agreements.yaml', root), AgreementsSchema);
  for (const a of agreements) known(a.regions, regions, `config/agreements.yaml ${a.id}`);
  return agreements;
}
export function loadPartners(
  regions: readonly Region[],
  agreements: readonly Agreement[],
  root = findRepoRoot(),
): PartnerEntry[] {
  const { partners } = readYaml(file('partners.yaml', root), PartnersSchema);
  for (const p of partners) {
    known(p.regions, regions, `config/partners.yaml ${p.id}`);
    if (!agreements.some((a) => a.id === p.agreement && a.status === 'signed'))
      throw new Error(`config/partners.yaml ${p.id}: no signed agreement "${p.agreement}"`);
  }
  return partners;
}
export const loadAccuracy = (root = findRepoRoot()): AccuracyCheck[] =>
  readYaml(file('accuracy.yaml', root), AccuracySchema).checks;
export function loadPopularRoutes(
  regions: readonly Region[],
  root = findRepoRoot(),
): PopularRoute[] {
  const { routes } = readYaml(file('popular-routes.yaml', root), PopularSchema);
  for (const r of routes) known([r.region], regions, 'config/popular-routes.yaml');
  return routes.map((r) => ({ ...r, id: `${slug(r.from)}-to-${slug(r.to)}` }));
}
export function loadKits(regions: readonly Region[], root = findRepoRoot()): Kit[] {
  const { kits } = readYaml(file('kits.yaml', root), KitsSchema);
  for (const k of kits) known([k.from], regions, `config/kits.yaml ${k.id}`);
  return kits;
}
