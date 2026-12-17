import {
  LOAD_TIMEOUT_MS,
  MapLoadError,
  type BrowserMapRenderer,
  type GoogleConfig,
  type MountOptions,
} from './types';

interface GoogleMapsGlobal {
  maps: {
    importLibrary(
      name: string,
    ): Promise<{ Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapLike }>;
  };
}
interface GoogleMapLike {
  addListener(event: string, cb: () => void): { remove(): void };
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
    const { Map } = await google.maps.importLibrary('maps');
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

  destroy(): void {
    this.holder?.remove();
    this.holder = null;
  }
}
