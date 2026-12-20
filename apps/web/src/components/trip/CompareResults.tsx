'use client';

import { Car, CarTaxiFront, ChevronRight, SquareParking, TramFront } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import type { CabResult, ParkRideResult, RoutesResult, TransitResult } from '@/lib/trip/api';
import { sortWays, waysToGo, type Way, type WaySort } from '@/lib/trip/ways';
import { SourceChip } from '../SourceChip';
import { useRange } from './CabResults';
import { useDuration } from './RouteResults';
import { useDistance } from './TransitResults';

const ICON = {
  car: Car,
  cab: CarTaxiFront,
  transit: TramFront,
  'transit-auto': TramFront,
  park: SquareParking,
} as const;
const SORTS: WaySort[] = ['best', 'cheapest', 'fastest', 'changes', 'walking'];

/** Every way to make the trip in one ranked list, cheapest path included. */
export function CompareResults({
  found,
  missing,
  valueOfHour,
  runningCost,
  at,
  openId,
  onOpen,
}: {
  found: {
    road: RoutesResult | null;
    transit: TransitResult | null;
    cabs: CabResult | null;
    park: ParkRideResult | null;
  };
  /** Parts that could not be worked out. */
  missing: ('road' | 'transit' | 'cabs')[];
  valueOfHour: number;
  runningCost: number | null;
  at: number;
  openId: string | null;
  onOpen: (w: Way) => void;
}) {
  const t = useTranslations('compare');
  const cabs = useTranslations('cabs');
  const trip = useTranslations('trip');
  const transit = useTranslations('transit');
  const range = useRange();
  const dur = useDuration();
  const dist = useDistance();
  const [sort, setSort] = useState<WaySort>('best');
  const ways = useMemo(
    () => sortWays(waysToGo(found, { valueOfHour, runningCost, at }), sort),
    [found, valueOfHour, runningCost, at, sort],
  );
  const fastest = Math.min(...ways.map((w) => w.minutes));
  const cheapest = Math.min(...ways.flatMap((w) => (w.fare ? [w.fare.low + w.fare.high] : [])));
  const title = (w: Way) =>
    w.kind === 'park'
      ? t('kind.park', { station: w.station ?? '' })
      : w.kind === 'car'
        ? t('kind.car')
        : w.kind === 'cab' && w.cabKind
          ? (w.company ?? cabs(`byMeter.${w.cabKind}`))
          : w.kind === 'transit'
            ? t('kind.transit')
            : w.feeder?.first && w.feeder.last
              ? t('kind.autoBoth')
              : w.feeder?.first
                ? t('kind.autoFirst')
                : t('kind.autoLast');

  return (
    <section aria-labelledby="compare-title" className="space-y-3" data-testid="compare-results">
      <h2 id="compare-title" className="text-lg font-semibold">
        {t('title', { count: ways.length })}
      </h2>
      <fieldset className="flex flex-wrap gap-2 text-sm">
        <legend className="sr-only">{t('sortLabel')}</legend>
        {SORTS.map((s) => (
          <label
            key={s}
            className={`inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${sort === s ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
            data-testid={`compare-sort-${s}`}
          >
            <input
              type="radio"
              name="compare-sort"
              checked={sort === s}
              onChange={() => setSort(s)}
              className="sr-only"
            />
            {t(`sort.${s}`)}
          </label>
        ))}
      </fieldset>
      {missing.map((m) => (
        <p key={m} className="text-sm text-ink-muted" data-testid={`compare-missing-${m}`}>
          {t(`missing.${m}`)}
        </p>
      ))}
      <ol className="space-y-2">
        {ways.map((w) => {
          const Icon = ICON[w.kind];
          return (
            <li key={w.id}>
              <button
                type="button"
                onClick={() => onOpen(w)}
                aria-expanded={openId === w.id}
                className={`flex w-full items-center gap-3 rounded-lg border bg-surface p-3 text-left hover:bg-surface-2 ${openId === w.id ? 'border-link ring-2 ring-link' : 'border-line'}`}
                data-testid="way"
                data-way={w.kind}
                data-rank={w.ranked.rank ?? ''}
              >
                <Icon aria-hidden size={20} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{title(w)}</span>
                    {w.ranked.rank === 1 && (
                      <Tag strong testId="way-best">
                        {trip('bestForYou')}
                      </Tag>
                    )}
                    {w.minutes === fastest && <Tag>{trip('fastest')}</Tag>}
                    {w.fare && w.fare.low + w.fare.high === cheapest && <Tag>{t('cheapest')}</Tag>}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-semibold tabular-nums">{dur(w.minutes * 60)}</span>
                    <SourceChip provenance={w.minutesFrom} withLimitsLink={false} />
                    <span className="font-semibold tabular-nums" data-testid="way-fare">
                      {w.fare
                        ? range(w.fare)
                        : t(
                            w.kind === 'car'
                              ? 'addRunning'
                              : w.kind === 'park'
                                ? 'parkNoFare'
                                : 'noFare',
                          )}
                    </span>
                    <SourceChip provenance={w.fareFrom} withLimitsLink={false} />
                  </span>
                  <span className="mt-1 block text-xs text-ink-muted">
                    {w.lines && `${w.lines.join(' → ')} · `}
                    {w.changes !== undefined && transit('changes', { count: w.changes })}
                    {w.walkM !== undefined && ` · ${t('walk', { distance: dist(w.walkM) })}`}
                    {w.feeder && ` · ${t('feederSaves', { minutes: w.feeder.savesMin })}`}
                    {w.kind === 'cab' && (w.withPickup ? t('withPickup') : t('plusWait'))}
                    {w.kind === 'car' && t('parking')}
                  </span>
                </span>
                <ChevronRight aria-hidden size={18} className="shrink-0 text-ink-muted" />
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-ink-muted">{t('note')}</p>
    </section>
  );
}

function Tag({
  children,
  strong = false,
  testId,
}: {
  children: React.ReactNode;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${strong ? 'bg-primary text-on-primary' : 'border border-line'}`}
      data-testid={testId}
    >
      {children}
    </span>
  );
}
