'use client';

import { useEffect } from 'react';
import { reportError } from '@/lib/report-error';

/** Counts faults in our own scripts, so we hear of them without asking visitors. */
export function ErrorWatch({ apiUrl }: { apiUrl: string }) {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Browser extensions also end up here; only our own files count.
      if (e.filename.startsWith(location.origin)) reportError(apiUrl, 'script');
    };
    const onPage = () => {
      reportError(apiUrl, 'page');
    };
    window.addEventListener('error', onError);
    window.addEventListener('sr-page-error', onPage);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('sr-page-error', onPage);
    };
  }, [apiUrl]);
  return null;
}
