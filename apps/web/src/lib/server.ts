import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import {
  loadContact,
  loadLimits,
  loadRegions,
  resolveRuntime,
  type ContentLang,
} from '@scarride/config';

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
    regions: regions.map(({ id, name, center, bbox }) => ({
      id,
      name,
      center,
      bbox: [bbox[0], bbox[1], bbox[2], bbox[3]] as [number, number, number, number],
    })),
  };
});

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
