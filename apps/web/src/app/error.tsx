'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Logo } from '@/components/Logo';

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('error');
  const tc = useTranslations('common');
  useEffect(() => {
    window.dispatchEvent(new Event('sr-page-error'));
  }, []);
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-16 text-center">
      <Logo size={72} alt={tc('brandAlt')} />
      <h1 className="mt-4 text-2xl font-bold">{t('title')}</h1>
      <p className="mt-2 text-ink-muted">{t('body')}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex h-11 items-center rounded-md bg-primary px-5 font-semibold text-on-primary"
      >
        {t('retry')}
      </button>
    </div>
  );
}
