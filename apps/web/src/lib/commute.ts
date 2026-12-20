import type {
  LngLat,
  OrgReport,
  Organization,
  OrgShift,
  ShuttleRide,
  TransitItinerary,
} from '@scarride/geo-core';
import type { ChosenPlace } from '@/components/trip/PlaceInput';
import { TripApiError } from './trip/api';

/** Mirrors apps/api org.service.ts. */
export type OrgView = Omit<Organization, 'shifts' | 'demo'> & {
  shifts: Omit<OrgShift, 'people'>[];
  demo: boolean;
};
export interface CommuteOption {
  kind: 'shuttle' | 'transit' | 'transit-shuttle';
  leaveAt: string;
  arriveAt: string;
  shuttle?: ShuttleRide;
  walkMin?: number;
  itinerary?: TransitItinerary;
}
export interface CommuteResult {
  mode: 'live' | 'demo';
  options: CommuteOption[];
  transitKnown: boolean;
}
export interface Dashboard {
  org: Organization;
  report: OrgReport;
}
export interface ScheduleProblem {
  where: string;
  problem: 'times-count' | 'times-order' | 'last-stop' | 'same-id' | 'outside-city';
}
export class ScheduleError extends TripApiError {
  constructor(readonly problems: ScheduleProblem[]) {
    super('bad-schedule', 'bad-schedule', 422);
  }
}

async function ask<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch {
    throw new TripApiError('network', 'network', 0);
  }
  const data = (await res.json().catch(() => ({}))) as {
    code?: string;
    problems?: ScheduleProblem[];
  };
  if (data.problems) throw new ScheduleError(data.problems);
  if (!res.ok) throw new TripApiError(data.code ?? 'error', 'error', res.status);
  return data as T;
}
const org = (apiUrl: string, code: string) =>
  `${apiUrl}/v1/orgs/${encodeURIComponent(code.trim().toUpperCase())}`;

export const getOrg = (apiUrl: string, code: string) => ask<OrgView>(org(apiUrl, code));
export const planCommute = (
  apiUrl: string,
  code: string,
  b: {
    sessionId: string;
    home: LngLat;
    shiftId: string;
    direction: 'to' | 'from';
    date: string;
  },
) =>
  ask<CommuteResult>(`${org(apiUrl, code)}/commute`, { method: 'POST', body: JSON.stringify(b) });
export const getDashboard = (apiUrl: string, code: string, key: string) =>
  ask<Dashboard>(`${org(apiUrl, code)}/dashboard`, { headers: { 'X-Org-Key': key } });
export const publishSchedule = (
  apiUrl: string,
  code: string,
  key: string,
  s: Pick<Organization, 'gate' | 'shifts' | 'shuttles'>,
) =>
  ask<Dashboard>(`${org(apiUrl, code)}/schedule`, {
    method: 'POST',
    headers: { 'X-Org-Key': key },
    body: JSON.stringify(s),
  });

/** What a member's phone remembers. It never goes to the organization. */
export const ORG_KEY = 'sr-org';
export interface Membership {
  code: string;
  shiftId?: string;
  home?: ChosenPlace;
}
export function readMembership(): Membership | null {
  try {
    const m = JSON.parse(localStorage.getItem(ORG_KEY) ?? 'null') as Membership | null;
    return m && typeof m.code === 'string' ? m : null;
  } catch {
    return null;
  }
}
export function saveMembership(m: Membership | null) {
  try {
    if (m) localStorage.setItem(ORG_KEY, JSON.stringify(m));
    else localStorage.removeItem(ORG_KEY);
  } catch {
    // Storage is switched off: it works for this visit only.
  }
}
