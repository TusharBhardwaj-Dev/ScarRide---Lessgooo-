import type { PlanAgain } from '../saved/store';

/**
 * The scripted walkthroughs (brief §9.2). Each starts from the same place every time: a scenario
 * or none, and a filled-in form or a page. The texts are in messages `journeys.<id>`.
 */
export interface Journey {
  id: 'first-metro' | 'monsoon' | 'night' | 'pilgrimage' | 'campus';
  /** config/scenarios.yaml */
  scenario?: string;
  plan?: PlanAgain;
  /** Where it opens; the planner when left out. */
  href?: string;
  /** Texts step1 … stepN. */
  steps: number;
  /** More pages the steps mention. */
  links?: { href: string; key: 'tickets' | 'safety' | 'kits' | 'manage' }[];
}

const place = (id: string, name: string, location: [number, number]) => ({
  id: `demo-journey:${id}`,
  name,
  location,
  profile: 'O' as const,
});
const KAROL_BAGH = place('kb', 'Karol Bagh', [77.1905, 28.6514]);
const INDIA_GATE = place('ig', 'India Gate', [77.2295, 28.6129]);
const DELHI = 'in-dl-delhi';

export const JOURNEYS: Journey[] = [
  {
    id: 'first-metro',
    plan: { regionId: DELHI, from: KAROL_BAGH, to: INDIA_GATE },
    steps: 5,
    links: [{ href: '/tickets', key: 'tickets' }],
  },
  {
    id: 'monsoon',
    scenario: 'monsoon',
    plan: { regionId: DELHI, from: INDIA_GATE, to: KAROL_BAGH, mode: 'all' },
    steps: 4,
  },
  {
    id: 'night',
    scenario: 'match-day',
    plan: { regionId: DELHI, from: INDIA_GATE, to: KAROL_BAGH, mode: 'all' },
    steps: 4,
    links: [{ href: '/safety', key: 'safety' }],
  },
  {
    id: 'pilgrimage',
    href: '/trains',
    steps: 4,
    links: [{ href: '/kits#tirumala', key: 'kits' }],
  },
  {
    id: 'campus',
    href: '/commute?code=DEMOCAMPUS',
    steps: 4,
    links: [{ href: '/commute/manage', key: 'manage' }],
  },
];
