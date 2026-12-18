'use client';

import {
  RIDE_MARKS,
  trimRide,
  type RideEvent,
  type RideLog,
  type RideMark,
} from '@scarride/geo-core';
import { Check, Circle, Download, Square, Trash2, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { savePageOffline } from '@/lib/ride/offline';
import { deleteRide, listRides, saveRide } from '@/lib/ride/store';

/** First outing (docs/field-test/outing-1.md): one loop through all three change stations. */
const RIDES = ['1', '2', '3', 'other'] as const;
type Ride = (typeof RIDES)[number];

type CheckState = 'unknown' | 'checking' | 'yes' | 'no';
const CHECKS = ['gps', 'offline', 'screen', 'voiceEn', 'voiceHi', 'vibration'] as const;
type CheckId = (typeof CHECKS)[number];
const allChecks = (s: CheckState) =>
  Object.fromEntries(CHECKS.map((c) => [c, s])) as Record<CheckId, CheckState>;

const SAVE_EVERY_MS = 5_000;
/** No new position for this long counts as weak GPS on the screen. */
const STALE_SEC = 15;

const buttonClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold';

async function keepScreenOn(): Promise<WakeLockSentinel | null> {
  try {
    return (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    return null;
  }
}

function currentPosition() {
  return new Promise<GeolocationPosition | null>((resolve) =>
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      enableHighAccuracy: true,
      timeout: 20_000,
      maximumAge: 0,
    }),
  );
}

/** The phone loads its voices late, so an empty first answer is asked again. */
async function phoneVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return [];
  for (let i = 0; i < 10; i++) {
    const v = speechSynthesis.getVoices();
    if (v.length) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
  return [];
}

async function batteryPercent(): Promise<number | null> {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number }> };
  try {
    const b = await nav.getBattery?.();
    return b ? Math.round(b.level * 100) : null;
  } catch {
    return null;
  }
}

export function RideRecorder() {
  const t = useTranslations('testRide');
  const f = useFormatter();
  const [checks, setChecks] = useState(() => allChecks('unknown'));
  const [ride, setRide] = useState<Ride>('1');
  const [saved, setSaved] = useState<RideLog[]>([]);
  const [storageFailed, setStorageFailed] = useState(false);
  const [view, setView] = useState<{ points: number; accuracyM: number | null; t: number } | null>(
    null,
  );
  const [gpsLost, setGpsLost] = useState(false);
  const [lastMark, setLastMark] = useState<RideMark | null>(null);
  const [now, setNow] = useState(0);
  const log = useRef<RideLog | null>(null);
  const watch = useRef<number | null>(null);
  const lock = useRef<WakeLockSentinel | null>(null);
  const recording = view !== null;

  const refresh = useCallback(() => {
    listRides().then(setSaved, () => setStorageFailed(true));
  }, []);
  useEffect(refresh, [refresh]);

  const persist = useCallback(async () => {
    if (!log.current) return;
    try {
      await saveRide(log.current);
    } catch {
      setStorageFailed(true);
    }
  }, []);

  const addEvent = useCallback(
    (kind: RideEvent['kind'], note?: string) => {
      log.current?.events.push({ t: Date.now(), kind, ...(note ? { note } : {}) });
      void persist();
    },
    [persist],
  );

  // While recording: save often, tick the clock, and note every time the screen went off.
  useEffect(() => {
    if (!recording) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const save = setInterval(() => void persist(), SAVE_EVERY_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') return addEvent('screen-off');
      addEvent('screen-on');
      // The browser drops the screen lock whenever the page is hidden.
      void keepScreenOn().then((l) => {
        lock.current = l;
      });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(tick);
      clearInterval(save);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [recording, persist, addEvent]);

  useEffect(
    () => () => {
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
      void lock.current?.release();
    },
    [],
  );

  async function checkPhone() {
    const set = (id: CheckId, ok: boolean) => setChecks((c) => ({ ...c, [id]: ok ? 'yes' : 'no' }));
    setChecks(allChecks('checking'));
    set('vibration', 'vibrate' in navigator && navigator.vibrate(200));
    await Promise.all([
      currentPosition().then((p) => set('gps', !!p)),
      savePageOffline().then((ok) => set('offline', ok)),
      keepScreenOn().then(async (l) => {
        set('screen', !!l);
        await l?.release();
      }),
      phoneVoices().then((v) => {
        // Only voices stored on the phone work in a train without a connection.
        const has = (lang: string) =>
          v.some((x) => x.localService && x.lang.toLowerCase().startsWith(lang));
        set('voiceEn', has('en'));
        set('voiceHi', has('hi'));
      }),
    ]);
  }

  async function begin(existing?: RideLog) {
    const started = Date.now();
    log.current = existing
      ? { ...existing, endedAt: null }
      : {
          format: 'scarride-ride/1',
          id: `ride-${started}`,
          ride,
          startedAt: started,
          endedAt: null,
          phone: {
            browser: navigator.userAgent,
            batteryAtStart: await batteryPercent(),
            ...checks,
          },
          points: [],
          events: [],
        };
    setGpsLost(false);
    setLastMark(null);
    setNow(started);
    setView({ points: log.current.points.length, accuracyM: null, t: started });
    if (existing) addEvent('resumed');
    await persist();
    lock.current = await keepScreenOn();
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        log.current?.points.push({
          t: p.timestamp,
          at: [p.coords.longitude, p.coords.latitude],
          accuracyM: Math.round(p.coords.accuracy),
          speed: p.coords.speed,
          heading: p.coords.heading,
        });
        setGpsLost(false);
        setView({
          points: log.current?.points.length ?? 0,
          accuracyM: p.coords.accuracy,
          t: Date.now(),
        });
      },
      (e) => {
        setGpsLost(true);
        addEvent('gps-error', String(e.code));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
  }

  async function stop() {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    void lock.current?.release();
    lock.current = null;
    if (log.current) {
      log.current.endedAt = Date.now();
      log.current.phone.batteryAtEnd = await batteryPercent();
    }
    await persist();
    log.current = null;
    setView(null);
    refresh();
  }

  function mark(kind: RideMark) {
    addEvent(kind);
    setLastMark(kind);
    if ('vibrate' in navigator) navigator.vibrate(60);
  }

  function download(r: RideLog) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(trimRide(r))], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `scarride-${r.ride}-${r.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function remove(r: RideLog) {
    if (!window.confirm(t('deleteConfirm'))) return;
    await deleteRide(r.id);
    refresh();
  }

  if (view) {
    const age = Math.max(0, Math.round((now - view.t) / 1000));
    const weak = gpsLost || view.accuracyM === null || age > STALE_SEC;
    return (
      <section data-testid="ride-recording" className="space-y-4">
        <div
          className={`rounded-lg border bg-surface p-4 ${weak ? 'border-danger' : 'border-line'}`}
        >
          <p className="m-0 text-lg font-semibold" role="status" data-testid="gps-status">
            {view.accuracyM === null
              ? t('gpsWaiting')
              : weak
                ? t('gpsWeak', { seconds: age })
                : t('gpsGood', { m: Math.round(view.accuracyM) })}
          </p>
          <p className="mt-1 mb-0 text-sm text-ink-muted tabular-nums" data-testid="point-count">
            {t('points', { count: view.points })}
          </p>
        </div>
        <p className="text-sm">{t('keepOpen')}</p>
        <div className="grid grid-cols-2 gap-3" role="group" aria-label={t('marksLabel')}>
          {RIDE_MARKS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => mark(m)}
              className={`${buttonClass} min-h-16 border border-line bg-surface hover:bg-surface-2`}
              data-testid={`mark-${m}`}
            >
              {t(`mark.${m}`)}
            </button>
          ))}
        </div>
        <p className="min-h-6 text-sm font-medium" aria-live="polite" data-testid="last-mark">
          {lastMark && t('marked', { mark: t(`mark.${lastMark}`) })}
        </p>
        <button
          type="button"
          onClick={() => void stop()}
          className={`${buttonClass} w-full bg-primary text-on-primary`}
          data-testid="stop-ride"
        >
          <Square aria-hidden size={16} />
          {t('stop')}
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {storageFailed && (
        <p role="alert" className="text-danger">
          {t('storageFailed')}
        </p>
      )}
      <section>
        <h2>{t('checkTitle')}</h2>
        <p>{t('checkBody')}</p>
        <ul className="list-none space-y-1 pl-0" data-testid="phone-checks">
          {CHECKS.map((c) => {
            const s = checks[c];
            const Icon = s === 'yes' ? Check : s === 'no' ? X : Circle;
            const tone =
              s === 'yes' ? 'text-chip-live' : s === 'no' ? 'text-danger' : 'text-ink-muted';
            return (
              <li key={c} className="flex items-center gap-2" data-check={c} data-state={s}>
                <Icon aria-hidden size={18} className={tone} />
                <span>
                  {t(`check.${c}`)}: {t(`state.${s}`)}
                </span>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() => void checkPhone()}
          className={`${buttonClass} mt-3 border border-line hover:bg-surface-2`}
          data-testid="check-phone"
        >
          {t('checkButton')}
        </button>
      </section>

      <section>
        <h2>{t('recordTitle')}</h2>
        <p>{t('recordBody')}</p>
        <label className="block text-sm font-medium">
          {t('rideLabel')}
          <select
            value={ride}
            onChange={(e) => setRide(e.target.value as Ride)}
            className="mt-1 block h-11 w-full rounded-md border border-line bg-surface px-3"
            data-testid="ride-select"
          >
            {RIDES.map((r) => (
              <option key={r} value={r}>
                {t(`ride.${r}`)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void begin()}
          className={`${buttonClass} mt-3 w-full bg-primary text-on-primary`}
          data-testid="start-ride"
        >
          {t('start')}
        </button>
      </section>

      <section>
        <h2>{t('savedTitle')}</h2>
        <p>{t('savedBody')}</p>
        {saved.length === 0 ? (
          <p className="text-ink-muted">{t('none')}</p>
        ) : (
          <ul className="list-none space-y-3 pl-0" data-testid="saved-rides">
            {saved.map((r) => (
              <li key={r.id} className="rounded-lg border border-line bg-surface p-3">
                <p className="m-0 font-medium">{t(`ride.${r.ride as Ride}`)}</p>
                <p className="mt-0 mb-2 text-sm text-ink-muted tabular-nums">
                  {f.dateTime(new Date(r.startedAt), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Kolkata',
                  })}{' '}
                  · {t('points', { count: r.points.length })}
                </p>
                <div className="flex flex-wrap gap-2">
                  {r.endedAt === null && (
                    <button
                      type="button"
                      onClick={() => void begin(r)}
                      className={`${buttonClass} border border-line`}
                      data-testid="resume-ride"
                    >
                      {t('resume')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => download(r)}
                    className={`${buttonClass} border border-line`}
                    data-testid="download-ride"
                  >
                    <Download aria-hidden size={16} />
                    {t('download')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(r)}
                    className={`${buttonClass} border border-line text-danger`}
                    data-testid="delete-ride"
                  >
                    <Trash2 aria-hidden size={16} />
                    {t('delete')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
