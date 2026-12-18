import {
  LOAD_TIMEOUT_MS,
  MapLoadError,
  type BrowserMapRenderer,
  type DrawnRoute,
  type GoogleConfig,
  type MountOptions,
} from './types';

interface GooglePolylineLike {
  setMap(map: GoogleMapLike | null): void;
}
interface GoogleMapsGlobal {
  maps: {
    importLibrary(name: string): Promise<{
      Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapLike;
      Polyline: new (opts: Record<string, unknown>) => GooglePolylineLike;
    }>;
  };
}
interface GoogleMapLike {
  addListener(event: string, cb: () => void): { remove(): void };
  fitBounds(
    bounds: { west: number; south: number; east: number; north: number },
    padding?: number,
  ): void;
}

declare global {
  interface Window {
    google?: GoogleMapsGlobal;
    gm_authFailure?: () => void;
    __srGoogleMapsReady?: () => void;
  }
}

let loading: Promise<GoogleMapsGlobal> | null = null;

/** Loads the Maps JavaScript API once per page with India region settings. */
function loadScript(
  config: GoogleConfig,
  lang: string,
  onAuthFailure: () => void,
): Promise<GoogleMapsGlobal> {
  window.gm_authFailure = onAuthFailure;
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const params = new URLSearchParams({
      key: config.apiKey,
      v: 'weekly',
      region: config.region,
      language: lang,
      loading: 'async',
      callback: '__srGoogleMapsReady',
    });
    window.__srGoogleMapsReady = () =>
      window.google ? resolve(window.google) : reject(new MapLoadError('script-load'));
    const script = document.createElement('script');
    script.src = `${config.scriptUrl}?${params}`;
    script.async = true;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new MapLoadError('script-load', 'Google Maps script could not be loaded'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Profile G: Google Maps JavaScript API. Only Google content is ever drawn on it
 * (ADR-002 §2). The theme is applied when the map loads; switching theme later
 * does not reload it, because every load is billed.
 */
export class GoogleMapRenderer implements BrowserMapRenderer {
  readonly profile = 'G' as const;
  private holder: HTMLElement | null = null;
  private map: GoogleMapLike | null = null;
  private lines: GooglePolylineLike[] = [];
  private Polyline: (new (opts: Record<string, unknown>) => GooglePolylineLike) | null = null;

  constructor(private readonly config: GoogleConfig) {}

  async mount(container: HTMLElement, opts: MountOptions): Promise<void> {
    let authFailed: (() => void) | null = null;
    const authFailure = new Promise<never>((_, reject) => {
      authFailed = () => reject(new MapLoadError('auth', 'Google rejected the API key'));
    });
    const google = await Promise.race([
      loadScript(this.config, opts.lang, () => authFailed?.()),
      authFailure,
    ]);
    const { Map, Polyline } = await google.maps.importLibrary('maps');
    this.Polyline = Polyline;
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;inset:0';
    container.appendChild(holder);
    this.holder = holder;
    const [w, s, e, n] = opts.bounds;
    const map = new Map(holder, {
      center: { lng: opts.center[0], lat: opts.center[1] },
      zoom: opts.zoom,
      minZoom: opts.minZoom,
      restriction: { latLngBounds: { west: w, south: s, east: e, north: n }, strictBounds: false },
      colorScheme: opts.theme === 'dark' ? 'DARK' : 'LIGHT',
      clickableIcons: false,
      gestureHandling: 'greedy',
    });
    this.map = map;
    await Promise.race([
      new Promise<void>((resolve) => map.addListener('tilesloaded', resolve)),
      authFailure,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new MapLoadError('timeout')), LOAD_TIMEOUT_MS),
      ),
    ]);
  }

  setTheme(): void {
    // Applied on the next load (see class comment).
  }

  showRoutes(routes: DrawnRoute[]): void {
    for (const l of this.lines) l.setMap(null);
    this.lines = [];
    const map = this.map;
    const Polyline = this.Polyline;
    if (!map || !Polyline) return;
    const ordered = [...routes].sort((a, b) => Number(a.selected) - Number(b.selected));
    for (const r of ordered) {
      this.lines.push(
        new Polyline({
          map,
          path: r.points.map(([lng, lat]) => ({ lat, lng })),
          strokeColor: r.selected
            ? r.color && /^#[0-9A-Fa-f]{6}$/.test(r.color)
              ? r.color
              : '#1F6FB5'
            : '#8A97A8',
          strokeWeight: r.dashed ? 3 : r.selected ? 6 : 4,
          strokeOpacity: r.dashed ? 0.6 : 0.95,
          zIndex: r.selected ? 2 : 1,
        }),
      );
    }
    this.holder?.setAttribute('data-route-count', String(routes.length));
    const all = routes.flatMap((r) => r.points);
    if (all.length) {
      map.fitBounds(
        {
          west: Math.min(...all.map((p) => p[0])),
          south: Math.min(...all.map((p) => p[1])),
          east: Math.max(...all.map((p) => p[0])),
          north: Math.max(...all.map((p) => p[1])),
        },
        48,
      );
    }
  }

  destroy(): void {
    for (const l of this.lines) l.setMap(null);
    this.lines = [];
    this.map = null;
    this.holder?.remove();
    this.holder = null;
  }
}
