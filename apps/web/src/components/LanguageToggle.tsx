'use client';

import { Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { setLocale } from '@/lib/actions';
import { LOCALES } from '@/i18n/locales';

export function LanguageToggle() {
  const t = useTranslations('language');
  const router = useRouter();
  const [pending, start] = useTransition();
  const next = t('switchToLang');
  return (
    <button
      type="button"
      lang={next}
      aria-label={t('switchAria')}
      disabled={pending}
      data-testid="language-toggle"
      onClick={() =>
        start(async () => {
          await setLocale(next);
          router.refresh();
        })
      }
      className="inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-60"
    >
      <Languages aria-hidden size={18} />
      {t('switchTo')}
    </button>
  );
}

export function LanguageSettings() {
  const t = useTranslations('language');
  const current = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <fieldset disabled={pending}>
      <legend className="mb-2 font-medium">{t('label')}</legend>
      <div className="inline-flex flex-wrap gap-2" role="radiogroup" aria-label={t('label')}>
        {LOCALES.map((l) => (
          <label
            key={l}
            lang={l}
            className="inline-flex cursor-pointer items-center rounded-md border border-line px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-surface-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name="language"
              value={l}
              checked={current === l}
              onChange={() =>
                start(async () => {
                  await setLocale(l);
                  router.refresh();
                })
              }
              className="sr-only"
            />
            {t(l)}
          </label>
        ))}
      </div>
      {current === 'hi' && <p className="mt-2 text-sm text-ink-muted">{t('needsReview')}</p>}
    </fieldset>
  );
}
