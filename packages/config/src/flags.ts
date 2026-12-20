import { z } from 'zod';
import type { AppMode } from './runtime.js';

export const CapabilityModeSchema = z.enum(['live', 'demo', 'off']);
export type CapabilityMode = z.infer<typeof CapabilityModeSchema>;

export const CAPABILITIES = [
  'maps',
  'geocoding',
  'roadRouting',
  'transitRouting',
  'traffic',
  'tolls',
  'cabQuotes',
  'cabAvailability',
  'ticketing',
  'trains',
  'liveDelays',
  'crowding',
  'alerts',
  'reliability',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const ModeMap = z.partialRecord(z.enum(CAPABILITIES), CapabilityModeSchema);

export const FlagsSchema = z.object({
  defaults: ModeMap,
  regions: z.record(z.string(), ModeMap).default({}),
  /** Kill switches per map profile. Admins can also switch a profile off at runtime. */
  mapProfiles: z
    .object({ G: z.boolean(), O: z.boolean(), I: z.boolean() })
    .default({ G: true, O: true, I: false }),
});
export type Flags = z.infer<typeof FlagsSchema>;

export interface ResolvedCapability {
  mode: CapabilityMode;
  /** Why the configured mode was changed, if it was. */
  downgradedFrom?: CapabilityMode;
}

/**
 * Resolve the effective mode of a capability for a region.
 * A capability configured as "demo" can never run in Live mode: it becomes "off",
 * which the UI shows as "Not available" (ADR-004 §2).
 */
export function resolveCapability(
  flags: Flags,
  capability: Capability,
  appMode: AppMode,
  region?: string,
): ResolvedCapability {
  const configured =
    (region ? flags.regions[region]?.[capability] : undefined) ??
    flags.defaults[capability] ??
    'off';
  if (configured === 'demo' && appMode === 'live') return { mode: 'off', downgradedFrom: 'demo' };
  return { mode: configured };
}
