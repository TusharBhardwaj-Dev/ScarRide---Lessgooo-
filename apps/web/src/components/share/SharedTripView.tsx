'use client';

import { sharedPosition, type SharedTrip } from '@scarride/geo-core';
import { Footprints } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { readLink } from '@/lib/share/link';
import { SourceChip } from '../SourceChip';
import { useClock } from '../trip/TransitResults';

/** A trip someone shared: where it should be by now, by its timetable. */
export function SharedTripView() {
  const t = useTranslations('share');
  const f = useFormatter();
  const clock = useClock();
  const [trip, setTrip] = useState<SharedTrip | null | 'reading'>('reading');
  const [now, setNow] = useState(0);
  useEffect(() => {
    const read = () => {
      setTrip(readLink(location.hash));
      setNow(Date.now());
    };
    read();
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    window.addEventListener('hashchange', read);
    return () => {
      clearInterval(timer);
      window.removeEventListener('hashchange', read);
    };
  }, []);

  if (trip === 'reading') return <p>{t('reading')}</p>;
  if (!trip) return <p data-testid="shared-broken">{t('broken')}</p>;
  const at = sharedPosition(trip, now);
  if (at.state === 'expired') return <p data-testid="shared-expired">{t('expired')}</p>;
  const leg = at.state === 'on' ? trip.legs[at.leg] : undefined;
  const status =
    at.state === 'before'
      ? t('before', { time: clock(trip.departAt) })
      : at.state === 'after'
        ? t('after', { time: clock(trip.arriveAt) })
        : leg && at.state === 'on' && at.waiting
          ? t('waiting', { stop: leg.from, line: leg.line, time: clock(leg.departAt) })
          : leg?.line
            ? t('onLine', { line: leg.line, from: leg.from, to: leg.to })
            : t('walking', { to: leg?.to ?? trip.to });
  return (
    <div className="space-y-4" data-testid="shared-trip" data-state={at.state}>
      <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
        {t('title', { from: trip.from, to: trip.to })}
        <SourceChip provenance={trip.demo ? 'demo' : 'scheduled'} withLimitsLink={false} />
      </p>
      <p>
        {f.dateTime(new Date(trip.departAt), {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: 'Asia/Kolkata',
        })}
        {', '}
        {t('times', { leave: clock(trip.departAt), arrive: clock(trip.arriveAt) })}
      </p>
      <p
        className="rounded-lg border-2 border-link bg-surface p-3 font-semibold"
        role="status"
        data-testid="shared-now"
      >
        {status}
      </p>
      <p className="text-sm text-ink-muted">{t('notLive')}</p>
      <ol className="!list-none space-y-2 !p-0">
        {trip.legs.map((l, i) => (
          <li
            key={i}
            aria-current={at.state === 'on' && at.leg === i ? 'step' : undefined}
            className="flex items-center gap-3 rounded-md border border-line px-3 py-2 aria-[current=step]:border-2 aria-[current=step]:border-link"
          >
            {l.line ? (
              <span
                className="rounded bg-surface-2 px-2 py-0.5 text-sm font-semibold"
                style={l.color ? { borderBottom: `4px solid ${l.color}` } : {}}
              >
                {l.line}
              </span>
            ) : (
              <Footprints aria-hidden size={18} />
            )}
            <span>
              {l.line
                ? t('ride', {
                    from: l.from,
                    to: l.to,
                    leave: clock(l.departAt),
                    arrive: clock(l.arriveAt),
                  })
                : t('walk', { to: l.to })}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-ink-muted">{t('linkUntil', { time: clock(trip.expires) })}</p>
      <p>
        <Link href="/">{t('planOwn')}</Link>
      </p>
    </div>
  );
}
