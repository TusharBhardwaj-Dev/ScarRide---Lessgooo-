'use client';

import { CircleCheck, CircleMinus, CircleX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { PARTNER_CLASSES, type ConformanceReport } from '@/lib/partners';

const ICON = { pass: CircleCheck, fail: CircleX, skipped: CircleMinus } as const;

/** Runs the conformance suite against our own sandbox, so partners can see what it checks. */
export function Conformance({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('partners');
  const [report, setReport] = useState<ConformanceReport | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'failed'>('');
  async function run(cls: string) {
    setState('busy');
    setReport(null);
    try {
      const res = await fetch(`${apiUrl}/v1/partners/conformance/${cls}`);
      if (!res.ok) throw new Error(String(res.status));
      setReport((await res.json()) as ConformanceReport);
      setState('');
    } catch {
      setState('failed');
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {PARTNER_CLASSES.map((c) => (
          <button
            key={c}
            type="button"
            disabled={state === 'busy'}
            onClick={() => void run(c)}
            className="min-h-11 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
            data-testid={`conformance-${c}`}
          >
            {t(`runClass.${c}`)}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {state === 'busy' && <p>{t('running')}</p>}
        {state === 'failed' && <p className="text-danger">{t('runFailed')}</p>}
        {report && (
          <div data-testid="conformance-report" data-passed={report.passed}>
            <p className="font-semibold">
              {report.name}: {report.passed ? t('passed') : t('notPassed')}
            </p>
            <ul lang="en" className="!list-none space-y-1 !p-0 text-sm">
              {report.checks.map((c) => {
                const Icon = ICON[c.result];
                return (
                  <li key={c.id} className="flex gap-2">
                    <Icon aria-hidden size={17} className="mt-0.5 shrink-0" />
                    <span>
                      <span className="sr-only">{t(`result.${c.result}`)}: </span>
                      {c.title}
                      {c.detail && <span className="text-ink-muted"> ({c.detail})</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

const field = 'mt-1 block w-full rounded-md border border-line bg-bg px-3';

/** Writes the e-mail for the visitor; it is sent from their own mail app, not through us. */
export function ContactForm({ to }: { to: string }) {
  const t = useTranslations('partners');
  const [opened, setOpened] = useState(false);
  function open(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => {
      const v = f.get(k);
      return typeof v === 'string' ? v.trim() : '';
    };
    const body = [
      `${t('form.organization')}: ${get('organization')}`,
      `${t('form.kind')}: ${get('kind')}`,
      `${t('form.cities')}: ${get('cities')}`,
      '',
      get('message'),
    ].join('\r\n');
    const subject = `${t('form.subject')}: ${get('organization')}`;
    window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setOpened(true);
  }
  return (
    <form onSubmit={open} className="max-w-lg space-y-3" data-testid="partner-form">
      <label className="block text-sm font-medium">
        {t('form.organization')}
        <input name="organization" required maxLength={120} className={`${field} h-11`} />
      </label>
      <label className="block text-sm font-medium">
        {t('form.kind')}
        <select name="kind" className={`${field} h-11`}>
          {(['transit', 'mobility', 'rail', 'maps', 'cities'] as const).map((k) => (
            <option key={k}>{t(`kindName.${k}`)}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        {t('form.cities')}
        <input name="cities" maxLength={200} className={`${field} h-11`} />
      </label>
      <label className="block text-sm font-medium">
        {t('form.message')}
        <textarea name="message" required rows={4} maxLength={1200} className={`${field} py-2`} />
      </label>
      <button
        type="submit"
        className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary"
      >
        {t('form.open')}
      </button>
      <p className="text-sm text-ink-muted" role="status">
        {opened ? t('form.opened') : t('form.note')}
      </p>
    </form>
  );
}
