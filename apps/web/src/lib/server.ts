import 'server-only';
import { join } from 'node:path';
import { cache } from 'react';
import { cookies } from 'next/headers';
import {
  findRepoRoot,
  loadContact,
  loadFareCards,
  loadKits,
  loadLimits,
  loadPasses,
  loadRegions,
  loadSafety,
  loadTicketRules,
  resolveRuntime,
  type ContentLang,
} from '@scarride/config';
import type { TransitItinerary, TransitSource } from '@scarride/geo-core';
import type { GuideRegion } from './metro';
import type { AccuracyCheck } from './partners';

export const SESSION_COOKIE = 'sr_session';

/** Validated runtime (APP_MODE, DEPLOY_ENV). Throws if the combination is not allowed. */
export const getRuntime = cache(() => resolveRuntime());
export const getContact = cache(() => loadContact());
export const getLimits = cache((lang: ContentLang) => loadLimits(lang));
/** Cities the planner covers (config/regions). */
export const getRegions = cache(() => {
  const { regions, defaultId } = loadRegions();
  return {
    defaultId,
    regions: regions.map(({ id, name, state, center, bbox }) => ({
      id,
      name,
      state,
      center,
      bbox: [bbox[0], bbox[1], bbox[2], bbox[3]] as [number, number, number, number],
    })),
  };
});

/** Fares set by transport authorities, with their sources (config/cab-fares.yaml). */
export const getFareCards = cache(() => loadFareCards(loadRegions().regions));
/** Emergency numbers, each with its official source (config/safety.yaml). */
export const getSafety = cache(() => loadSafety());
/** Trip kits, each fact with its official page (config/kits.yaml). */
export const getKits = cache(() => loadKits(loadRegions().regions));
/** Travel passes on sale, for the pass calculator. */
export const getPasses = cache(() => loadPasses(loadRegions().regions));
/** The operators' ticket rules, by city. */
export const getTicketRules = cache(() =>
  loadTicketRules(
    loadRegions().regions,
    process.env.SCARRIDE_PACKS_DIR ?? join(/* turbopackIgnore: true */ findRepoRoot(), 'packs'),
  ),
);

/** Where browsers reach the API (maps, packs). */
export function publicApiUrl(): string {
  return (process.env.PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
}

export interface Session {
  kind: 'dev-stub';
}

/** Phase 1 only has the dev sign-in stub; real OIDC arrives with trip planning. */
export async function getSession(): Promise<Session | null> {
  if (!getRuntime().devAuthStub) return null;
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return value === 'dev-stub' ? { kind: 'dev-stub' } : null;
}

/** Admin tools need a signed-in user and an API admin token (test sign-in only, until roles arrive). */
export async function isAdmin(): Promise<boolean> {
  return !!(await getSession()) && !!process.env.ADMIN_TOKEN && !!process.env.ADMIN_API_URL;
}

export async function adminFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${process.env.ADMIN_API_URL}${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': process.env.ADMIN_TOKEN ?? '',
      ...init?.headers,
    },
  });
}

export interface CoverageFeed {
  id: string;
  mode: 'metro' | 'bus' | 'rail';
  publisher: string;
  url: string;
  licence: string;
  attribution: string;
  feedDate: string | null;
  fetchedOn: string;
  serviceTo: string | null;
  routes: number;
  stops: number;
  /** Stops in this city, when the timetable covers several. */
  stopsHere?: number;
  fares: 'in feed' | 'not in feed' | 'out of date' | 'operator table';
  quality: 'good' | 'fair' | 'poor';
  validator: { errors: number; warnings: number };
  status: 'in use' | 'expired';
  changes: string[];
  notes: string[];
}
export interface CoverageRegion {
  id: string;
  name: { en: string; hi: string };
  state: { en: string; hi: string };
  mode: 'live' | 'demo' | 'off';
  coverage: 'timetables' | 'no-timetables';
  feeds: CoverageFeed[];
}

async function apiGet<T>(path: string): Promise<T | null> {
  const base = process.env.ADMIN_API_URL ?? publicApiUrl();
  try {
    const res = await fetch(`${base}${path}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Public transport coverage per city, from the API (R19). Null when the API can't be reached. */
export async function getTransitCoverage(): Promise<CoverageRegion[] | null> {
  return (await apiGet<{ regions: CoverageRegion[] }>('/v1/transit/coverage'))?.regions ?? null;
}

/** Station guides for the cities that have them (Phase 5). Null when the API can't be reached. */
export async function getStationGuides(): Promise<GuideRegion[] | null> {
  return (await apiGet<{ regions: GuideRegion[] }>('/v1/transit/stations'))?.regions ?? null;
}

/** What was measured about our answers. Null when the API can't be reached. */
export async function getAccuracy(): Promise<AccuracyCheck[] | null> {
  return (await apiGet<{ checks: AccuracyCheck[] }>('/v1/partners/accuracy'))?.checks ?? null;
}

export interface PopularRoute {
  id: string;
  region: string;
  from: string;
  to: string;
}
export interface PopularPlan {
  at: string;
  mode: 'live' | 'demo' | 'off';
  trip: PopularRoute & Record<'start' | 'end', { name: string; at: [number, number] }>;
  itineraries: TransitItinerary[];
  sources: TransitSource[];
  timetableDate?: string;
}

/** Trips with a page of their own. Empty when the API can't be reached. */
export async function getPopularRoutes(): Promise<PopularRoute[]> {
  return (await apiGet<{ routes: PopularRoute[] }>('/v1/popular-routes'))?.routes ?? [];
}
export const getPopularPlan = cache((region: string, id: string) =>
  apiGet<PopularPlan>(`/v1/popular-routes/${region}/${encodeURIComponent(id)}`),
);

/** Only the public Live site may be found by search engines: never Demo or a test server. */
export function isIndexed(): boolean {
  const { appMode, deployEnv } = getRuntime();
  return appMode === 'live' && deployEnv === 'production';
}
export const siteUrl = () => (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** False while an admin has closed the demonstration. */
export const isDemoOpen = cache(
  async () => (await apiGet<{ open: boolean }>('/v1/meta'))?.open ?? true,
);
