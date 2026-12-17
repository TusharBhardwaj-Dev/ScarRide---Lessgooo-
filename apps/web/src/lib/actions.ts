'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { isLocale, LOCALE_COOKIE } from '@/i18n/locales';
import { revalidatePath } from 'next/cache';
import { adminFetch, getRuntime, isAdmin, SESSION_COOKIE } from './server';

const YEAR = 60 * 60 * 24 * 365;

export async function setLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: '/', maxAge: YEAR, sameSite: 'lax' });
}

export async function signInDevStub(): Promise<void> {
  if (!getRuntime().devAuthStub) redirect('/sign-in');
  (await cookies()).set(SESSION_COOKIE, 'dev-stub', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.DEPLOY_ENV !== 'test',
  });
  redirect('/');
}

export async function logOut(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/');
}

export async function setMapProfile(formData: FormData): Promise<void> {
  if (!(await isAdmin())) return;
  const profile = String(formData.get('profile'));
  const enabled = formData.get('enabled') === 'true';
  if (!['G', 'O', 'I'].includes(profile)) return;
  await adminFetch(`/v1/admin/maps/profiles/${profile}`, {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
  revalidatePath('/admin/maps');
}

export async function resetMapPlatform(): Promise<void> {
  if (!(await isAdmin())) return;
  await adminFetch('/v1/admin/maps/reset', { method: 'POST' });
  revalidatePath('/admin/maps');
}
