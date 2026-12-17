'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useMounted } from './useMounted';

const OPTIONS = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
] as const;

export function ThemeSettings() {
  const t = useTranslations('theme');
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const current = mounted ? (theme ?? 'light') : 'light';
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{t('label')}</legend>
      <div className="inline-flex flex-wrap gap-2" role="radiogroup" aria-label={t('label')}>
        {OPTIONS.map(({ value, icon: Icon }) => (
          <label
            key={value}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-surface-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={current === value}
              onChange={() => setTheme(value)}
              className="sr-only"
            />
            <Icon aria-hidden size={18} />
            {t(value)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
