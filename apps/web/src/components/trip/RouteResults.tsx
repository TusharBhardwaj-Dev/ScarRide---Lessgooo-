'use client';

import { moneyFor, rankOptions, type Ranked, type TripTime } from '@scarride/geo-core';
import { ChevronDown, CircleDollarSign, ExternalLink, Route as RouteIcon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { RouteOption, RoutesResult } from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';

export function useDuration() {
  const t = useTranslations('trip');
  return (sec: number) => {
    const m = Math.round(sec / 60);
    return m < 60 ? t('minutes', { m }) : t('hoursMinutes', { h: Math.floor(m / 60), m: m % 60 });
  };
}

function useMoney() {
  const f = useFormatter();
  return (v: number) =>
    f.number(v, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
}

/** Cost-versus-time slider (R7): one control that re-ranks the options. */
export function CostTimeSlider({
  valueOfHour,
  onValueOfHour,
  runningCost,
  onRunningCost,
  help,
}: {
  valueOfHour: number;
  onValueOfHour: (v: number) => void;
  runningCost: number | null;
  /** Leave out for public transport, where there is no vehicle running cost. */
  onRunningCost?: (v: number | null) => void;
  /** What "money" means for these options (tolls for roads, fares for transit). */
  help?: string;
}) {
  const t = useTranslations('trip');
  const money = useMoney();
  return (
    <div className="rounded-lg border border-line bg-surface p-4" data-testid="cost-time-slider">
      <label htmlFor="vot" className="flex items-center justify-between gap-2 text-sm font-medium">
        <span>{t('valueOfTime')}</span>
        <output htmlFor="vot" className="font-semibold tabular-nums" data-testid="vot-value">
          {t('perHour', { amount: money(valueOfHour) })}
        </output>
      </label>
      <input
        id="vot"
        type="range"
        min={0}
        max={1000}
        step={25}
        value={valueOfHour}
        onChange={(e) => onValueOfHour(Number(e.target.value))}
        className="mt-2 w-full accent-[var(--sr-link)]"
        aria-describedby="vot-help"
      />
      <div className="flex justify-between text-xs text-ink-muted" aria-hidden>
        <span>{t('cheapestEnd')}</span>
        <span>{t('fastestEnd')}</span>
      </div>
      <p id="vot-help" className="mt-2 text-xs text-ink-muted">
        {help ?? t('valueOfTimeHelp')}
      </p>
      {onRunningCost && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <span>{t('runningCost')}</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={50}
            step={0.5}
            value={runningCost ?? ''}
            placeholder={t('runningCostNone')}
            onChange={(e) =>
              onRunningCost(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))
            }
            className="h-9 w-24 rounded-md border border-line bg-bg px-2 tabular-nums"
            data-testid="running-cost"
          />
        </label>
      )}
    </div>
  );
}

export function RouteResults({
  result,
  selectedId,
  onSelect,
  valueOfHour,
  runningCost,
  time,
}: {
  result: RoutesResult;
  selectedId: string | null;
  onSelect: (id: string) => void;
  valueOfHour: number;
  runningCost: number | null;
  time: TripTime;
}) {
  const t = useTranslations('trip');
  const f = useFormatter();
  const dur = useDuration();
  const money = useMoney();

  const ranked = useMemo(() => {
    const items = result.options.map((o) => ({
      id: o.id,
      minutes: (o.duration.value ?? 0) / 60,
      money: moneyFor(
        o.tolls.provenance === 'unavailable' ? null : o.tolls.value,
        o.distanceM,
        runningCost ?? undefined,
      ),
    }));
    return new Map(
      rankOptions(items, { valueOfHour, runningCostPerKm: runningCost ?? undefined }).map((r) => [
        r.id,
        r,
      ]),
    );
  }, [result, valueOfHour, runningCost]);

  const cmp = result.tollFreeComparison;
  const tollFree =
    cmp && cmp.tollFreeId ? result.options.find((o) => o.id === cmp.tollFreeId) : undefined;

  return (
    <section aria-labelledby="results-title" className="space-y-3" data-testid="route-results">
      <h2 id="results-title" className="text-lg font-semibold">
        {t('resultsTitle', { count: result.options.length })}
      </h2>
      {!result.trafficAware && (
        <p className="text-sm text-ink-muted" data-testid="no-live-traffic">
          {t('noLiveTraffic')}
        </p>
      )}
      {cmp && (
        <p
          className="rounded-md border border-line bg-surface-2 px-3 py-2 text-sm"
          data-testid="toll-free-comparison"
        >
          {cmp.tollFreeId === null
            ? t('noTollFree')
            : cmp.saves.value === null
              ? t('tollFreeAddsUnknown', { minutes: cmp.extraMinutes })
              : t('tollFreeAdds', {
                  minutes: cmp.extraMinutes,
                  saves: money(cmp.saves.value),
                })}{' '}
          {cmp.tollFreeId !== null && <SourceChip provenance={cmp.saves.provenance} />}
          {tollFree && (
            <button
              type="button"
              className="ml-2 text-link underline"
              onClick={() => onSelect(tollFree.id)}
            >
              {t('showTollFree')}
            </button>
          )}
        </p>
      )}
      <ol className="space-y-3">
        {result.options.map((o) => (
          <RouteCard
            key={o.id}
            option={o}
            rank={ranked.get(o.id)}
            count={result.options.length}
            selected={o.id === selectedId}
            onSelect={() => onSelect(o.id)}
            leaveAt={
              time.type === 'arrive' && o.leaveAt
                ? f.dateTime(new Date(o.leaveAt), { timeStyle: 'short', timeZone: 'Asia/Kolkata' })
                : null
            }
            dur={dur}
            money={money}
          />
        ))}
      </ol>
      <p className="text-xs text-ink-muted">{t('fastagNote')}</p>
    </section>
  );
}

function RouteCard({
  option: o,
  rank,
  count,
  selected,
  onSelect,
  leaveAt,
  dur,
  money,
}: {
  option: RouteOption;
  rank: Ranked | undefined;
  count: number;
  selected: boolean;
  onSelect: () => void;
  leaveAt: string | null;
  dur: (s: number) => string;
  money: (v: number) => string;
}) {
  const t = useTranslations('trip');
  const f = useFormatter();
  const km = f.number(o.distanceM / 1000, { maximumFractionDigits: 1 });
  return (
    <li
      className={`rounded-lg border bg-surface p-4 ${selected ? 'border-link ring-2 ring-link' : 'border-line'}`}
      data-testid="route-card"
      data-route-id={o.id}
      data-selected={selected}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {rank?.rank === 1 && count > 1 && (
          <span
            className="rounded-full bg-primary px-2 py-0.5 text-on-primary"
            data-testid="best-for-you"
          >
            {t('bestForYou')}
          </span>
        )}
        {o.fastest && (
          <span className="rounded-full border border-line px-2 py-0.5">{t('fastest')}</span>
        )}
        {o.tollFree && (
          <span className="rounded-full border border-line px-2 py-0.5">{t('tollFree')}</span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xl font-bold tabular-nums" data-testid="route-duration">
          {o.duration.value === null ? t('unavailable') : dur(o.duration.value)}
        </span>
        <SourceChip provenance={o.duration.provenance} />
        <span className="text-sm text-ink-muted tabular-nums">{t('km', { km })}</span>
      </div>
      {o.summary && <p className="mt-1 text-sm">{t('via', { roads: o.summary })}</p>}
      {leaveAt && <p className="mt-1 text-sm font-medium">{t('leaveBy', { time: leaveAt })}</p>}

      <div
        className="mt-2 flex flex-wrap items-center gap-2 text-sm"
        data-testid="route-tolls"
        data-provenance={o.tolls.provenance}
      >
        <CircleDollarSign aria-hidden size={16} className="text-ink-muted" />
        {!o.usesTolls ? (
          <span>{t('noTolls')}</span>
        ) : o.tolls.value === null ? (
          <>
            <span>{t('tollFeeUnavailable')}</span>
            <SourceChip provenance="unavailable" />
          </>
        ) : (
          <>
            <span className="font-semibold tabular-nums">
              {t('tolls', { amount: money(o.tolls.value) })}
            </span>
            <SourceChip provenance={o.tolls.provenance} />
          </>
        )}
      </div>
      {o.tollPlazas.length > 0 && (
        <ul className="mt-1 space-y-0.5 pl-6 text-xs text-ink-muted">
          {o.tollPlazas.map((p) => (
            <li key={p.id}>
              {p.name}: {p.fee.value === null ? t('unavailable') : money(p.fee.value)}
              {p.fee.method && (
                <>
                  {' · '}
                  <a
                    href={p.fee.method}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5"
                  >
                    {t('feeSource')}
                    <ExternalLink aria-hidden size={11} />
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {rank?.vsFastest && rank.vsFastest.extraMinutes > 0 && (
        <p className="mt-2 text-sm" data-testid="vs-fastest">
          {rank.vsFastest.saves > 0
            ? t('vsFastestSaves', {
                minutes: rank.vsFastest.extraMinutes,
                saves: money(rank.vsFastest.saves),
                perMinute: money(rank.vsFastest.perMinute ?? 0),
              })
            : t('vsFastestSlower', { minutes: rank.vsFastest.extraMinutes })}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
          data-testid="select-route"
        >
          <RouteIcon aria-hidden size={15} />
          {selected ? t('onMap') : t('showOnMap')}
        </button>
        {o.steps.length > 0 && (
          <details className="group w-full">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm text-link">
              <ChevronDown aria-hidden size={15} className="transition group-open:rotate-180" />
              {t('steps', { count: o.steps.length })}
            </summary>
            <ol className="mt-2 list-decimal space-y-1 pl-6 text-sm">
              {o.steps.map((s, i) => (
                <li key={i}>
                  {s.instruction}
                  {s.distanceM > 0 && (
                    <span className="text-ink-muted">
                      {' '}
                      ·{' '}
                      {t('km', { km: f.number(s.distanceM / 1000, { maximumFractionDigits: 1 }) })}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </li>
  );
}
