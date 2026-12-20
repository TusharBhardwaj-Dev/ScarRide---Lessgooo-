'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { JOURNEYS, type Journey } from '@/lib/demo/journeys';
import { setReplay } from '@/lib/demo/replay';
import { PLAN_AGAIN } from '@/lib/saved/store';
import { demoScenarios } from '@/lib/trip/api';

/** The five walkthroughs. Starting one puts the demo in the same state every time. */
export function Journeys({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('journeys');
  const router = useRouter();
  const [failed, setFailed] = useState('');

  async function start(j: Journey) {
    setFailed('');
    try {
      if (j.scenario) {
        const s = (await demoScenarios(apiUrl)).find((x) => x.id === j.scenario);
        if (!s) throw new Error('no scenario');
        setReplay({ scenario: s.id, minute: 0, startAt: s.startAt });
      } else setReplay(null);
    } catch {
      return setFailed(j.id);
    }
    if (j.plan) sessionStorage.setItem(PLAN_AGAIN, JSON.stringify(j.plan));
    router.push(j.href ?? '/');
  }

  return (
    <ol className="!list-none space-y-4 !p-0">
      {JOURNEYS.map((j) => (
        <li
          key={j.id}
          className="rounded-lg border border-line bg-surface p-4"
          data-testid={`journey-${j.id}`}
        >
          <h2 className="!mt-0">{t(`${j.id}.title`)}</h2>
          <p>{t(`${j.id}.about`)}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {Array.from({ length: j.steps }, (_, i) => (
              <li key={i}>{t(`${j.id}.step${i + 1}`)}</li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void start(j)}
              className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary"
              data-testid={`start-${j.id}`}
            >
              {t('start')}
            </button>
            {j.links?.map((l) => (
              <Link key={l.href} href={l.href}>
                {t(`link.${l.key}`)}
              </Link>
            ))}
          </div>
          {failed === j.id && (
            <p role="alert" className="text-danger">
              {t('failed')}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
