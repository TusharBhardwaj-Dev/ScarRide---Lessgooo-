'use client';

import {
  canTrack,
  demoRide,
  rankOptions,
  TRANSIT_MODES,
  type DoorToDoor,
  type Ranked,
  type TransitItinerary,
  type TransitLeg,
  type TransitMode,
} from '@scarride/geo-core';
import {
  Bus,
  ChevronDown,
  FlaskConical,
  Footprints,
  Navigation,
  Play,
  Route as RouteIcon,
  TrainFront,
  TramFront,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import type { TransitResult } from '@/lib/trip/api';
import { GuideButton } from '../guide/GuideButton';
import { SourceChip } from '../SourceChip';
import { LiftInfo } from './LiftInfo';
import { useDuration } from './RouteResults';

export const MODE_ICON: Record<TransitMode, typeof Bus> = {
  metro: TramFront,
  bus: Bus,
  rail: TrainFront,
};

type Sort = 'fastest' | 'fewestChanges' | 'leastWalking' | 'cheapest';
const SORTS: Sort[] = ['fastest', 'fewestChanges', 'leastWalking', 'cheapest'];

const totalSec = (it: TransitItinerary) =>
  it.doorToDoor.totalSec.value ?? (Date.parse(it.arriveAt) - Date.parse(it.departAt)) / 1000;

const rides = (it: TransitItinerary) =>
  it.legs.filter((l): l is Extract<TransitLeg, { kind: 'ride' }> => l.kind === 'ride');

export function useMoney() {
  const f = useFormatter();
  return (v: number) =>
    f.number(v, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
}

/** "350 m" or "1.2 km". */
export function useDistance() {
  const t = useTranslations('transit');
  const f = useFormatter();
  return (m: number) =>
    m < 1000
      ? t('metres', { m: Math.round(m / 10) * 10 })
      : t('kmShort', { km: f.number(m / 1000, { maximumFractionDigits: 1 }) });
}

export function useClock() {
  const f = useFormatter();
  return (iso: string) =>
    f.dateTime(new Date(iso), { timeStyle: 'short', timeZone: 'Asia/Kolkata' });
}

/** Public transport options (Phase 4): times, fares, changes and the door-to-door breakdown (R2). */
export function TransitResults({
  result,
  regionName,
  selectedId,
  onSelect,
  onPlay,
  onDemoRide,
  onLiveRide,
  save,
  share,
  buy,
  valueOfHour,
}: {
  result: TransitResult;
  regionName: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Plays the trip on the map; absent when no map can show it. */
  onPlay?: ((id: string, opener: HTMLElement) => void) | undefined;
  /** Plays a simulated ride; offered only for metro trips on the Demo network. */
  onDemoRide?: ((id: string, opener: HTMLElement) => void) | undefined;
  /** Guides the rider along a metro trip; works without a map too. */
  onLiveRide: (id: string, opener: HTMLElement) => void;
  /** The button that keeps an option on this phone; absent when it may not be kept. */
  save?: ((it: TransitItinerary) => ReactNode) | undefined;
  /** Sends the trip to someone; under the same rule. */
  share?: ((it: TransitItinerary) => ReactNode) | undefined;
  /** Buys a ticket on the mock network; Demo mode only. */
  buy?: ((it: TransitItinerary) => ReactNode) | undefined;
  valueOfHour: number;
}) {
  const t = useTranslations('transit');
  const f = useFormatter();
  const [sort, setSort] = useState<Sort>('fastest');
  const present = TRANSIT_MODES.filter((m) =>
    result.itineraries.some((it) => rides(it).some((r) => r.mode === m)),
  );
  const [hidden, setHidden] = useState<TransitMode[]>([]);

  const shown = useMemo(() => {
    const list = result.itineraries.filter((it) => !rides(it).some((r) => hidden.includes(r.mode)));
    const by: Record<Sort, (a: TransitItinerary, b: TransitItinerary) => number> = {
      fastest: (a, b) =>
        Date.parse(a.arriveAt) - Date.parse(b.arriveAt) || totalSec(a) - totalSec(b),
      fewestChanges: (a, b) => a.transfers - b.transfers || totalSec(a) - totalSec(b),
      leastWalking: (a, b) => a.walkDistanceM - b.walkDistanceM || totalSec(a) - totalSec(b),
      // Unknown fares go last: never ranked as cheap.
      cheapest: (a, b) =>
        (a.fare.value ?? Infinity) - (b.fare.value ?? Infinity) || totalSec(a) - totalSec(b),
    };
    return [...list].sort(by[sort]);
  }, [result.itineraries, hidden, sort]);

  const ranked = useMemo(
    () =>
      new Map(
        rankOptions(
          shown.map((it) => ({ id: it.id, minutes: totalSec(it) / 60, money: it.fare.value })),
          { valueOfHour },
        ).map((r) => [r.id, r]),
      ),
    [shown, valueOfHour],
  );

  if (result.coverage !== 'timetables') {
    return (
      <section
        className="rounded-lg border border-line bg-surface p-4 text-sm"
        data-testid="transit-unavailable"
        data-coverage={result.coverage}
      >
        <p className="font-medium">
          {result.coverage === 'open-map-only'
            ? t('openMapOnly')
            : t('noTimetables', { region: regionName })}
        </p>
        <p className="mt-1 text-ink-muted">{t('onlyOfficial')}</p>
        <Link href="/coverage" className="mt-2 inline-block text-link underline">
          {t('seeCoverage')}
        </Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="transit-title" className="space-y-3" data-testid="transit-results">
      <h2 id="transit-title" className="text-lg font-semibold">
        {t('resultsTitle', { count: shown.length })}
      </h2>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('sortLabel')}>
        {SORTS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={sort === s}
            onClick={() => setSort(s)}
            className={`h-8 rounded-full border px-3 text-sm ${sort === s ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
            data-testid={`sort-${s}`}
          >
            {t(`sort.${s}`)}
          </button>
        ))}
      </div>
      {present.length > 1 && (
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">{t('modesLabel')}</legend>
          {present.map((m) => {
            const Icon = MODE_ICON[m];
            return (
              <label key={m} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={!hidden.includes(m)}
                  onChange={(e) =>
                    setHidden((h) => (e.target.checked ? h.filter((x) => x !== m) : [...h, m]))
                  }
                  data-testid={`mode-filter-${m}`}
                />
                <Icon aria-hidden size={15} />
                {t(`mode.${m}`)}
              </label>
            );
          })}
        </fieldset>
      )}

      {result.lifts === 'no-data' && (
        <p
          className="rounded-md border border-line bg-surface p-3 text-sm"
          data-testid="lift-no-data"
        >
          {t('noLiftData', { region: regionName })}
        </p>
      )}
      {result.missing?.map((m) => (
        <p
          key={m.operator}
          className="rounded-md border border-line bg-surface p-3 text-sm"
          data-testid="transit-missing"
        >
          {t('missingOperator', {
            operator: m.operator,
            date: f.dateTime(new Date(m.endedOn), { dateStyle: 'medium' }),
          })}
        </p>
      ))}

      {shown.length === 0 ? (
        <p
          className="rounded-md border border-line bg-surface p-3 text-sm"
          data-testid="transit-none"
        >
          {result.itineraries.length === 0 ? t('noItineraries') : t('allFiltered')}
        </p>
      ) : (
        <ol className="space-y-3">
          {shown.map((it) => (
            <ItineraryCard
              key={it.id}
              it={it}
              rank={ranked.get(it.id)}
              count={shown.length}
              selected={it.id === selectedId}
              onSelect={() => onSelect(it.id)}
              onPlay={onPlay && ((opener) => onPlay(it.id, opener))}
              onDemoRide={
                onDemoRide && demoRide(it, 'plan')
                  ? (opener) => onDemoRide(it.id, opener)
                  : undefined
              }
              onLiveRide={canTrack(it) ? (opener) => onLiveRide(it.id, opener) : undefined}
              guide={<GuideButton it={it} sources={result.sources} tickets={result.tickets} />}
              save={
                <>
                  {save?.(it)}
                  {share?.(it)}
                  {buy?.(it)}
                </>
              }
            />
          ))}
        </ol>
      )}

      <div className="space-y-1 text-xs text-ink-muted" data-testid="transit-sources">
        {result.sources.map((s) => (
          <p key={s.id}>
            {s.attribution}
            {result.mode === 'live' &&
              ` · ${t('timetableDated', { date: f.dateTime(new Date(s.feedDate), { dateStyle: 'medium' }) })}`}
          </p>
        ))}
        <p>
          {t('allowanceNote')}{' '}
          <Link href="/trust#door-to-door" className="text-link underline">
            {t('howComputed')}
          </Link>
        </p>
      </div>
    </section>
  );
}

function ItineraryCard({
  it,
  rank,
  count,
  selected,
  onSelect,
  onPlay,
  onDemoRide,
  onLiveRide,
  guide,
  save,
}: {
  it: TransitItinerary;
  rank: Ranked | undefined;
  count: number;
  selected: boolean;
  onSelect: () => void;
  onPlay: ((opener: HTMLElement) => void) | undefined;
  onDemoRide: ((opener: HTMLElement) => void) | undefined;
  onLiveRide: ((opener: HTMLElement) => void) | undefined;
  guide: ReactNode;
  save: ReactNode;
}) {
  const t = useTranslations('transit');
  const f = useFormatter();
  const dur = useDuration();
  const money = useMoney();
  const clock = useClock();
  const total = it.doorToDoor.totalSec;
  const firstRide = rides(it)[0];

  return (
    <li
      className={`rounded-lg border bg-surface p-4 ${selected ? 'border-link ring-2 ring-link' : 'border-line'}`}
      data-testid="transit-card"
      data-itinerary-id={it.id}
      data-selected={selected}
    >
      {rank?.rank === 1 && count > 1 && (
        <span
          className="mb-2 inline-block rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-on-primary"
          data-testid="best-for-you"
        >
          {t('bestForYou')}
        </span>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xl font-bold tabular-nums" data-testid="transit-duration">
          {dur(total.value ?? 0)}
        </span>
        <SourceChip provenance={total.provenance} />
        <span className="text-sm tabular-nums" data-testid="transit-times">
          {clock(it.departAt)} → {clock(it.arriveAt)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="transit-fare">
        {it.fare.value === null ? (
          <>
            <span>{t('fareUnavailable')}</span>
            <SourceChip provenance="unavailable" />
          </>
        ) : (
          <>
            <span className="font-semibold tabular-nums">
              {t('fare', { amount: money(it.fare.value) })}
            </span>
            <SourceChip provenance={it.fare.provenance} />
          </>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-muted">
        {t('changes', { count: it.transfers })} ·{' '}
        {t('walk', { km: f.number(it.walkDistanceM / 1000, { maximumFractionDigits: 1 }) })}
      </p>

      <LegStrip it={it} />
      <ServiceInfo it={it} />
      <LiftInfo it={it} />
      {firstRide && (
        <p className="mt-2 text-sm">
          {t('leaveAt', { time: clock(it.departAt) })}{' '}
          <span className="text-ink-muted">
            {t('catchAt', {
              line: firstRide.line.shortName ?? firstRide.line.name,
              stop: firstRide.from.name,
              time: clock(firstRide.departAt.value ?? it.departAt),
            })}
          </span>
        </p>
      )}
      <Breakdown d={it.doorToDoor} />
      {rank?.vsFastest && rank.vsFastest.extraMinutes > 0 && rank.vsFastest.saves > 0 && (
        <p className="mt-2 text-sm" data-testid="vs-fastest">
          {t('vsFastestSaves', {
            minutes: rank.vsFastest.extraMinutes,
            saves: money(rank.vsFastest.saves),
          })}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {guide}
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
          data-testid="select-itinerary"
        >
          <RouteIcon aria-hidden size={15} />
          {selected ? t('onMap') : t('showOnMap')}
        </button>
        {onPlay && (
          <button
            type="button"
            onClick={(e) => onPlay(e.currentTarget)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
            data-testid="play-trip"
          >
            <Play aria-hidden size={15} />
            {t('playTrip')}
          </button>
        )}
        {onLiveRide && (
          <button
            type="button"
            onClick={(e) => onLiveRide(e.currentTarget)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
            data-testid="start-live-ride"
          >
            <Navigation aria-hidden size={15} />
            {t('startGuidance')}
          </button>
        )}
        {onDemoRide && (
          <button
            type="button"
            onClick={(e) => onDemoRide(e.currentTarget)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed border-chip-demo bg-chip-demo-bg px-3 text-sm font-medium text-chip-demo"
            data-testid="start-demo-ride"
          >
            <FlaskConical aria-hidden size={15} />
            {t('demoRide')}
          </button>
        )}
        {save}
        <details className="group w-full">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm text-link">
            <ChevronDown aria-hidden size={15} className="transition group-open:rotate-180" />
            {t('steps')}
          </summary>
          <Steps it={it} />
        </details>
      </div>
    </li>
  );
}

/** Delay, crowd and the reliability score of each ride, where they are known (R3). */
function ServiceInfo({ it }: { it: TransitItinerary }) {
  const t = useTranslations('transit');
  const f = useFormatter();
  const rows = rides(it).flatMap((l) => {
    const line = l.line.shortName ?? l.line.name;
    const r = l.reliability?.value;
    return [
      ...(l.delayMin?.value
        ? [
            {
              key: 'delay',
              strong: true,
              text: t('late', { line, min: l.delayMin.value }),
              from: l.delayMin.provenance,
            },
          ]
        : []),
      ...(l.crowd?.value
        ? [
            {
              key: 'crowd',
              strong: l.crowd.value === 'high',
              text: t(`crowd.${l.crowd.value}`, { line }),
              from: l.crowd.provenance,
            },
          ]
        : []),
      ...(r
        ? [
            {
              key: 'reliability',
              strong: false,
              text: t(`reliability.${r.verdict}`, {
                line,
                share: f.number(r.onTime, { style: 'percent' }),
                min: r.typicalLateMin,
              }),
              from: l.reliability?.provenance ?? ('demo' as const),
            },
          ]
        : []),
    ].map((x) => ({ ...x, key: `${line}-${l.from.name}-${x.key}`, kind: x.key }));
  });
  if (!rows.length) return null;
  return (
    <ul className="mt-2 list-none space-y-1 p-0 text-sm" data-testid="service-info">
      {rows.map((r) => (
        <li
          key={r.key}
          data-kind={r.kind}
          className={`flex flex-wrap items-center gap-x-2 ${r.strong ? 'font-semibold' : 'text-ink-muted'}`}
        >
          {r.text}
          <SourceChip provenance={r.from} withLimitsLink={false} />
        </li>
      ))}
    </ul>
  );
}

/** Mode icons and line badges in order; colour always comes with the line's name. */
export function LegStrip({ it }: { it: TransitItinerary }) {
  const t = useTranslations('transit');
  const dur = useDuration();
  return (
    <ol
      className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"
      aria-label={t('legsLabel')}
      data-testid="leg-strip"
    >
      {it.legs.map((l, i) => {
        const sec =
          (Date.parse(l.kind === 'walk' ? l.arriveAt : (l.arriveAt.value ?? '')) -
            Date.parse(l.kind === 'walk' ? l.departAt : (l.departAt.value ?? ''))) /
          1000;
        if (l.kind === 'walk') {
          if (l.distanceM < 30) return null;
          return (
            <li key={i} className="inline-flex items-center gap-0.5 text-ink-muted">
              <Footprints aria-hidden size={14} />
              <span>{t('walkMin', { duration: dur(sec) })}</span>
            </li>
          );
        }
        const Icon = MODE_ICON[l.mode];
        return (
          <li key={i} className="inline-flex items-center gap-1">
            <Icon aria-hidden size={14} />
            <span
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                backgroundColor: l.line.color ?? 'var(--sr-surface2)',
                color: l.line.color ? (l.line.textColor ?? '#FFFFFF') : 'var(--sr-text)',
              }}
            >
              {l.line.shortName ?? l.line.name}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const PARTS = ['walkSec', 'inStationSec', 'ticketingSec', 'waitSec', 'rideSec'] as const;
const PART_CLASS: Record<(typeof PARTS)[number], string> = {
  walkSec: 'bg-ink-muted',
  inStationSec: 'bg-chip-estimated',
  ticketingSec: 'bg-chip-estimated opacity-60',
  waitSec: 'bg-line',
  rideSec: 'bg-accent',
};

/** R2: where the minutes go, door to door. Each part keeps its own label. */
function Breakdown({ d }: { d: DoorToDoor }) {
  const t = useTranslations('transit');
  const total = PARTS.reduce((a, k) => a + (d[k].value ?? 0), 0) || 1;
  const minutes = (s: number) => Math.round(s / 60);
  return (
    <figure className="mt-3" data-testid="door-to-door">
      <figcaption className="mb-1 text-xs font-medium">{t('doorToDoor')}</figcaption>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden>
        {PARTS.map((k) =>
          (d[k].value ?? 0) > 0 ? (
            <span
              key={k}
              className={PART_CLASS[k]}
              style={{ width: `${((d[k].value ?? 0) / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {PARTS.map((k) => (
          <li
            key={k}
            className="inline-flex items-center gap-1"
            data-part={k}
            data-provenance={d[k].provenance}
          >
            <span aria-hidden className={`inline-block size-2.5 rounded-sm ${PART_CLASS[k]}`} />
            {t(`part.${k}`, { m: minutes(d[k].value ?? 0) })}
            {d[k].provenance === 'estimated' && (
              <span className="text-ink-muted">({t('estimatedShort')})</span>
            )}
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function Steps({ it }: { it: TransitItinerary }) {
  const t = useTranslations('transit');
  const guide = useTranslations('guide');
  const f = useFormatter();
  const clock = useClock();
  const dist = useDistance();
  return (
    <ol className="mt-2 space-y-2 border-l-2 border-line pl-4 text-sm" data-testid="transit-steps">
      {it.legs.map((l, i) =>
        l.kind === 'walk' ? (
          l.distanceM < 30 ? null : (
            <li key={i}>
              {i === it.legs.length - 1
                ? guide('walkOn', { distance: dist(l.distanceM) })
                : t('stepWalk', { distance: dist(l.distanceM), to: l.to.name })}
            </li>
          )
        ) : (
          <li key={i}>
            <p className="font-medium">
              {t('stepBoard', {
                line: l.line.name,
                towards: l.line.headsign ?? '',
                stop: l.from.name,
                time: clock(l.departAt.value ?? ''),
              })}{' '}
              <SourceChip provenance={l.departAt.provenance} withLimitsLink={false} />
            </p>
            {l.from.platform && (
              <p data-testid="step-platform">
                {t('stepPlatform', { platform: l.from.platform })}
                {l.from.station && (
                  <>
                    {' · '}
                    <Link href={`/metro#${l.from.station}`} className="text-link underline">
                      {t('stationGuide', { stop: l.from.name })}
                    </Link>
                  </>
                )}
              </p>
            )}
            <p className="text-ink-muted">
              {t('stepRide', { count: l.intermediateStops.length + 1 })}
              {l.fareIncluded && ` · ${t('fareIncluded')}`}
              {l.fare?.value != null &&
                ` · ${t('fareShort', { amount: f.number(l.fare.value, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }) })}`}
            </p>
            <p>{t('stepAlight', { stop: l.to.name, time: clock(l.arriveAt.value ?? '') })}</p>
          </li>
        ),
      )}
    </ol>
  );
}
