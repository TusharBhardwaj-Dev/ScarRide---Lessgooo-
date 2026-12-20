'use client';

import type { LngLat } from '@scarride/geo-core';
import { LocateFixed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { byState } from '@/lib/cities';
import { reportHazard, TripApiError, type HazardKind } from '@/lib/trip/api';
import type { RegionOption } from '../trip/TripPlanner';
import { AlertList, AlertsChecked, useAlerts } from './AlertList';

const KINDS: HazardKind[] = ['waterlogging', 'closure', 'crowd'];

/** A city's alerts, and a way to report water, a closure or a crowd (R6, R13). */
export function AlertsPage({
  apiUrl,
  regions,
  defaultRegionId,
}: {
  apiUrl: string;
  regions: RegionOption[];
  defaultRegionId: string;
}) {
  const t = useTranslations('alerts');
  const trip = useTranslations('trip');
  const lang = useLocale() === 'hi' ? 'hi' : 'en';
  const [regionId, setRegionId] = useState(defaultRegionId);
  const [kind, setKind] = useState<HazardKind>('waterlogging');
  const [at, setAt] = useState<LngLat | null>(null);
  const [state, setState] = useState<
    '' | 'sending' | 'sent' | 'no-place' | 'outside' | 'too-many' | 'failed'
  >('');
  const found = useAlerts(apiUrl, regionId);

  function locate() {
    setState('');
    if (!('geolocation' in navigator)) return setState('no-place');
    navigator.geolocation.getCurrentPosition(
      (p) => setAt([p.coords.longitude, p.coords.latitude]),
      () => setState('no-place'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!at) return setState('no-place');
    setState('sending');
    try {
      await reportHazard(apiUrl, { region: regionId, kind, at });
      setState('sent');
      setAt(null);
    } catch (err) {
      const code = err instanceof TripApiError ? err.code : '';
      setState(
        code === 'outside-region' ? 'outside' : code === 'rate-limited' ? 'too-many' : 'failed',
      );
    }
  }

  return (
    <div className="space-y-4">
      <label className="block max-w-sm text-sm font-medium">
        {trip('city')}
        <select
          value={regionId}
          onChange={(e) => setRegionId(e.target.value)}
          className="mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3"
          data-testid="alerts-region"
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
      <div aria-live="polite" className="space-y-3">
        {found === null && <p>{t('loading')}</p>}
        {found === 'failed' && <p className="text-danger">{t('loadFailed')}</p>}
        {found && found !== 'failed' && (
          <>
            {found.alerts.length === 0 && <p data-testid="no-alerts">{t('none')}</p>}
            <AlertList alerts={found.alerts} />
            <AlertsChecked found={found} />
          </>
        )}
      </div>

      <section className="space-y-3">
        <h2>{t('reportTitle')}</h2>
        <p>{t('reportIntro')}</p>
        <form onSubmit={(e) => void send(e)} className="space-y-3" data-testid="hazard-form">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-sm font-medium">{t('what')}</legend>
            {KINDS.map((k) => (
              <label
                key={k}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${kind === k ? 'border-link ring-2 ring-link' : 'border-line'}`}
              >
                <input
                  type="radio"
                  name="hazard"
                  checked={kind === k}
                  onChange={() => setKind(k)}
                />
                {t(`hazard.${k}`)}
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            onClick={locate}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-surface-2"
            data-testid="hazard-here"
          >
            <LocateFixed aria-hidden size={16} />
            {at ? t('placeSet') : t('useHere')}
          </button>
          <p className="text-sm text-ink-muted">{t('privacy')}</p>
          <button
            type="submit"
            disabled={state === 'sending'}
            className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-70"
            data-testid="hazard-send"
          >
            {t('send')}
          </button>
          <p role="status" className="font-medium empty:hidden" data-testid="hazard-state">
            {state && state !== 'sending' && t(`state.${state}`)}
          </p>
        </form>
      </section>
    </div>
  );
}
