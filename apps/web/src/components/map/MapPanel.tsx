'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import { CloudOff, Download, Info, MapPinned, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { LngLat, MapFailureReason, MapProfile } from '@scarride/geo-core';
import { reportHealth, requestSession } from '@/lib/maps/api';
import {
  offlineSupported,
  packSize,
  removePack,
  savedSession,
  savePack,
} from '@/lib/maps/offline-pack';
import {
  MapLoadError,
  type BrowserMapRenderer,
  type DrawnRoute,
  type GoogleConfig,
  type MapSession,
  type OpenConfig,
} from '@/lib/maps/types';
import { readMapChoice } from '@/lib/demo/map-choice';
import { useMounted } from '../useMounted';

type State =
  | { kind: 'checking' }
  | { kind: 'preview'; session: MapSession }
  | { kind: 'loading'; session: MapSession }
  | { kind: 'ready'; session: MapSession; offline: boolean }
  | { kind: 'unavailable'; offline: boolean };

/** Resolves once the map area is on screen and the browser is idle, so the first
 * screen is ready before the map library starts (brief §3.2: map code split, first screen fast). */
function whenVisibleAndIdle(el: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const idle = () =>
      'requestIdleCallback' in window
        ? window.requestIdleCallback(() => resolve(), { timeout: 2000 })
        : setTimeout(resolve, 200);
    if (!('IntersectionObserver' in window)) return idle();
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          idle();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
  });
}

/** Data Saver on, or a low-memory phone: wait for a tap before starting any map. */
function preferTapToLoad(): boolean {
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  return !!nav.connection?.saveData || (nav.deviceMemory !== undefined && nav.deviceMemory <= 2);
}

async function createRenderer(session: MapSession): Promise<BrowserMapRenderer> {
  if (session.profile === 'O') {
    const { OpenMapRenderer } = await import('@/lib/maps/open-renderer');
    return new OpenMapRenderer(session.config as OpenConfig);
  }
  if (session.profile === 'G') {
    const { GoogleMapRenderer } = await import('@/lib/maps/google-renderer');
    return new GoogleMapRenderer(session.config as GoogleConfig);
  }
  throw new MapLoadError('unknown', `profile ${session.profile} has no renderer`);
}

/**
 * The map, with failover (ADR-002 §5): if a profile fails in this browser, it is
 * reported and the next profile is requested; if none works, the page keeps
 * working without a map. A paid map shows a preview until the visitor taps.
 */
/** What the trip planner needs from the map: a session to search and route with. */
export interface PlanSession {
  sessionId: string;
  profile: MapProfile;
  region: MapSession['region'];
  /** False when the map could not be drawn here: results are shown as a list only. */
  mapShown: boolean;
}

export interface MapHandle {
  /** A session for planning; loads a paid map first if it is still a preview. */
  ensureSession(): Promise<PlanSession | null>;
  /** The API said this profile can't serve now: switch to the next one. */
  failover(): Promise<PlanSession | null>;
  /** The session expired: get a new one on the same kind of map. */
  renew(): Promise<PlanSession | null>;
  /** Draws routes; ignored unless they come from the map's own profile (ADR-002). */
  showRoutes(profile: MapProfile, routes: DrawnRoute[]): void;
  /** The trip preview's marker, under the same rule; null takes it off. */
  showMarker(profile: MapProfile, el: HTMLElement, at: LngLat | null): void;
}

export function MapPanel({
  apiUrl,
  regionId,
  onSession,
  ref,
}: {
  apiUrl: string;
  regionId?: string;
  onSession?: (s: PlanSession | null) => void;
  ref?: React.Ref<MapHandle>;
}) {
  const t = useTranslations('map');
  const format = useFormatter();
  const locale = useLocale();
  const mounted = useMounted();
  const { resolvedTheme } = useTheme();
  const theme: 'light' | 'dark' = resolvedTheme === 'dark' ? 'dark' : 'light';
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const container = useRef<HTMLDivElement>(null);
  const renderer = useRef<BrowserMapRenderer | null>(null);
  const [state, setState] = useState<State>({ kind: 'checking' });
  const [alternate, setAlternate] = useState(false);
  const [lastFailure, setLastFailure] = useState<MapFailureReason | null>(null);
  /** Bumped whenever a load is replaced or the panel goes away: stale loads are dropped
   * quietly, never reported as provider failures. */
  const generation = useRef(0);
  const plan = useRef<PlanSession | null>(null);
  const pending = useRef<((s: PlanSession | null) => void)[]>([]);
  const onSessionRef = useRef(onSession);
  onSessionRef.current = onSession;
  const stateRef = useRef(state);
  stateRef.current = state;
  const excluded = useRef<MapProfile[]>([]);
  /** Starts a map that is waiting to be scrolled into view. */
  const hurry = useRef<(() => void) | null>(null);

  const publish = useCallback((s: PlanSession | null) => {
    plan.current = s;
    onSessionRef.current?.(s);
    for (const resolve of pending.current.splice(0)) resolve(s);
  }, []);

  const mount = useCallback(
    async (session: MapSession, offline: boolean): Promise<'ok' | 'failed' | 'stale'> => {
      if (!container.current || !session.profile) return 'failed';
      const mine = ++generation.current;
      setState({ kind: 'loading', session });
      renderer.current?.destroy();
      renderer.current = null;
      if (session.profile === 'O' && session.sessionId) {
        // Open places may be listed without a map, so a search needn't wait for the drawing.
        const listOnly: PlanSession = {
          sessionId: session.sessionId,
          profile: 'O',
          region: session.region,
          mapShown: false,
        };
        plan.current = listOnly;
        for (const resolve of pending.current.splice(0)) resolve(listOnly);
      }
      // On a phone the map is below the form: a waiting search must not wait for a scroll.
      if (!pending.current.length)
        await Promise.race([
          whenVisibleAndIdle(container.current),
          new Promise<void>((resolve) => (hurry.current = resolve)),
        ]);
      if (mine !== generation.current || !container.current) return 'stale';
      try {
        if (session.profile === 'G' && readMapChoice() === 'fail')
          throw new MapLoadError('script-load', 'made to fail from the demo controls');
        const r = await createRenderer(session);
        renderer.current = r;
        await r.mount(container.current, {
          center: session.region.center,
          zoom: session.region.zoom,
          minZoom: session.region.minZoom,
          bounds: session.region.bbox,
          theme: themeRef.current,
          lang: locale,
        });
        if (mine !== generation.current) return 'stale';
        if (!offline) reportHealth(apiUrl, session.sessionId, true);
        setState({ kind: 'ready', session, offline });
        if (session.sessionId)
          publish({
            sessionId: session.sessionId,
            profile: session.profile,
            region: session.region,
            mapShown: true,
          });
        else publish(null);
        return 'ok';
      } catch (err) {
        if (mine !== generation.current) return 'stale';
        const reason = err instanceof MapLoadError ? err.reason : 'unknown';
        renderer.current?.destroy();
        renderer.current = null;
        setLastFailure(reason);
        // A failure staged for the demo must not count against the map for everyone else.
        if (!offline && readMapChoice() !== 'fail')
          reportHealth(apiUrl, session.sessionId, false, reason);
        // Our own open-map data can still be listed without a map, whatever stopped the map
        // (no WebGL, a slow phone, a failed download); Google's cannot.
        if (session.profile === 'O' && session.sessionId) {
          plan.current = {
            sessionId: session.sessionId,
            profile: 'O',
            region: session.region,
            mapShown: false,
          };
        }
        return 'failed';
      }
    },
    [apiUrl, locale],
  );

  const startOffline = useCallback(async () => {
    const saved = await savedSession();
    if (saved) {
      const result = await mount(saved, true);
      if (result !== 'failed') return;
    }
    // Only say "offline" when the browser is; otherwise the API refused or is down.
    setState({ kind: 'unavailable', offline: !navigator.onLine });
    publish(null);
  }, [mount, publish]);

  /** Opens a billed/real session, trying the next profile whenever one fails here. */
  const start = useCallback(
    async (regionId?: string) => {
      const exclude: MapProfile[] = [...excluded.current];
      plan.current = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        let session: MapSession;
        try {
          session = await requestSession(apiUrl, { region: regionId, exclude });
        } catch {
          return startOffline();
        }
        if (session.alternate) setAlternate(true);
        if (!session.profile) {
          setState({ kind: 'unavailable', offline: false });
          return publish(plan.current);
        }
        const result = await mount(session, false);
        if (result !== 'failed') return;
        exclude.push(session.profile);
        setAlternate(true);
      }
      setState({ kind: 'unavailable', offline: false });
      publish(plan.current);
    },
    [apiUrl, mount, startOffline, publish],
  );

  // First load: ask which profile would serve (a preview is never billed).
  useEffect(() => {
    if (!mounted) return;
    if (readMapChoice() === 'open') excluded.current = ['G', 'I'];
    let cancelled = false;
    (async () => {
      let preview: MapSession;
      try {
        preview = await requestSession(apiUrl, {
          preview: true,
          region: regionId,
          exclude: excluded.current,
        });
      } catch {
        if (!cancelled) await startOffline();
        return;
      }
      if (cancelled) return;
      if (preview.alternate) setAlternate(true);
      if (!preview.profile) {
        setState({ kind: 'unavailable', offline: false });
        publish(null);
      } else if (
        // Someone already typed a place: they need a session, not a tap-to-load picture.
        !pending.current.length &&
        (preview.profile === 'G' || preferTapToLoad())
      ) {
        const shown: State = { kind: 'preview', session: preview };
        // Set at once, so that a search in the moment before the next render doesn't wait forever.
        stateRef.current = shown;
        setState(shown);
        publish(null);
      } else await start(preview.region.id);
    })();
    return () => {
      cancelled = true;
      generation.current++;
    };
  }, [mounted, apiUrl, regionId, start, startOffline, publish]);

  const waitForSession = useCallback(
    () =>
      new Promise<PlanSession | null>((resolve) => {
        pending.current.push(resolve);
        hurry.current?.();
      }),
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      async ensureSession() {
        if (plan.current) return plan.current;
        const st = stateRef.current;
        if (st.kind === 'preview') {
          const wait = waitForSession();
          void start(st.session.region.id);
          return wait;
        }
        if (st.kind === 'checking' || st.kind === 'loading') return waitForSession();
        return null;
      },
      async failover() {
        const current = plan.current?.profile;
        if (current) excluded.current = [...new Set([...excluded.current, current])];
        setAlternate(true);
        const region = plan.current?.region.id ?? regionId;
        const wait = waitForSession();
        void start(region);
        return wait;
      },
      async renew() {
        const region = plan.current?.region.id ?? regionId;
        const wait = waitForSession();
        void start(region);
        return wait;
      },
      showRoutes(profile, routes) {
        const r = renderer.current;
        if (!r || r.profile !== profile) return;
        r.showRoutes(routes);
      },
      showMarker(profile, el, at) {
        const r = renderer.current;
        if (r?.profile === profile) r.showMarker(el, at);
      },
    }),
    [start, waitForSession, regionId],
  );

  useEffect(() => () => renderer.current?.destroy(), []);

  useEffect(() => {
    if (state.kind === 'ready') renderer.current?.setTheme(theme);
  }, [theme, state.kind]);

  const regionName =
    state.kind === 'preview' || state.kind === 'loading' || state.kind === 'ready'
      ? state.session.region.name[locale === 'hi' ? 'hi' : 'en']
      : '';
  const profile = state.kind === 'loading' || state.kind === 'ready' ? state.session.profile : null;

  return (
    <section
      aria-label={regionName ? t('mapOf', { region: regionName }) : t('label')}
      className="overflow-hidden rounded-lg border border-line bg-surface"
    >
      {alternate && state.kind !== 'unavailable' && (
        <p
          role="status"
          className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm"
          data-testid="alternate-map-notice"
        >
          <Info aria-hidden size={16} />
          {t('alternate')}
        </p>
      )}
      <div
        className="relative h-[42dvh] min-h-[260px] w-full lg:h-[56dvh]"
        data-testid="map"
        data-map-state={state.kind}
        data-profile={profile ?? ''}
        data-offline={state.kind === 'ready' && state.offline ? 'true' : undefined}
        data-last-failure={lastFailure ?? undefined}
      >
        <div ref={container} className="h-full w-full" />
        {state.kind === 'checking' || state.kind === 'loading' ? (
          <p
            className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted"
            aria-live="polite"
          >
            {t('loading')}
          </p>
        ) : null}
        {state.kind === 'preview' && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-2 p-6 text-center"
            data-testid="map-preview"
          >
            <MapPinned aria-hidden size={32} className="text-ink-muted" />
            <p className="font-medium">{regionName}</p>
            <button
              type="button"
              onClick={() => start(state.session.region.id)}
              className="h-11 rounded-md bg-primary px-5 font-semibold text-on-primary"
              data-testid="show-map"
            >
              {t('showMap')}
            </button>
          </div>
        )}
        {state.kind === 'unavailable' && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-2 p-6 text-center"
            data-testid="map-unavailable"
          >
            <CloudOff aria-hidden size={28} className="text-ink-muted" />
            <p className="max-w-sm text-sm">
              {state.offline ? t('offlineNoPack') : t('unavailable')}
            </p>
          </div>
        )}
      </div>
      {state.kind === 'ready' && state.session.profile === 'O' && (
        <OfflineControls session={state.session} offline={state.offline} format={format} />
      )}
    </section>
  );
}

function OfflineControls({
  session,
  offline,
  format,
}: {
  session: MapSession;
  offline: boolean;
  format: ReturnType<typeof useFormatter>;
}) {
  const t = useTranslations('map');
  const [saved, setSaved] = useState<{ savedAt: string } | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [busy, setBusy] = useState<'saving' | 'removing' | null>(null);
  const [error, setError] = useState(false);
  const config = session.config as OpenConfig;

  useEffect(() => {
    if (!offlineSupported()) return;
    savedSession(config.basemapUrl).then((s) => setSaved(s ? { savedAt: s.savedAt } : null));
    if (!offline) packSize(config.basemapUrl).then(setSize);
  }, [config.basemapUrl, offline]);

  if (!offlineSupported()) return null;
  const mb = size ? format.number(size / 1_000_000, { maximumFractionDigits: 0 }) : null;

  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2 text-sm"
      data-testid="offline-controls"
    >
      {offline && <span className="font-medium">{t('offlineInUse')}</span>}
      {saved ? (
        <>
          <span data-testid="pack-saved">
            {t('savedOn', {
              date: format.dateTime(new Date(saved.savedAt), { dateStyle: 'medium' }),
            })}
          </span>
          {!offline && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                setBusy('removing');
                await removePack(config.basemapUrl);
                setSaved(null);
                setBusy(null);
              }}
              className="inline-flex items-center gap-1.5 text-link underline disabled:opacity-60"
            >
              <Trash2 aria-hidden size={15} />
              {t('removePack')}
            </button>
          )}
        </>
      ) : (
        !offline && (
          <button
            type="button"
            disabled={busy !== null}
            data-testid="save-pack"
            onClick={async () => {
              setBusy('saving');
              setError(false);
              try {
                await savePack(session);
                setSaved({ savedAt: new Date().toISOString() });
              } catch {
                setError(true);
              }
              setBusy(null);
            }}
            className="inline-flex items-center gap-1.5 text-link underline disabled:opacity-60"
          >
            <Download aria-hidden size={15} />
            {busy === 'saving' ? t('saving') : mb ? t('savePackSize', { mb }) : t('savePack')}
          </button>
        )
      )}
      {error && <span className="text-danger">{t('saveFailed')}</span>}
    </div>
  );
}
