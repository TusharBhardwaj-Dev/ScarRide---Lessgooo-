'use client';

import { liftEnds, type LiftEnd, type ListedLift, type TransitItinerary } from '@scarride/geo-core';
import { ArrowUpDown } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';

/** Says which lifts the operator's file lists at a station, and which it can't be sure of. */
export function useLiftList() {
  const t = useTranslations('lift');
  const f = useFormatter();
  return (station: string, lifts: ListedLift[]) =>
    lifts.length === 0
      ? t('none', { station })
      : [
          t('listed', {
            station,
            arms: f.list(lifts.map((l) => t(l.doubt ? 'armDoubt' : 'arm', { arm: l.arm }))),
          }),
          ...(lifts.every((l) => l.doubt) ? [t('askStaff')] : []),
        ].join(' ');
}

/** The lifts a trip uses, on its card. Shows nothing on a trip planned without lifts. */
export function LiftInfo({ it }: { it: TransitItinerary }) {
  const t = useTranslations('lift');
  const list = useLiftList();
  const ends = liftEnds(it);
  if (ends.length === 0) return null;
  const text = (e: LiftEnd) =>
    e.arm ? t(e.way, { arm: e.arm, station: e.station }) : list(e.station, e.lifts ?? []);
  return (
    <div className="mt-2 flex items-start gap-1.5 text-sm" data-testid="lift-info">
      <ArrowUpDown aria-hidden size={16} className="mt-0.5 shrink-0" />
      <div>
        {ends.map((e) => (
          <p key={e.way} className="m-0" data-way={e.way}>
            {text(e)} {e.steps && <strong>{t('steps')}</strong>}
          </p>
        ))}
        <p className="m-0 text-ink-muted">{t('note')}</p>
      </div>
    </div>
  );
}
