'use client';

import {
  decodePolyline,
  inBBox,
  ROAD_MODES,
  TRANSIT_MODES,
  type LngLat,
  type RoadMode,
  type TransitItinerary,
  type TripTime,
} from '@scarride/geo-core';
import { ArrowDownUp, Bike, Car, Footprints, Plus, TramFront, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPanel, type MapHandle, type PlanSession } from '../map/MapPanel';
import {
  istInputToIso,
  istNowInput,
  planRoutes,
  planTransit,
  reversePlace,
  TripApiError,
  type RoutesResult,
  type TransitResult,
} from '@/lib/trip/api';
import { PlaceInput, type ChosenPlace } from './PlaceInput';
import { CostTimeSlider, RouteResults } from './RouteResults';
import { TransitResults } from './TransitResults';
import { TripPreview } from './TripPreview';
import { DemoRide } from './DemoRide';
import { SavedTripsLink } from '../saved/SavedTripsLink';
import { SaveTripButton } from '../saved/SaveTripButton';
import { PLAN_AGAIN, type PlanAgain } from '@/lib/saved/store';
import { byState } from '@/lib/cities';

export interface RegionOption {
  id: string;
  name: { en: string; hi: string };
  /** State or union territory; the list is grouped by it. */
  state: { en: string; hi: string };
  center: LngLat;
  bbox: [number, number, number, number];
}

type PlanMode = RoadMode | 'transit';
const PLAN_MODES: PlanMode[] = [...ROAD_MODES, 'transit'];
const MODE_ICON: Record<PlanMode, typeof Car> = {
  car: Car,
  'two-wheeler': Bike,
  walk: Footprints,
  transit: TramFront,
};

/** Map lines for transit options: the selected one leg by leg in line colours, walks dotted. */
function transitLines(its: TransitItinerary[], selectedId: string | null) {
  return its.flatMap((it) => {
    const legs = it.legs.map((l, i) => ({
      id: `${it.id}-${i}`,
      points: decodePolyline(l.geometry.polyline, l.geometry.precision),
      selected: it.id === selectedId,
      dashed: l.kind === 'walk',
      ...(l.kind === 'ride' && l.line.color ? { color: l.line.color } : {}),
    }));
    return it.id === selectedId ? legs : legs.filter((l) => !l.dashed);
  });
}
/** A demo ride can leave the planned trip, so the rest of its made-up lines is drawn too. */
const wholeLines = (it: TransitItinerary) =>
  it.legs.flatMap((l, i) =>
    l.kind === 'ride' && l.demoLine
      ? [
          {
            id: `${it.id}-line-${i}`,
            points: l.demoLine.stops.map((s) => s.location),
            selected: false,
          },
        ]
      : [],
  );
const MAX_STOPS = 3;
const PREFS_KEY = 'sr-trip-prefs';

type Status = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; code: string };

/** FROM/TO planner: road routes (Phase 3) and public transport (Phase 4). */
export function TripPlanner({
  apiUrl,
  regions,
  defaultRegionId,
}: {
  apiUrl: string;
  regions: RegionOption[];
  defaultRegionId: string;
}) {
  const t = useTranslations('trip');
  const locale = useLocale();
  const lang = locale === 'hi' ? 'hi' : 'en';
  const map = useRef<MapHandle>(null);

  const [regionId, setRegionId] = useState(defaultRegionId);
  const region = regions.find((r) => r.id === regionId) ?? regions[0];
  const [session, setSession] = useState<PlanSession | null>(null);
  const [from, setFrom] = useState<ChosenPlace | null>(null);
  const [to, setTo] = useState<ChosenPlace | null>(null);
  const [stops, setStops] = useState<(ChosenPlace | null)[]>([]);
  const [mode, setMode] = useState<PlanMode>('car');
  const [timeType, setTimeType] = useState<TripTime['type']>('now');
  const [timeValue, setTimeValue] = useState(() => istNowInput(30));
  const [result, setResult] = useState<RoutesResult | null>(null);
  const [transit, setTransit] = useState<TransitResult | null>(null);
  /** The places the shown options are for; the form may have changed since. */
  const [planned, setPlanned] = useState<{ from: ChosenPlace; to: ChosenPlace } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    kind: 'preview' | 'demo-ride';
    id: string;
    opener: HTMLElement;
    n: number;
  } | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [locError, setLocError] = useState<string | null>(null);
  const [valueOfHour, setValueOfHour] = useState(300);
  const [runningCost, setRunningCost] = useState<number | null>(null);
  const [lift, setLift] = useState(false);

  // Device-only preferences (no personal data leaves the browser).
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as {
        region?: string;
        valueOfHour?: number;
        runningCost?: number | null;
        lift?: boolean;
      };
      if (p.region && regions.some((r) => r.id === p.region)) setRegionId(p.region);
      if (typeof p.valueOfHour === 'number') setValueOfHour(p.valueOfHour);
      if (p.runningCost !== undefined) setRunningCost(p.runningCost);
      setLift(p.lift === true);
    } catch {
      /* ignore broken prefs */
    }
    // "Plan again" on the Saved trips page fills in the form.
    try {
      const again = JSON.parse(sessionStorage.getItem(PLAN_AGAIN) ?? 'null') as PlanAgain | null;
      sessionStorage.removeItem(PLAN_AGAIN);
      if (again && regions.some((r) => r.id === again.regionId)) {
        setRegionId(again.regionId);
        setFrom(again.from);
        setTo(again.to);
        setMode('transit');
        if (again.lift) setLift(true);
      }
    } catch {
      /* start with an empty form */
    }
  }, [regions]);
  useEffect(() => {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ region: regionId, valueOfHour, runningCost, lift }),
    );
  }, [regionId, valueOfHour, runningCost, lift]);

  const getSession = useCallback(async () => (await map.current?.ensureSession()) ?? null, []);
  const onSessionError = useCallback((code: string) => {
    if (code === 'profile-unavailable') void map.current?.failover();
    else if (code === 'session-expired') void map.current?.renew();
  }, []);

  function changeRegion(id: string) {
    setRegionId(id);
    setFrom(null);
    setTo(null);
    setStops([]);
    setResult(null);
    setTransit(null);
    setStatus({ kind: 'idle' });
  }

  function locate() {
    setLocError(null);
    if (!('geolocation' in navigator)) return setLocError(t('locationUnsupported'));
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const at: LngLat = [pos.coords.longitude, pos.coords.latitude];
        if (region && !inBBox(at, region.bbox))
          return setLocError(t('locationOutside', { region: region.name[lang] }));
        let name = t('myLocation');
        const s = await getSession();
        if (s) {
          const r = await reversePlace(apiUrl, { sessionId: s.sessionId, at, lang }).catch(
            () => null,
          );
          if (r?.place?.name) name = t('nearPlace', { place: r.place.name });
        }
        setFrom({ id: 'me', name, location: at, ...(s ? { profile: s.profile } : {}) });
      },
      (err) =>
        setLocError(err.code === err.PERMISSION_DENIED ? t('locationDenied') : t('locationFailed')),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  const time: TripTime =
    timeType === 'now' ? { type: 'now' } : { type: timeType, at: istInputToIso(timeValue) };

  async function plan(e?: React.FormEvent) {
    e?.preventDefault();
    if (!from || !to) return setStatus({ kind: 'error', code: 'missing' });
    const points = [from, ...stops.filter((s): s is ChosenPlace => !!s), to].map((p) => p.location);
    setStatus({ kind: 'loading' });
    setResult(null);
    setTransit(null);
    setPreview(null);
    let s = await getSession();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!s) return setStatus({ kind: 'error', code: 'no-session' });
      try {
        if (mode === 'transit') {
          // Public transport goes From → To; stops on the way are for road trips.
          const res = await planTransit(apiUrl, {
            sessionId: s.sessionId,
            from: from.location,
            to: to.location,
            time,
            modes: [...TRANSIT_MODES],
            lift,
          });
          setTransit(res);
          setPlanned({ from, to });
          setSelectedId(res.itineraries[0]?.id ?? null);
          setStatus({ kind: 'idle' });
          return;
        }
        const res = await planRoutes(apiUrl, {
          sessionId: s.sessionId,
          stops: points,
          mode,
          time,
          avoidTolls: false,
          lang,
        });
        setResult(res);
        const first = res.options[0]?.id ?? null;
        setSelectedId(first);
        setStatus({ kind: 'idle' });
        return;
      } catch (err) {
        const raw = err instanceof TripApiError ? err.code : 'error';
        const code = mode === 'transit' && raw === 'provider-down' ? 'transit-down' : raw;
        // The profile can't serve (e.g. Google over budget): switch maps, then plan again.
        if (code === 'profile-unavailable' && attempt === 0) {
          s = (await map.current?.failover()) ?? null;
          continue;
        }
        if (code === 'session-expired' && attempt === 0) {
          s = (await map.current?.renew()) ?? null;
          continue;
        }
        return setStatus({ kind: 'error', code });
      }
    }
  }

  // Real public transport comes from open data, so it goes on the open map only (ADR-002).
  // The demo network is our own invention and may go on either.
  const transitProfile = transit?.mode === 'demo' ? (session?.profile ?? 'O') : 'O';

  const canPreview = !!session?.mapShown && session.profile === transitProfile;
  const previewed =
    canPreview && preview?.id === selectedId
      ? transit?.itineraries.find((it) => it.id === preview.id)
      : undefined;
  const demoRiding = preview?.kind === 'demo-ride' ? previewed : undefined;

  // Draw the routes on the map of the same profile; the selected one on top.
  useEffect(() => {
    if (transit) {
      return map.current?.showRoutes(transitProfile, [
        ...transitLines(transit.itineraries, selectedId),
        ...(demoRiding ? wholeLines(demoRiding) : []),
      ]);
    }
    if (!result) return map.current?.showRoutes(session?.profile ?? 'O', []);
    map.current?.showRoutes(
      result.profile,
      result.options.map((o) => ({
        id: o.id,
        points: decodePolyline(o.geometry.polyline, o.geometry.precision),
        selected: o.id === selectedId,
      })),
    );
  }, [result, transit, transitProfile, selectedId, session, demoRiding]);

  // A new map (failover or region) can't show the old profile's routes: drop them.
  useEffect(() => {
    if (result && session && session.profile !== result.profile) setResult(null);
    if (transit?.itineraries.length && session && session.profile !== transitProfile)
      setTransit(null);
  }, [session, result, transit, transitProfile]);

  // Places from Google may not be kept on the phone, so a real trip with one can't be saved.
  const mayKeep =
    transit?.mode === 'demo' || (planned?.from.profile !== 'G' && planned?.to.profile !== 'G');

  const onMarker = useCallback(
    (el: HTMLElement, at: LngLat | null) => map.current?.showMarker(transitProfile, el, at),
    [transitProfile],
  );

  const play = (kind: 'preview' | 'demo-ride', id: string, opener: HTMLElement) => {
    setSelectedId(id);
    setPreview((p) => ({ kind, id, opener, n: (p?.n ?? 0) + 1 }));
  };
  const stop = () => {
    preview?.opener.focus();
    setPreview(null);
  };
  const Player = demoRiding ? DemoRide : TripPreview;

  const near = region?.center;
  const errorText =
    status.kind === 'error'
      ? ((
          {
            missing: t('errMissing'),
            'outside-region': t('errOutside', { region: region?.name[lang] ?? '' }),
            'no-route': t('errNoRoute'),
            'provider-down': t('errDown'),
            network: t('errNetwork'),
            'rate-limited': t('errRateLimited'),
            'no-session': t('errNoSession'),
            'transit-down': t('errTransitDown'),
          } as Record<string, string>
        )[status.code] ?? t('errGeneric'))
      : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(340px,420px)_1fr] lg:grid-rows-[auto_1fr] lg:items-start">
      <div className="lg:col-start-1 lg:row-start-1">
        <form
          onSubmit={plan}
          className="space-y-3 rounded-lg border border-line bg-surface p-4 shadow-1"
          data-testid="trip-form"
          noValidate
        >
          <label className="block text-sm font-medium">
            {t('city')}
            <select
              value={regionId}
              onChange={(e) => changeRegion(e.target.value)}
              className="mt-1 block h-11 w-full rounded-md border border-line bg-bg px-3"
              data-testid="region-select"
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

          <PlaceInput
            label={t('from')}
            placeholder={t('fromPlaceholder')}
            value={from}
            onChange={setFrom}
            apiUrl={apiUrl}
            getSession={getSession}
            near={near}
            lang={lang}
            onLocate={locate}
            onSessionError={onSessionError}
            testId="from-input"
          />
          {locError && (
            <p role="alert" className="text-sm text-danger">
              {locError}
            </p>
          )}
          {stops.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <PlaceInput
                  label={t('stop', { n: i + 1 })}
                  placeholder={t('stopPlaceholder')}
                  value={s}
                  onChange={(p) => setStops((all) => all.map((x, j) => (j === i ? p : x)))}
                  apiUrl={apiUrl}
                  getSession={getSession}
                  near={near}
                  lang={lang}
                  onSessionError={onSessionError}
                  testId={`stop-input-${i}`}
                />
              </div>
              <button
                type="button"
                onClick={() => setStops((all) => all.filter((_, j) => j !== i))}
                className="mb-1 grid size-9 place-items-center rounded text-ink-muted hover:bg-surface-2"
                aria-label={t('removeStop', { n: i + 1 })}
              >
                <Trash2 aria-hidden size={16} />
              </button>
            </div>
          ))}
          <PlaceInput
            label={t('to')}
            placeholder={t('toPlaceholder')}
            value={to}
            onChange={setTo}
            apiUrl={apiUrl}
            getSession={getSession}
            near={near}
            lang={lang}
            onSessionError={onSessionError}
            testId="to-input"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setFrom(to);
                setTo(from);
                setStops((s) => [...s].reverse());
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-surface-2"
              data-testid="swap"
            >
              <ArrowDownUp aria-hidden size={15} />
              {t('swap')}
            </button>
            {stops.length < MAX_STOPS && mode !== 'transit' && (
              <button
                type="button"
                onClick={() => setStops((s) => [...s, null])}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm hover:bg-surface-2"
              >
                <Plus aria-hidden size={15} />
                {t('addStop')}
              </button>
            )}
          </div>

          <fieldset>
            <legend className="mb-1 text-sm font-medium">{t('travelBy')}</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-1 rounded-md border border-line p-1 sm:grid-cols-4">
              {PLAN_MODES.map((m) => {
                const Icon = MODE_ICON[m];
                return (
                  <label
                    key={m}
                    data-testid={`mode-${m}`}
                    className={`flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${mode === m ? 'bg-primary text-on-primary' : 'hover:bg-surface-2'}`}
                  >
                    <input
                      type="radio"
                      name="mode"
                      value={m}
                      checked={mode === m}
                      onChange={() => setMode(m)}
                      className="sr-only"
                    />
                    <Icon aria-hidden size={16} />
                    {t(`mode.${m}`)}
                  </label>
                );
              })}
            </div>
            {mode === 'transit' && stops.some(Boolean) && (
              <p className="mt-1 text-xs text-ink-muted">{t('stopsIgnored')}</p>
            )}
            {mode === 'transit' && (
              <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={lift}
                  onChange={(e) => setLift(e.target.checked)}
                  className="mt-0.5 size-5 shrink-0"
                  data-testid="need-lift"
                />
                <span>
                  <span className="block font-medium">{t('needLift')}</span>
                  <span className="block text-ink-muted">{t('needLiftHelp')}</span>
                </span>
              </label>
            )}
          </fieldset>

          <fieldset className="flex min-w-0 flex-wrap items-end gap-2">
            <legend className="mb-1 text-sm font-medium">{t('when')}</legend>
            <select
              value={timeType}
              onChange={(e) => setTimeType(e.target.value as TripTime['type'])}
              className="h-10 rounded-md border border-line bg-bg px-2 text-sm"
              aria-label={t('when')}
              data-testid="time-type"
            >
              <option value="now">{t('leaveNow')}</option>
              <option value="depart">{t('departAt')}</option>
              <option value="arrive">{t('arriveBy')}</option>
            </select>
            {timeType !== 'now' && (
              <input
                type="datetime-local"
                value={timeValue}
                onChange={(e) => setTimeValue(e.target.value)}
                className="h-10 max-w-full min-w-0 rounded-md border border-line bg-bg px-2 text-sm"
                aria-label={t('timeIst')}
                data-testid="time-value"
              />
            )}
            {timeType !== 'now' && (
              <span className="w-full text-xs text-ink-muted">{t('istNote')}</span>
            )}
          </fieldset>

          <button
            type="submit"
            disabled={status.kind === 'loading'}
            className="h-11 w-full rounded-md bg-primary font-semibold text-on-primary disabled:opacity-70"
            data-testid="find-routes"
          >
            {status.kind === 'loading' ? t('finding') : t('findRoutes')}
          </button>
          <p className="min-h-5 text-sm" aria-live="polite" data-testid="planner-status">
            {errorText && <span className="text-danger">{errorText}</span>}
          </p>
          <SavedTripsLink />
        </form>
      </div>
      {/* Phones: form, map, results. Desktop: form and results on the left, map on the right. */}
      <div className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <MapPanel ref={map} apiUrl={apiUrl} regionId={regionId} onSession={setSession} />
        {previewed && <Player key={preview?.n} it={previewed} onMarker={onMarker} onClose={stop} />}
      </div>
      <div className="space-y-4 lg:col-start-1 lg:row-start-2">
        {transit && (
          <>
            {transit.itineraries.length > 1 && (
              <CostTimeSlider
                valueOfHour={valueOfHour}
                onValueOfHour={setValueOfHour}
                runningCost={null}
                help={t('valueOfTimeHelpTransit')}
              />
            )}
            <TransitResults
              result={transit}
              regionName={region?.name[lang] ?? ''}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setPreview(null);
              }}
              onPlay={canPreview ? (id, opener) => play('preview', id, opener) : undefined}
              onDemoRide={canPreview ? (id, opener) => play('demo-ride', id, opener) : undefined}
              save={
                mayKeep && region && planned
                  ? (it) => (
                      <SaveTripButton
                        apiUrl={apiUrl}
                        trip={{
                          regionId: region.id,
                          regionName: region.name,
                          mode: transit.mode === 'demo' ? 'demo' : 'live',
                          ...planned,
                          it,
                          sources: transit.sources,
                          tickets: transit.tickets,
                        }}
                      />
                    )
                  : undefined
              }
              valueOfHour={valueOfHour}
            />
          </>
        )}
        {result && (
          <>
            {result.options.length > 1 && (
              <CostTimeSlider
                valueOfHour={valueOfHour}
                onValueOfHour={setValueOfHour}
                runningCost={runningCost}
                onRunningCost={setRunningCost}
              />
            )}
            {session && !session.mapShown && (
              <p className="text-sm text-ink-muted">{t('listOnly')}</p>
            )}
            <RouteResults
              result={result}
              selectedId={selectedId}
              onSelect={setSelectedId}
              valueOfHour={valueOfHour}
              runningCost={runningCost}
              time={time}
            />
          </>
        )}
      </div>
    </div>
  );
}
