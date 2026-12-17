import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import { ContactSchema, LimitsContentSchema, type Contact, type LimitsContent } from './schemas.js';
import { FlagsSchema, type Flags } from './flags.js';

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

function readYaml<S extends z.ZodType>(file: string, schema: S): z.infer<S> {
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
