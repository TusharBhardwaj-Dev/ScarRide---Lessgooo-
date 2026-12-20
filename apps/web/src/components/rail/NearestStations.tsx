'use client';

import { nearestStations, type LngLat, type RailStation } from '@scarride/geo-core';
import { LocateFixed } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { byState } from '@/lib/cities';
import { railStations, type RailStations } from '@/lib/trip/api';
import type { RegionOption } from '../trip/TripPlanner';
import { useDistance } from '../trip/TransitResults';

/** Railway stations near the rider. The position is compared here, on the phone, and not sent. */
export function NearestStations({
  apiUrl,
  regions,
  defaultRegionId,
}: {
  apiUrl: string;
  regions: RegionOption[];
  defaultRegionId: string;
}) {
  const t = useTranslations('trains');
  const trip = useTranslations('trip');
  const f = useFormatter();
  const dist = useDistance();
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const [regionId, setRegionId] = useState(defaultRegionId);
  const [data, setData] = useState<RailStations | 'loading' | 'failed'>('loading');
  const [at, setAt] = useState<LngLat | null>(null);
  const [problem, setProblem] = useState(false);
  const [filter, setFilter] = useState('');
  const region = regions.find((r) => r.id === regionId);

  useEffect(() => {
    let gone = false;
    setData('loading');
    railStations(apiUrl, regionId).then(
      (d) => !gone && setData(d),
      () => !gone && setData('failed'),
    );
    return () => {
      gone = true;
    };
  }, [apiUrl, regionId]);

  const shown = useMemo(() => {
    if (typeof data === 'string' || !region) return [];
    const typed = filter.trim();
    const q = typed.toLowerCase();
    const match = (s: RailStation) =>
      !q ||
      s.name.en.toLowerCase().includes(q) ||
      !!s.name.hi?.includes(typed) ||
      s.code?.toLowerCase() === q;
    return nearestStations(at ?? region.center, data.stations.filter(match), q ? 8 : 5);
  }, [data, region, at, filter]);

  function locate() {
    setProblem(false);
    if (!('geolocation' in navigator)) return setProblem(true);
    navigator.geolocation.getCurrentPosition(
      (p) => setAt([p.coords.longitude, p.coords.latitude]),
      () => setProblem(true),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="space-y-3" data-testid="rail-stations">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          {trip('city')}
          <select
            value={regionId}
            onChange={(e) => {
              setRegionId(e.target.value);
              setAt(null);
            }}
            className="mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3"
            data-testid="rail-region"
          >
            {byState(regions).map(([state, cities]) => (
              <optgroup key={state} label={cities[0]?.state[lang] ?? state}>
                {cities.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name[lang]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          {t('filter')}
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3"
            data-testid="rail-filter"
          />
        </label>
      </div>
      <button
        type="button"
        onClick={locate}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
        data-testid="rail-locate"
      >
        <LocateFixed aria-hidden size={16} />
        {t('useLocation')}
      </button>
      {problem && (
        <p role="alert" className="text-danger">
          {t('noLocation')}
        </p>
      )}
      <div aria-live="polite">
        {data === 'loading' && <p>{t('loading')}</p>}
        {data === 'failed' && <p>{t('failed')}</p>}
        {typeof data !== 'string' && region && (
          <>
            <p className="text-sm">
              {at ? t('fromYou') : t('fromCentre', { city: region.name[lang] })}
            </p>
            {shown.length === 0 && <p>{t('noMatch')}</p>}
            <ol className="m-0 list-none space-y-2 p-0">
              {shown.map((s) => (
                <li
                  key={s.id}
                  className="flex items-baseline justify-between gap-3 rounded-md border border-line px-3 py-2"
                  data-testid="rail-station"
                >
                  <span>
                    <span className="font-medium">{(lang === 'hi' && s.name.hi) || s.name.en}</span>
                    {s.code && <span className="ml-2 text-sm text-ink-muted">{s.code}</span>}
                    {s.halt && <span className="ml-2 text-sm text-ink-muted">{t('halt')}</span>}
                  </span>
                  <span className="text-sm whitespace-nowrap tabular-nums">{dist(s.meters)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-ink-muted">
              {t('stationsNote', {
                source: data.source,
                date: f.dateTime(new Date(data.asOf), { dateStyle: 'medium' }),
              })}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
