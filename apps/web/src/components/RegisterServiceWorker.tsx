'use client';

import { useLocale } from 'next-intl';
import { useEffect } from 'react';
import { PAGES_LANG, savePages } from '@/lib/saved/pages';

export function RegisterServiceWorker() {
  const locale = useLocale();
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The site works without it; offline support is a bonus, not a requirement.
    });
  }, []);
  // Pages kept for use without a connection follow the language choice.
  useEffect(() => {
    const kept = localStorage.getItem(PAGES_LANG);
    if (kept && kept !== locale && navigator.onLine) void savePages(locale);
  }, [locale]);
  return null;
}
