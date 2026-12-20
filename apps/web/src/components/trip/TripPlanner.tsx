'use client';

import {
  alertsForTrip,
  decodePolyline,
  inBBox,
  ROAD_MODES,
  tripChange,
  TRANSIT_MODES,
  type LngLat,
  type RoadMode,
  type TransitItinerary,
  type TripChange,
  type TripTime,
} from '@scarride/geo-core';
import {
  ArrowDownUp,
  Bike,
  Car,
  CarTaxiFront,
  Footprints,
  ListOrdered,
  Plus,
  TramFront,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MapPanel, type MapHandle, type PlanSession } from '../map/MapPanel';
import { demoNow, useReplay } from '@/lib/demo/replay';
import {
  atDemoTime,
  istInputToIso,
  istNowInput,
  parkAndRide,
  planRoutes,
  planTransit,
  quoteCabs,
  reversePlace,
  TripApiError,
  type CabResult,
  type ParkRideResult,
  type RoutesResult,
  type TransitResult,
} from '@/lib/trip/api';
import { PlaceInput, type ChosenPlace } from './PlaceInput';
import type { Way } from '@/lib/trip/ways';
import { AlertList, useAlerts } from '../alerts/AlertList';
import { ShareButton } from '../share/ShareButton';
import { ChangeNote } from './ChangeNote';
import { NightNote } from './NightNote';
import { BuyTicket } from '../tickets/BuyTicket';
import { CabResults } from './CabResults';
import { CompareResults } from './CompareResults';
import { ParkRideResults } from './ParkRideResults';
import { RemindButton } from '../reminders/RemindButton';
import { firstCatch } from '@/lib/reminders/store';
import { CostTimeSlider, RouteResults } from './RouteResults';
import { TransitResults } from './TransitResults';
import { TripPreview } from './TripPreview';
import { DemoRide } from './DemoRide';
import { LiveRide } from './LiveRide';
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

/** 'all' compares every way to go; 'cab' is autos, taxis and cabs. */
type PlanMode = RoadMode | 'all' | 'cab' | 'transit';
const PLAN_MODES: PlanMode[] = ['all', ...ROAD_MODES, 'cab', 'transit'];
/** These go straight from From to To. */
const NO_STOPS: PlanMode[] = ['all', 'transit'];
const MODE_ICON: Record<PlanMode, typeof Car> = {
  car: Car,
  'two-wheeler': Bike,
  walk: Footprints,
  all: ListOrdered,
  cab: CarTaxiFront,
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

/** Every metro ride of a demo trip as one ticket; null when part of it isn't metro. */
function ticketFor(it: TransitItinerary) {
  const rides = it.legs.flatMap((l) => (l.kind === 'ride' ? [l] : []));
  const [first, last] = [rides[0], rides.at(-1)];
  if (!first || !last || rides.some((l) => l.mode !== 'metro')) return null;
  return {
    kind: 'metro' as const,
    from: { name: first.from.name, at: first.from.location },
    to: { name: last.to.name, at: last.to.location },
    ridesM: rides.map((l) => l.distanceM),
    at: it.departAt,
  };
}

/** FROM/TO planner: road routes (Phase 3), public transport (Phase 4), cabs and all of them (Phase 6). */
export function TripPlanner({
  apiUrl,
  regions,
  defaultRegionId,
  uberClientId,
}: {
  apiUrl: string;
  regions: RegionOption[];
  defaultRegionId: string;
  /** Set by the owner; without it there is no link into the Uber app. */
  uberClientId?: string | undefined;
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
  const [cabs, setCabs] = useState<CabResult | null>(null);
  const [park, setPark] = useState<ParkRideResult | null>(null);
  /** What the results answer; the form may have changed since. */
  const [asked, setAsked] = useState<{
    mode: PlanMode;
    at: number;
    time: TripTime;
    lift: boolean;
    missing: ('road' | 'transit' | 'cabs')[];
  } | null>(null);
  /** In the comparison: the way whose details are open. */
  const [way, setWay] = useState<Way | null>(null);
  const details = useRef<HTMLDivElement>(null);
  /** The places the shown options are for; the form may have changed since. */
  const [planned, setPlanned] = useState<{ from: ChosenPlace; to: ChosenPlace } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    kind: 'preview' | 'demo-ride' | 'live-ride';
    id: string;
    opener: HTMLElement;
    n: number;
  } | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [locError, setLocError] = useState<string | null>(null);
  const [valueOfHour, setValueOfHour] = useState(300);
  const [runningCost, setRunningCost] = useState<number | null>(null);
  const [lift, setLift] = useState(false);
  /** What a demo scenario has done to the trip that was picked. */
  const [change, setChange] = useState<{ was: TransitItinerary; change: TripChange } | null>(null);

  // On a slow phone people choose before this code runs. Their choice stands, also against the
  // last one kept on the phone.
  const form = useRef<HTMLFormElement>(null);
  const early = useRef<{ city?: string | undefined; mode?: PlanMode | undefined }>({});
  useLayoutEffect(() => {
    if (!form.current) return;
    const entered = new FormData(form.current);
    const city = regions.find((r) => r.id === entered.get('city'))?.id;
    const way = PLAN_MODES.find((m) => m === entered.get('mode'));
    if (city !== defaultRegionId) early.current.city = city;
    if (way) setMode(way);
  }, [regions, defaultRegionId]);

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
    if (early.current.city) setRegionId(early.current.city);
    // "Plan again" on the Saved trips page fills in the form.
    try {
      const again = JSON.parse(sessionStorage.getItem(PLAN_AGAIN) ?? 'null') as PlanAgain | null;
      sessionStorage.removeItem(PLAN_AGAIN);
      if (again && regions.some((r) => r.id === again.regionId)) {
        setRegionId(again.regionId);
        setFrom(again.from);
        setTo(again.to);
        setMode(again.mode ?? 'transit');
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
    clear();
    setStatus({ kind: 'idle' });
  }

  function clear() {
    setResult(null);
    setTransit(null);
    setCabs(null);
    setPark(null);
    setAsked(null);
    setWay(null);
    setPreview(null);
    setChange(null);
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

  const wanted: TripTime =
    timeType === 'now' ? { type: 'now' } : { type: timeType, at: istInputToIso(timeValue) };

  async function plan(e?: React.FormEvent) {
    e?.preventDefault();
    // While a demo scenario runs, "now" is its time, and later checks ask about the same time.
    const time = atDemoTime(wanted);
    if (!from || !to) return setStatus({ kind: 'error', code: 'missing' });
    const points = [from, ...stops.filter((s): s is ChosenPlace => !!s), to].map((p) => p.location);
    setStatus({ kind: 'loading' });
    clear();
    let s = await getSession();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!s) return setStatus({ kind: 'error', code: 'no-session' });
      const { sessionId } = s;
      const findTransit = () =>
        planTransit(apiUrl, {
          sessionId,
          from: from.location,
          to: to.location,
          time,
          modes: [...TRANSIT_MODES],
          lift,
        });
      const findRoads = (by: RoadMode, through: LngLat[]) =>
        planRoutes(apiUrl, { sessionId, stops: through, mode: by, time, avoidTolls: false, lang });
      const findCabs = (roads: RoutesResult) => {
        const r = roads.options[0];
        if (!r || r.duration.value === null) return Promise.resolve(null);
        return quoteCabs(apiUrl, {
          sessionId,
          from: from.location,
          to: to.location,
          distanceM: Math.round(r.distanceM),
          durationSec: Math.round(r.duration.value),
          at: r.leaveAt ?? (time.type === 'now' ? new Date(demoNow()).toISOString() : time.at),
        });
      };
      const at = time.type === 'now' ? demoNow() : Date.parse(time.at);
      try {
        if (mode === 'transit') {
          // Public transport goes From → To; stops on the way are for road trips.
          const res = await findTransit();
          setTransit(res);
          setSelectedId(res.itineraries[0]?.id ?? null);
          setAsked({ mode, at, time, lift, missing: [] });
        } else if (mode === 'all') {
          const direct = [from.location, to.location];
          const [roads, rides] = await Promise.allSettled([
            findRoads('car', direct),
            findTransit(),
          ]);
          // One part may fail without the other, but a map session that ended is renewed first.
          const failed = [roads, rides].flatMap((x) =>
            x.status === 'rejected' && x.reason instanceof TripApiError ? [x.reason] : [],
          );
          const again = failed.find(
            (x) => x.code === 'profile-unavailable' || x.code === 'session-expired',
          );
          if (again && attempt === 0) throw again;
          if (roads.status === 'rejected' && rides.status === 'rejected') throw roads.reason;
          const road = roads.status === 'fulfilled' ? roads.value : null;
          const transit = rides.status === 'fulfilled' ? rides.value : null;
          const [prices, parks] = await Promise.all([
            road && findCabs(road).catch(() => null),
            transit?.itineraries.length && road && time.type !== 'arrive'
              ? parkAndRide(apiUrl, {
                  sessionId,
                  from: from.location,
                  to: to.location,
                  at: new Date(at).toISOString(),
                }).catch(() => null)
              : null,
          ]);
          setPark(parks);
          setResult(road);
          setTransit(transit);
          setCabs(prices);
          setSelectedId(road?.options[0]?.id ?? transit?.itineraries[0]?.id ?? null);
          setAsked({
            mode,
            at,
            time,
            lift,
            missing: [
              ...(road ? [] : (['road'] as const)),
              ...(transit?.itineraries.length ? [] : (['transit'] as const)),
              ...(prices?.options.length ? [] : (['cabs'] as const)),
            ],
          });
        } else {
          const res = await findRoads(mode === 'cab' ? 'car' : mode, points);
          const prices = mode === 'cab' ? await findCabs(res) : null;
          setResult(res);
          setCabs(prices);
          setSelectedId(res.options[0]?.id ?? null);
          setAsked({ mode, at, time, lift, missing: [] });
        }
        setPlanned({ from, to });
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

  // A demo scenario moved on: ask again about the same trip and say what has changed.
  const replay = useReplay();
  const seen = useRef(replay);
  useEffect(() => {
    if (seen.current === replay) return;
    const same = seen.current?.scenario === replay?.scenario;
    seen.current = replay;
    if (!asked || !planned || !session) return;
    if (!same) return clear();
    let gone = false;
    void (async () => {
      const { sessionId } = session;
      const ends = { from: planned.from.location, to: planned.to.location };
      const [rides, roads] = await Promise.all([
        transit &&
          planTransit(apiUrl, {
            sessionId,
            ...ends,
            time: asked.time,
            modes: [...TRANSIT_MODES],
            lift: asked.lift,
          }).catch(() => null),
        result &&
          planRoutes(apiUrl, {
            sessionId,
            stops: [ends.from, ends.to],
            mode: asked.mode === 'all' || asked.mode === 'cab' ? 'car' : (asked.mode as RoadMode),
            time: asked.time,
            avoidTolls: false,
            lang,
          }).catch(() => null),
      ]);
      if (gone) return;
      if (roads) setResult(roads);
      if (!rides) return;
      const chosen = transit?.itineraries.find((it) => it.id === selectedId);
      const news = chosen && tripChange(change?.was ?? chosen, rides.itineraries);
      setTransit(rides);
      setPreview(null);
      setChange(chosen && news ? { was: change?.was ?? chosen, change: news } : null);
      const keep = news?.kind === 'gone' ? news.instead : news?.now;
      if (chosen) setSelectedId(keep?.id ?? rides.itineraries[0]?.id ?? null);
    })();
    return () => {
      gone = true;
    };
    // Only the scenario's clock starts this.
  }, [replay]);

  const found = useAlerts(
    apiUrl,
    regionId,
    planned ? { from: planned.from.location, to: planned.to.location } : undefined,
  );
  const picked = transit?.itineraries.find((it) => it.id === selectedId);
  const road = result?.options.find((o) => o.id === selectedId) ?? result?.options[0];
  const tripPath = picked
    ? picked.legs.flatMap((l) => decodePolyline(l.geometry.polyline, l.geometry.precision))
    : road
      ? decodePolyline(road.geometry.polyline, road.geometry.precision)
      : [];
  const allAlerts = found && found !== 'failed' ? found.alerts : [];
  const alerts =
    asked && planned
      ? alertsForTrip(allAlerts, {
          // With the straight way too, so a flooded road we went around is still mentioned.
          path: [...tripPath, planned.to.location, planned.from.location],
          // And the lines of the trip that was replaced: their alert says why.
          lines: [picked, change?.was].flatMap(
            (it) =>
              it?.legs.flatMap((l) =>
                l.kind === 'ride' ? [l.line.shortName ?? l.line.name] : [],
              ) ?? [],
          ),
          from: asked.at,
          until: picked ? Date.parse(picked.arriveAt) : asked.at + 2 * 3_600_000,
        })
      : allAlerts.filter((a) => !a.near && a.severity !== 'info');

  // Which list is on screen: the planned one, or what was opened in the comparison.
  const comparing = asked?.mode === 'all';
  const opened = comparing ? way?.kind : undefined;
  const showTransit = !!transit && (!comparing || !!opened?.startsWith('transit'));
  const showRoads = !!result && (comparing ? opened === 'car' : asked?.mode !== 'cab');
  const showCabs = !!result && !!cabs && (comparing ? opened === 'cab' : asked?.mode === 'cab');
  const roadTaken = result?.options[0];
  const parkWay = opened === 'park' ? park?.options.find((p) => p.id === way?.id) : undefined;
  const transitOnMap = !!transit && (showTransit || !result);

  // Real public transport comes from open data, so it goes on the open map only (ADR-002).
  // The demo network is our own invention and may go on either.
  const transitProfile = transit?.mode === 'demo' ? (session?.profile ?? 'O') : 'O';

  const canPreview = !!session?.mapShown && session.profile === transitProfile;
  const previewed =
    (canPreview || preview?.kind === 'live-ride') && preview?.id === selectedId
      ? transit?.itineraries.find((it) => it.id === preview.id)
      : undefined;
  const demoRiding = preview && preview.kind !== 'preview' ? previewed : undefined;

  // Draw the routes on the map of the same profile; the selected one on top.
  useEffect(() => {
    if (parkWay) {
      const { polyline, precision } = parkWay.drive.geometry;
      return map.current?.showRoutes(transitProfile, [
        { id: 'drive', points: decodePolyline(polyline, precision), selected: true },
        ...transitLines([parkWay.itinerary], parkWay.itinerary.id),
      ]);
    }
    if (transit && transitOnMap) {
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
  }, [result, transit, parkWay, transitOnMap, transitProfile, selectedId, session, demoRiding]);

  // A new map (failover or region) can't show the old profile's routes: drop them.
  useEffect(() => {
    if (result && session && session.profile !== result.profile) {
      setResult(null);
      setCabs(null);
    }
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

  const play = (kind: NonNullable<typeof preview>['kind'], id: string, opener: HTMLElement) => {
    setSelectedId(id);
    setPreview((p) => ({ kind, id, opener, n: (p?.n ?? 0) + 1 }));
  };
  const stop = () => {
    preview?.opener.focus();
    setPreview(null);
  };
  const open = (w: Way) => {
    setWay(w);
    setPreview(null);
    setSelectedId(w.kind === 'cab' ? (result?.options[0]?.id ?? null) : w.optionId);
  };
  useEffect(() => {
    if (way) details.current?.scrollIntoView({ block: 'start' });
  }, [way]);
  const Player = preview?.kind === 'demo-ride' ? DemoRide : TripPreview;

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
          ref={form}
          onSubmit={plan}
          className="space-y-3 rounded-lg border border-line bg-surface p-4 shadow-1"
          data-testid="trip-form"
          noValidate
        >
          <label className="block text-sm font-medium">
            {t('city')}
            <select
              name="city"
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
            {stops.length < MAX_STOPS && !NO_STOPS.includes(mode) && (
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
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-1 rounded-md border border-line p-1 sm:grid-cols-3">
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
            {NO_STOPS.includes(mode) && stops.some(Boolean) && (
              <p className="mt-1 text-xs text-ink-muted">{t('stopsIgnored')}</p>
            )}
            {NO_STOPS.includes(mode) && (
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
        {previewed &&
          (preview?.kind === 'live-ride' ? (
            <LiveRide
              key={preview.n}
              it={previewed}
              demo={transit?.mode === 'demo'}
              onMarker={onMarker}
              onClose={stop}
            />
          ) : (
            <Player key={preview?.n} it={previewed} onMarker={onMarker} onClose={stop} />
          ))}
      </div>
      <div className="space-y-4 lg:col-start-1 lg:row-start-2">
        <div aria-live="polite" className="space-y-3 empty:hidden">
          {change && <ChangeNote {...change} onPick={setSelectedId} />}
          <AlertList alerts={alerts} testId="trip-alerts" />
          {!!result?.avoided && (showRoads || showCabs || comparing) && (
            <p className="text-sm font-medium" data-testid="avoided">
              {t('avoided', { count: result.avoided })}
            </p>
          )}
        </div>
        {asked && <NightNote at={asked.at} />}
        {comparing && (
          <>
            <CostTimeSlider
              valueOfHour={valueOfHour}
              onValueOfHour={setValueOfHour}
              runningCost={runningCost}
              onRunningCost={setRunningCost}
              help={t('valueOfTimeHelpAll')}
            />
            <CompareResults
              found={{ road: result, transit, cabs, park }}
              missing={asked.missing}
              valueOfHour={valueOfHour}
              runningCost={runningCost}
              at={asked.at}
              openId={way?.id ?? null}
              onOpen={open}
            />
          </>
        )}
        <div ref={details} className="scroll-mt-20" />
        {showCabs && roadTaken && planned && session && (
          <CabResults
            result={cabs}
            route={roadTaken}
            apiUrl={apiUrl}
            sessionId={session.sessionId}
            cityName={regions.find((r) => r.id === cabs.cityId)?.name[lang]}
            from={{ name: planned.from.name, at: planned.from.location }}
            to={{ name: planned.to.name, at: planned.to.location }}
            // Places found through Google may not be handed to another company.
            uberClientId={
              planned.from.profile !== 'G' && planned.to.profile !== 'G' ? uberClientId : undefined
            }
          />
        )}
        {parkWay && <ParkRideResults option={parkWay} source={park?.source} />}
        {showTransit && (
          <>
            {!comparing && transit.itineraries.length > 1 && (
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
              onLiveRide={(id, opener) => play('live-ride', id, opener)}
              share={
                mayKeep && planned
                  ? (it) => (
                      <ShareButton
                        it={it}
                        from={planned.from.name}
                        to={planned.to.name}
                        demo={transit.mode === 'demo'}
                      />
                    )
                  : undefined
              }
              save={
                mayKeep && region && planned
                  ? (it) => (
                      <>
                        {asked && (
                          <RemindButton
                            trip={{
                              id: [
                                region.id,
                                planned.from.location,
                                planned.to.location,
                                it.departAt,
                                it.id,
                              ].join('|'),
                              from: planned.from.name,
                              to: planned.to.name,
                              leaveAt: it.departAt,
                              arriveAt: it.arriveAt,
                              demo: transit.mode === 'demo',
                              ...(firstCatch(it) ? { catch: firstCatch(it) } : {}),
                              ask: {
                                regionId: region.id,
                                from: planned.from.location,
                                to: planned.to.location,
                                time: asked.time,
                                modes: [...TRANSIT_MODES],
                                lift: asked.lift,
                              },
                            }}
                          />
                        )}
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
                      </>
                    )
                  : undefined
              }
              buy={
                transit.mode === 'demo' && session
                  ? (it) => {
                      const wanted = ticketFor(it);
                      return (
                        wanted && (
                          <BuyTicket
                            apiUrl={apiUrl}
                            sessionId={session.sessionId}
                            wanted={wanted}
                          />
                        )
                      );
                    }
                  : undefined
              }
              valueOfHour={valueOfHour}
            />
          </>
        )}
        {showRoads && (
          <>
            {!comparing && result.options.length > 1 && (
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
              time={asked?.time ?? wanted}
            />
          </>
        )}
      </div>
    </div>
  );
}
