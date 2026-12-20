/** Files in docs/partners that the portal shows. */
export const PARTNER_GUIDES = [
  'transit-operators',
  'cab-networks',
  'rail-ticketing',
  'map-providers',
  'city-authorities',
  'api-reference',
] as const;

/** Mirrors packages/provider-contract. */
export const PARTNER_CLASSES = ['cab', 'ticketing', 'rail'] as const;
export interface ConformanceReport {
  class: string;
  name: string | null;
  at: string;
  passed: boolean;
  checks: { id: string; title: string; result: 'pass' | 'fail' | 'skipped'; detail: string }[];
}

/** Mirrors config/accuracy.yaml. */
export type AccuracyCheck =
  | {
      id: string;
      how: 'official' | 'computed' | 'simulated';
      result: string;
      mark: string;
      passed: boolean;
      on: string;
    }
  | { id: string; how: 'none' };
