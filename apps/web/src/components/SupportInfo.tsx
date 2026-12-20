'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/** What helps us to find a fault. Shown in full first, so a visitor sees what they would send. */
export function SupportInfo({ mode, version }: { mode: string; version: string }) {
  const t = useTranslations('help');
  const locale = useLocale();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const kept = navigator.serviceWorker?.controller ? 'yes' : 'no';
    const installed = window.matchMedia('(display-mode: standalone)').matches ? 'yes' : 'no';
    setText(
      [
        `ScarRide ${version}, ${mode}`,
        `Language ${locale}, installed ${installed}, offline copy ${kept}, online ${navigator.onLine ? 'yes' : 'no'}`,
        `Screen ${window.innerWidth} × ${window.innerHeight}`,
        navigator.userAgent,
      ].join('\n'),
    );
  }, [locale, mode, version]);

  return (
    <div data-testid="support-info">
      <p>{t('supportAbout')}</p>
      <pre className="my-2 overflow-x-auto rounded-md border border-line bg-surface p-3 text-sm whitespace-pre-wrap">
        {text}
      </pre>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
        className="h-11 rounded-md border border-line-strong px-4 font-semibold"
      >
        {t('supportCopy')}
      </button>
      <span role="status" className="ml-3 text-sm">
        {copied && t('supportCopied')}
      </span>
    </div>
  );
}
