'use client';

import type { TransitItinerary, TripChange } from '@scarride/geo-core';
import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SourceChip } from '../SourceChip';
import { useClock } from './TransitResults';

const lines = (it: TransitItinerary) =>
  it.legs.flatMap((l) => (l.kind === 'ride' ? [l.line.shortName ?? l.line.name] : [])).join(' + ');

/** "Your trip now gets there 9 minutes later", with another way where that helps. */
export function ChangeNote({
  was,
  change,
  onPick,
}: {
  was: TransitItinerary;
  change: TripChange;
  onPick: (id: string) => void;
}) {
  const t = useTranslations('transit');
  const clock = useClock();
  const other = change.kind === 'gone' ? change.instead : change.better;
  return (
    <div
      className="flex gap-3 rounded-lg border-2 border-link bg-surface p-3 text-sm"
      data-testid="trip-change"
      data-kind={change.kind}
    >
      <RefreshCw aria-hidden size={18} className="mt-0.5 shrink-0" />
      <div className="space-y-1">
        <p className="m-0 flex flex-wrap items-center gap-2 text-base font-semibold">
          {change.kind === 'gone'
            ? t('changeGone', { line: lines(was) })
            : t(change.minutes > 0 ? 'changeLater' : 'changeEarlier', {
                line: lines(was),
                min: Math.abs(change.minutes),
                time: clock(change.now.arriveAt),
              })}
          <SourceChip provenance="demo" withLimitsLink={false} />
        </p>
        {change.kind === 'gone' && !other && <p className="m-0">{t('changeNothing')}</p>}
        {other && (
          <p className="m-0">
            {t('changeInstead', {
              line: lines(other),
              leave: clock(other.departAt),
              time: clock(other.arriveAt),
            })}
          </p>
        )}
        {other && change.kind === 'moved' && (
          <button
            type="button"
            onClick={() => onPick(other.id)}
            className="inline-flex min-h-11 items-center rounded-md border border-line px-3 font-medium hover:bg-surface-2"
            data-testid="take-other"
          >
            {t('takeOther', { line: lines(other) })}
          </button>
        )}
      </div>
    </div>
  );
}
