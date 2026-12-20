'use client';

import { istDate, type LongTrain } from '@scarride/geo-core';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { findTrains, trainStations, type TrainsResult } from '@/lib/trip/api';
import { SourceChip } from '../SourceChip';
import { useDuration } from '../trip/RouteResults';
import { useClock, useMoney } from '../trip/TransitResults';

const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3';

/** Demo mode: searches invented trains. Live has no timetable it may use yet (ADR-011). */
export function TrainSearchForm({ apiUrl }: { apiUrl: string }) {
  const t = useTranslations('trains');
  const dur = useDuration();
  const clock = useClock();
  const money = useMoney();
  const [stations, setStations] = useState<TrainsResult['stations']>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState('');
  const [found, setFound] = useState<TrainsResult | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');

  useEffect(() => {
    setDate(istDate(Date.now() + 86_400_000));
    trainStations(apiUrl).then(
      (r) => {
        setStations(r.stations);
        setFrom(r.stations[0]?.code ?? '');
        setTo(r.stations.at(-1)?.code ?? '');
      },
      () => setState('failed'),
    );
  }, [apiUrl]);

  const arrival = (x: LongTrain) => {
    const at = x.arriveAt.value ?? '';
    const sameDay = istDate(Date.parse(at)) === istDate(Date.parse(x.departAt.value ?? ''));
    return sameDay ? clock(at) : t('nextDay', { time: clock(at) });
  };

  async function search(e: FormEvent) {
    e.preventDefault();
    setState('loading');
    setFound(null);
    try {
      setFound(await findTrains(apiUrl, { from, to, date }));
      setState('idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="space-y-4">
      <p className="rounded-md bg-chip-demo-bg px-3 py-2 text-sm font-medium text-chip-demo">
        {t('demoNote')}
      </p>
      <form onSubmit={(e) => void search(e)} className="grid gap-3 sm:grid-cols-4">
        {(
          [
            ['from', from, setFrom],
            ['to', to, setTo],
          ] as const
        ).map(([key, value, set]) => (
          <label key={key} className="block text-sm font-medium">
            {t(key)}
            <select
              value={value}
              onChange={(e) => set(e.target.value)}
              className={field}
              data-testid={`train-${key}`}
            >
              {stations.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="block text-sm font-medium">
          {t('date')}
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={field}
            data-testid="train-date"
          />
        </label>
        <button
          type="submit"
          disabled={!from || from === to || state === 'loading'}
          className="h-11 self-end rounded-md bg-primary px-4 font-semibold text-on-primary disabled:opacity-70"
          data-testid="find-trains"
        >
          {t('find')}
        </button>
      </form>
      <div aria-live="polite">
        {state === 'failed' && <p className="text-danger">{t('failed')}</p>}
        {found && found.trains.length === 0 && <p>{t('none')}</p>}
        <ol className="m-0 list-none space-y-3 p-0">
          {found?.trains.map((x) => (
            <li
              key={x.number}
              className="rounded-lg border border-line bg-surface p-4"
              data-testid="train"
            >
              <p className="m-0 flex flex-wrap items-center gap-2">
                <span className="font-semibold">{x.name}</span>
                <span className="text-sm text-ink-muted">{x.number}</span>
                <SourceChip provenance={x.departAt.provenance} />
              </p>
              <p className="mt-1 mb-0 text-lg font-semibold tabular-nums">
                {clock(x.departAt.value ?? '')} → {arrival(x)}
              </p>
              <p className="mt-1 mb-0 text-sm">
                {dur(
                  (Date.parse(x.arriveAt.value ?? '') - Date.parse(x.departAt.value ?? '')) / 1000,
                )}
                {' · '}
                {t('stops', { count: x.stops })}
                {' · '}
                {t('platform', { n: x.from.platform.value ?? '' })}
              </p>
              <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0 text-sm">
                {x.classes.map((c) => (
                  <li key={c.code} className="rounded-md border border-line px-2 py-1">
                    <span className="font-semibold">{t(`class.${c.code}`)}</span>{' '}
                    {money(c.fare.value ?? 0)}
                    <span className="block text-xs">
                      {c.seats.value === null
                        ? t('noSeats')
                        : c.seats.value > 0
                          ? t('seats', { n: c.seats.value })
                          : t('waiting', { n: 1 - c.seats.value })}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
