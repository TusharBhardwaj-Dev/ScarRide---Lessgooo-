'use client';

import type { CabKind, CabQuote, LngLat } from '@scarride/geo-core';
import { Bike, Car, CarTaxiFront, ChevronDown, ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { CabResult, RouteOption } from '@/lib/trip/api';
import { uberLink } from '@/lib/trip/uber';
import { BuyTicket } from '../tickets/BuyTicket';
import { SourceChip } from '../SourceChip';
import { useDuration } from './RouteResults';
import { useMoney } from './TransitResults';

const ICON: Record<CabKind, typeof Car> = {
  auto: CarTaxiFront,
  taxi: CarTaxiFront,
  cab: Car,
  bike: Bike,
};

/** "₹170 to ₹195", or one price when there is only one. */
export function useRange() {
  const t = useTranslations('cabs');
  const money = useMoney();
  return (r: { low: number; high: number }) =>
    r.low === r.high ? money(r.low) : t('range', { low: money(r.low), high: money(r.high) });
}

type Sort = 'cheapest' | 'soonest';

/** Autos, taxis and cabs (Phase 6): what each would cost, and how sure that is. */
export function CabResults({
  result,
  route,
  apiUrl,
  sessionId,
  cityName,
  from,
  to,
  uberClientId,
}: {
  result: CabResult;
  route: RouteOption;
  apiUrl: string;
  sessionId: string;
  /** Where the ride starts; undefined outside every city we know. */
  cityName: string | undefined;
  from: { name: string; at: LngLat };
  to: { name: string; at: LngLat };
  uberClientId?: string | undefined;
}) {
  const t = useTranslations('cabs');
  const f = useFormatter();
  const dur = useDuration();
  const [sort, setSort] = useState<Sort>('cheapest');
  const options = useMemo(
    () =>
      sort === 'cheapest'
        ? result.options
        : [...result.options].sort(
            (a, b) => (a.pickupMin.value ?? Infinity) - (b.pickupMin.value ?? Infinity),
          ),
    [result.options, sort],
  );
  return (
    <section aria-labelledby="cabs-title" className="space-y-3" data-testid="cab-results">
      <h2 id="cabs-title" className="text-lg font-semibold">
        {t('title')}
      </h2>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span>
          {t('ride', {
            km: f.number(result.trip.distanceM / 1000, { maximumFractionDigits: 1 }),
            duration: dur(result.trip.durationSec),
          })}
        </span>
        <SourceChip provenance={route.duration.provenance} />
      </p>
      {result.quotes === 'demo' && (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <legend className="sr-only">{t('sortLabel')}</legend>
          {(['cheapest', 'soonest'] as const).map((s) => (
            <label
              key={s}
              className={`inline-flex min-h-9 cursor-pointer items-center rounded-full border px-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${sort === s ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2'}`}
              data-testid={`cab-sort-${s}`}
            >
              <input
                type="radio"
                name="cab-sort"
                checked={sort === s}
                onChange={() => setSort(s)}
                className="sr-only"
              />
              {t(`sort.${s}`)}
            </label>
          ))}
        </fieldset>
      )}
      {!options.length && (
        <p className="text-sm" data-testid="no-cab-fares">
          {cityName ? t('noFares', { region: cityName }) : t('noCity')}
        </p>
      )}
      <ul className="space-y-3">
        {options.map((q) => (
          <CabCard
            key={q.id}
            q={q}
            book={
              q.bookable && (
                <BuyTicket
                  apiUrl={apiUrl}
                  sessionId={sessionId}
                  wanted={{
                    kind: 'cab',
                    from,
                    to,
                    ridesM: [result.trip.distanceM],
                    durationSec: result.trip.durationSec,
                    at: result.trip.at,
                    companyId: q.id,
                  }}
                />
              )
            }
          />
        ))}
      </ul>
      {result.leavesCity && options.length > 0 && (
        <p className="text-sm" data-testid="cab-leaves-city">
          {t('leavesCity')}
        </p>
      )}
      {route.usesTolls && (
        <p className="text-sm" data-testid="cab-tolls">
          {route.tolls.value === null ? t('tollsUnknown') : t('tollsExtra')}
        </p>
      )}
      <div className="rounded-lg border border-line bg-surface p-4 text-sm" data-testid="ride-apps">
        <p className="m-0">{t('apps')}</p>
        {uberClientId && (
          <p className="mt-2 mb-0">
            <a
              href={uberLink(uberClientId, from, to)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 font-medium hover:bg-surface-2"
              data-testid="open-uber"
            >
              <ExternalLink aria-hidden size={15} />
              {t('openUber')}
            </a>
            <span className="mt-1 block text-xs text-ink-muted">{t('openUberNote')}</span>
          </p>
        )}
      </div>
    </section>
  );
}

function CabCard({ q, book }: { q: CabQuote; book: React.ReactNode }) {
  const t = useTranslations('cabs');
  const f = useFormatter();
  const range = useRange();
  const Icon = ICON[q.kind];
  const date = (d: string) => f.dateTime(new Date(d), { dateStyle: 'medium' });
  return (
    <li
      className="rounded-lg border border-line bg-surface p-4"
      data-testid="cab-card"
      data-provenance={q.fare.provenance}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Icon aria-hidden size={18} />
        <h3 className="m-0 text-base font-semibold">
          {q.basis ? t(`byMeter.${q.kind}`) : q.provider.name}
        </h3>
        {!q.basis && <span className="text-sm text-ink-muted">{t(`kind.${q.kind}`)}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xl font-bold tabular-nums" data-testid="cab-fare">
          {q.fare.value ? range(q.fare.value) : t('unavailable')}
        </span>
        <SourceChip provenance={q.fare.provenance} />
      </div>
      {q.night && <p className="mt-1 mb-0 text-sm">{t('night')}</p>}
      {q.surge?.value && (
        <p className="mt-1 mb-0 text-sm" data-testid="cab-surge">
          {t('busy', { times: f.number(q.surge.value, { maximumFractionDigits: 2 }) })}
        </p>
      )}
      {q.pickupMin.value !== null ? (
        <p className="mt-1 mb-0 flex flex-wrap items-center gap-2 text-sm">
          {t('pickup', { m: q.pickupMin.value })}
          {q.availability.value && ` · ${t(`availability.${q.availability.value}`)}`}
          <SourceChip provenance={q.pickupMin.provenance} withLimitsLink={false} />
        </p>
      ) : (
        <p className="mt-1 mb-0 text-sm text-ink-muted">{t('noPickup')}</p>
      )}
      {q.basis && (
        <details className="group mt-2 text-sm">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-link">
            <ChevronDown aria-hidden size={15} className="transition group-open:rotate-180" />
            {t('how')}
          </summary>
          <p className="mt-2 mb-0">
            {t('basis', { authority: q.basis.authority, date: date(q.basis.effective) })}{' '}
            {t('method')}
          </p>
          {q.basis.note && <p className="mt-1 mb-0">{t('noteLabel', { note: q.basis.note })}</p>}
          <p className="mt-1 mb-0 text-ink-muted">
            <a
              href={q.basis.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link underline"
            >
              {q.basis.title}
            </a>
            {', '}
            {t('checked', { date: date(q.basis.checkedOn) })}{' '}
            <Link href="/trust#cabs" className="text-link underline">
              {t('more')}
            </Link>
          </p>
        </details>
      )}
      {book && <div className="mt-3">{book}</div>}
    </li>
  );
}
