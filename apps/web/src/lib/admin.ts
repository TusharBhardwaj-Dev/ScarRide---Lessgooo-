'use server';

import { revalidatePath } from 'next/cache';
import { adminFetch, isAdmin } from './server';

/** What a form on the admin console shows after it was sent. */
export interface Outcome {
  ok: boolean;
  code?: string;
  /** Shown once: an organization's new code and key. */
  made?: { code: string; key: string };
}

async function send(path: string, body: unknown): Promise<Outcome> {
  if (!(await isAdmin())) return { ok: false, code: 'sign-in' };
  const res = await adminFetch(path, { method: 'POST', body: JSON.stringify(body) }).catch(
    () => null,
  );
  if (!res) return { ok: false, code: 'api-down' };
  const data = (await res.json().catch(() => ({}))) as { code?: string; key?: string };
  if (!res.ok)
    return { ok: false, code: data.code ?? (res.status === 400 ? 'bad-request' : 'error') };
  revalidatePath('/admin', 'layout');
  return data.key && data.code
    ? { ok: true, made: { code: data.code, key: data.key } }
    : { ok: true };
}
const text = (f: FormData, name: string) => {
  const v = f.get(name);
  return typeof v === 'string' ? v.trim() : '';
};

export const setFlag = async (_: Outcome | null, f: FormData) =>
  send('/v1/admin/flags', {
    capability: text(f, 'capability'),
    region: text(f, 'region') || null,
    mode: text(f, 'mode') || null,
    reason: text(f, 'reason'),
  });

export const setDemoOpen = async (_: Outcome | null, f: FormData) =>
  send('/v1/admin/demo', { open: text(f, 'open') === 'true', reason: text(f, 'reason') });

export const decideHazard = async (_: Outcome | null, f: FormData) =>
  send(`/v1/admin/hazards/${encodeURIComponent(text(f, 'id'))}`, {
    show: text(f, 'show') === 'true',
  });

export const createOrg = async (_: Outcome | null, f: FormData) => {
  const [lat, lng] = text(f, 'at').split(',').map(Number);
  return send('/v1/admin/orgs', {
    name: text(f, 'name'),
    region: text(f, 'region'),
    gate: { name: text(f, 'gate'), at: [lng, lat] },
  });
};
export const removeOrg = async (_: Outcome | null, f: FormData) =>
  send(`/v1/admin/orgs/${encodeURIComponent(text(f, 'code'))}/remove`, {});
