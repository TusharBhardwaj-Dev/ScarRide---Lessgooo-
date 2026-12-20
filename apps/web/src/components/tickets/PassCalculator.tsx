'use client';

import type { Passes } from '@scarride/config';
import { passAdvice } from '@scarride/geo-core';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useMoney } from '../trip/TransitResults';

const field = 'mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3';

/** "Is a pass worth it?" (R11). The rider gives their own fare; nothing leaves the page. */
export function PassCalculator({
  data,
  cities,
}: {
  data: Passes;
  cities: { id: string; name: { en: string; hi: string } }[];
}) {
  const t = useTranslations('passes');
  const f = useFormatter();
  const money = useMoney();
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const [city, setCity] = useState(cities[0]?.id ?? '');
  const [fare, setFare] = useState('');
  const [trips, setTrips] = useState('10');
  const passes = useMemo(() => data.passes.filter((p) => p.regions.includes(city)), [data, city]);
  const others = data.others.filter((o) => o.regions.includes(city));
  const [rupees, perWeek] = [Number(fare), Number(trips)];
  const result =
    rupees > 0 && perWeek > 0 ? passAdvice(passes, { fare: rupees, tripsPerWeek: perWeek }) : null;
  const best = result?.advice[0];
  const name = (id: string) => passes.find((p) => p.id === id)?.name[lang] ?? id;

  return (
    <div className="space-y-4" data-testid="pass-calculator">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          {t('city')}
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className={field}
            data-testid="pass-city"
          >
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name[lang]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          {t('fare')}
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={1000}
            value={fare}
            onChange={(e) => setFare(e.target.value)}
            className={field}
            data-testid="pass-fare"
          />
        </label>
        <label className="block text-sm font-medium">
          {t('trips')}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={trips}
            onChange={(e) => setTrips(e.target.value)}
            className={field}
            data-testid="pass-trips"
          />
        </label>
      </div>
      <div aria-live="polite">
        {!result ? (
          <p>{t('fill')}</p>
        ) : (
          <p className="text-base font-semibold" data-testid="pass-answer">
            {best && best.saves > 0
              ? t('buy', { pass: name(best.id), saves: money(best.saves) })
              : t('dontBuy', { amount: money(result.perTrip) })}
          </p>
        )}
      </div>
      <ul className="m-0 list-none space-y-2 p-0">
        {passes.map((p) => {
          const a = result?.advice.find((x) => x.id === p.id);
          return (
            <li key={p.id} className="rounded-md border border-line px-3 py-2 text-sm">
              <span className="font-semibold">{p.name[lang]}</span>: {money(p.price)},{' '}
              {t('days', { count: p.days })}
              {a && (
                <span className="block">
                  {t('from', { count: a.fromTrips })}{' '}
                  {t('fourWeeks', { pass: money(a.cost), trips: money(result?.perTrip ?? 0) })}
                </span>
              )}
              <span className="block text-xs text-ink-muted">
                <a href={p.source.url} target="_blank" rel="noopener noreferrer">
                  {p.source.title}
                </a>
                {p.source.official ? '' : ` (${t('news')})`}
                {', '}
                {t('checked', {
                  date: f.dateTime(new Date(p.source.checkedOn), { dateStyle: 'medium' }),
                })}
              </span>
            </li>
          );
        })}
      </ul>
      {others.map((o) => (
        <p key={o.text.en} className="text-sm">
          {o.text[lang]}
        </p>
      ))}
      <p className="text-sm text-ink-muted">{t('note')}</p>
    </div>
  );
}
