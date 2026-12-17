/**
 * Where a displayed value came from. See docs/adr/ADR-004-demo-mode.md.
 *
 * - live:        real-time value from a provider we are licensed to use
 * - official:    published by the operator (fare table, notified rate)
 * - scheduled:   from a published timetable, no live information
 * - estimated:   computed by a documented ScarRide model
 * - demo:        simulated; only ever produced when APP_MODE=demo
 * - unavailable: we have nothing honest to show
 */
export const PROVENANCES = [
  'live',
  'official',
  'scheduled',
  'estimated',
  'demo',
  'unavailable',
] as const;
export type Provenance = (typeof PROVENANCES)[number];

export interface Sourced<T> {
  /** null only when provenance is 'unavailable'. */
  value: T | null;
  provenance: Provenance;
  /** Human-readable source, e.g. "DMRC fare table". */
  source: string;
  /** ISO 8601 time the value was produced or last confirmed. */
  asOf: string;
  /** Link or id of the Trust center entry explaining the method (estimates and demo). */
  method?: string;
}

/** Lower rank = stronger claim. Combining values keeps the weakest (highest rank). */
const RANK: Record<Provenance, number> = {
  live: 0,
  official: 1,
  scheduled: 2,
  estimated: 3,
  demo: 4,
  unavailable: 5,
};

export function weakestProvenance(items: readonly Provenance[]): Provenance {
  if (items.length === 0) return 'unavailable';
  return items.reduce((weakest, p) => (RANK[p] > RANK[weakest] ? p : weakest));
}

export function unavailable<T>(source: string, asOf: string): Sourced<T> {
  return { value: null, provenance: 'unavailable', source, asOf };
}

/**
 * Combine several sourced values into one (e.g. a route total from its legs).
 * The result carries the weakest provenance and the oldest timestamp, and is
 * unavailable if any part is unavailable.
 */
export function combineSourced<T, R>(
  parts: readonly Sourced<T>[],
  combine: (values: T[]) => R,
): Sourced<R> {
  const provenance = weakestProvenance(parts.map((p) => p.provenance));
  const asOf = parts.map((p) => p.asOf).sort()[0] ?? new Date(0).toISOString();
  const source = [...new Set(parts.map((p) => p.source))].join(' + ');
  if (provenance === 'unavailable') return { value: null, provenance, source, asOf };
  return { value: combine(parts.map((p) => p.value as T)), provenance, source, asOf };
}

/**
 * Colour family for a chip. The legend shows Live / Estimated / Demo (brief §5);
 * Official and Scheduled use the Live colour but keep their own word on the chip,
 * so "Scheduled" is never read as "Live".
 */
export type ChipTone = 'live' | 'estimated' | 'demo' | 'unavailable';

export function chipTone(p: Provenance): ChipTone {
  switch (p) {
    case 'live':
    case 'official':
    case 'scheduled':
      return 'live';
    case 'estimated':
      return 'estimated';
    case 'demo':
      return 'demo';
    case 'unavailable':
      return 'unavailable';
  }
}
