'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { isLocale, LOCALE_COOKIE } from '@/i18n/locales';
import { getRuntime, SESSION_COOKIE } from './server';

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
