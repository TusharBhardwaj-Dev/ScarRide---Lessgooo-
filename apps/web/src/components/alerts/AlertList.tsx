'use client';

import type { AlertKind, LngLat, TravelAlert } from '@scarride/geo-core';
import {
  CalendarDays,
  CloudRain,
  Construction,
  Megaphone,
  TrainFront,
  UsersRound,
  Waves,
} from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { demoNow, useReplay } from '@/lib/demo/replay';
import { listAlerts, type AlertsResult } from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';

const ICON: Record<AlertKind, typeof CloudRain> = {
  weather: CloudRain,
  waterlogging: Waves,
  event: CalendarDays,
  closure: Construction,
  strike: Megaphone,
  crowd: UsersRound,
  service: TrainFront,
};

/** Alerts for a city, or for a trip in it. Asked again when the demo script moves on. */
export function useAlerts(
  apiUrl: string,
  regionId: string,
  trip?: { from: LngLat; to: LngLat } | undefined,
): AlertsResult | null | 'failed' {
  const replay = useReplay();
  const [found, setFound] = useState<AlertsResult | null | 'failed'>(null);
  const from = trip?.from.join();
  const to = trip?.to.join();
  useEffect(() => {
    let gone = false;
    const point = (s: string) => s.split(',').map(Number) as unknown as LngLat;
    listAlerts(apiUrl, {
      region: regionId,
      at: new Date(demoNow()).toISOString(),
      ...(from && to ? { from: point(from), to: point(to) } : {}),
    }).then(
      (r) => !gone && setFound(r),
      () => !gone && setFound('failed'),
    );
    return () => {
      gone = true;
    };
  }, [apiUrl, regionId, from, to, replay]);
  return found;
}

export function AlertList({ alerts, testId }: { alerts: readonly TravelAlert[]; testId?: string }) {
  const t = useTranslations('alerts');
  const f = useFormatter();
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  if (!alerts.length) return null;
  return (
    <ul className="m-0 list-none space-y-2 p-0" data-testid={testId ?? 'alerts'}>
      {alerts.map((a) => {
        const Icon = ICON[a.kind];
        return (
          <li
            key={a.id}
            className={`flex gap-3 rounded-lg border-2 bg-surface p-3 text-sm ${a.severity === 'severe' ? 'border-danger' : a.severity === 'warn' ? 'border-chip-estimated' : 'border-line'}`}
            data-testid="alert"
            data-kind={a.kind}
            data-severity={a.severity}
          >
            <Icon aria-hidden size={20} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">
                {a.title[lang]}
                <SourceChip provenance={a.provenance} withLimitsLink={false} />
              </p>
              <p className="m-0">{a.text[lang]}</p>
              <p className="m-0 text-xs text-ink-muted">
                {t('until', {
                  time: f.dateTime(new Date(a.until), {
                    day: 'numeric',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  }),
                })}
                {' · '}
                {a.source.url ? (
                  <a href={a.source.url} target="_blank" rel="noopener noreferrer">
                    {a.source.name}
                  </a>
                ) : (
                  a.source.name
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** What was looked at, so that an empty list isn't read as "all is well". */
export function AlertsChecked({ found }: { found: AlertsResult }) {
  const t = useTranslations('alerts');
  const key =
    found.mode === 'demo' ? 'checkedDemo' : found.mode === 'off' ? 'checkedOff' : 'checkedLive';
  return (
    <p className="text-sm text-ink-muted" data-testid="alerts-checked">
      {t(key)} {found.mode === 'live' && (found.checked.feed ? t('feedOn') : t('feedOff'))}
    </p>
  );
}
