import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { findRepoRoot, readYaml } from './load.js';
import type { Region } from './regions.js';

const Bilingual = z.strictObject({ en: z.string().min(1), hi: z.string().min(1) });
const Kind = z.enum(['weather', 'waterlogging', 'event', 'closure', 'strike', 'crowd', 'service']);
const Severity = z.enum(['info', 'warn', 'severe']);
const Minutes = {
  from: z.number().int().min(0),
  until: z.number().int().positive().optional(),
};
const Line = z.string().min(1).max(8);

/** Scripts for the replay engine (config/scenarios.yaml). */
export const ScenariosSchema = z.strictObject({
  scenarios: z.array(
    z.strictObject({
      id: z.string().regex(/^[a-z-]+$/),
      title: Bilingual,
      about: Bilingual,
      startAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      events: z
        .array(
          z.discriminatedUnion('type', [
            z.strictObject({
              type: z.literal('delay'),
              line: Line,
              minutes: z.number().int().positive().max(120),
              ...Minutes,
            }),
            z.strictObject({ type: z.literal('cancel'), line: Line, ...Minutes }),
            z.strictObject({
              type: z.literal('crowd'),
              line: Line,
              level: z.enum(['low', 'medium', 'high']),
              ...Minutes,
            }),
            z.strictObject({
              type: z.literal('alert'),
              id: z.string(),
              kind: Kind,
              severity: Severity,
              title: Bilingual,
              text: Bilingual,
              lines: z.array(Line).optional(),
              place: z
                .strictObject({ along: z.number().min(0).max(1), radiusM: z.number().positive() })
                .optional(),
              avoid: z.boolean().optional(),
              ...Minutes,
            }),
          ]),
        )
        .min(1),
    }),
  ),
});
export type ScenarioConfig = z.infer<typeof ScenariosSchema>['scenarios'][number];

/** Official notices entered by a moderator (config/notices.yaml). */
export const NoticesSchema = z.strictObject({
  notices: z.array(
    z
      .strictObject({
        id: z.string().min(1),
        regions: z.array(z.string()).min(1),
        kind: Kind,
        severity: Severity,
        title: Bilingual,
        text: Bilingual,
        from: z.iso.datetime({ offset: true }),
        until: z.iso.datetime({ offset: true }),
        near: z
          .strictObject({
            at: z.tuple([z.number(), z.number()]),
            radiusM: z.number().positive().max(20_000),
          })
          .optional(),
        lines: z.array(z.string()).min(1).optional(),
        avoid: z.literal(true).optional(),
        source: z.strictObject({ name: z.string().min(1), url: z.url() }),
      })
      .refine((n) => n.until > n.from, 'until must be after from'),
  ),
});
export type Notice = z.infer<typeof NoticesSchema>['notices'][number];

export const SafetySchema = z.strictObject({
  numbers: z
    .array(
      z.strictObject({
        number: z.string().regex(/^\d{3,11}$/),
        name: Bilingual,
        main: z.literal(true).optional(),
        source: z.strictObject({ title: z.string().min(1), url: z.url() }),
        checkedOn: z.iso.date(),
      }),
    )
    .refine((n) => n.filter((x) => x.main).length === 1, 'one main number'),
});
export type SafetyNumber = z.infer<typeof SafetySchema>['numbers'][number];

const file = (name: string, root: string) => join(/* turbopackIgnore: true */ root, 'config', name);

export const loadScenarios = (root = findRepoRoot()): ScenarioConfig[] =>
  readYaml(file('scenarios.yaml', root), ScenariosSchema).scenarios;

export const loadSafety = (root = findRepoRoot()): SafetyNumber[] =>
  readYaml(file('safety.yaml', root), SafetySchema).numbers;

export function loadNotices(regions: readonly Region[], root = findRepoRoot()): Notice[] {
  const path = file('notices.yaml', root);
  if (!existsSync(/* turbopackIgnore: true */ path)) return [];
  const { notices } = readYaml(path, NoticesSchema);
  for (const n of notices)
    for (const id of n.regions)
      if (!regions.some((r) => r.id === id))
        throw new Error(`config/notices.yaml: unknown city "${id}"`);
  return notices;
}
