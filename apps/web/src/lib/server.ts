import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { loadContact, loadLimits, resolveRuntime, type ContentLang } from '@scarride/config';

export const SESSION_COOKIE = 'sr_session';

/** Validated runtime (APP_MODE, DEPLOY_ENV). Throws if the combination is not allowed. */
export const getRuntime = cache(() => resolveRuntime());
export const getContact = cache(() => loadContact());
export const getLimits = cache((lang: ContentLang) => loadLimits(lang));

export interface Session {
  kind: 'dev-stub';
}

/** Phase 1 only has the dev sign-in stub; real OIDC arrives with trip planning. */
export async function getSession(): Promise<Session | null> {
  if (!getRuntime().devAuthStub) return null;
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return value === 'dev-stub' ? { kind: 'dev-stub' } : null;
}
