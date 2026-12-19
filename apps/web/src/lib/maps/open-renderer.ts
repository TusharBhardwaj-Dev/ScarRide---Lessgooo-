import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import { FileSource, PMTiles, Protocol } from 'pmtiles';
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { LngLat } from '@scarride/geo-core';
import { savedBasemap } from './offline-pack';
import {
  LOAD_TIMEOUT_MS,
  MapLoadError,
  type BrowserMapRenderer,
  type DrawnRoute,
  type MountOptions,
  type OpenConfig,
} from './types';

let protocol: Protocol | null = null;
function pmtilesProtocol(): Protocol {
  if (!protocol) {
    // Served from public/vendor by scripts/copy-brand.mjs (version-pinned path).
    maplibregl.setWorkerUrl(`/vendor/maplibre/${maplibregl.getVersion()}/maplibre-gl-worker.mjs`);
    protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
  }
  return protocol;
}

/** Labels follow the UI language; Hindi uses the Devanagari font shipped with the pack. */
function styleFor(
  config: OpenConfig,
  key: string,
  theme: 'light' | 'dark',
  lang: string,
): StyleSpecification {
  return {
    version: 8,
    glyphs: config.glyphsUrl,
    sprite: `${config.spriteBaseUrl}/${theme}`,
    sources: {
      protomaps: { type: 'vector', url: `pmtiles://${key}`, attribution: config.attribution },
    },
    layers: layers('protomaps', namedFlavor(theme), { lang }),
  };
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Profile O: MapLibre + OpenStreetMap vector tiles from the region pack (ADR-002). */
/** MapLibre's own control labels in Hindi (its defaults are English). */
const HINDI_CONTROLS = {
  'NavigationControl.ZoomIn': 'ज़ूम इन करें',
  'NavigationControl.ZoomOut': 'ज़ूम आउट करें',
  'NavigationControl.ResetBearing': 'उत्तर दिशा पर लौटें',
  'AttributionControl.ToggleAttribution': 'स्रोत जानकारी दिखाएँ या छिपाएँ',
  'Map.Title': 'नक्शा',
};

export class OpenMapRenderer implements BrowserMapRenderer {
  readonly profile = 'O' as const;
  private map: maplibregl.Map | null = null;
  private key = '';
  private lang = 'en';
  private theme: 'light' | 'dark' = 'light';
  private routes: DrawnRoute[] = [];
  private container: HTMLElement | null = null;
  private marker: maplibregl.Marker | null = null;
  /** True when tiles come from the copy saved on this device. */
  usingSavedPack = false;

  constructor(private readonly config: OpenConfig) {}

  async mount(container: HTMLElement, opts: MountOptions): Promise<void> {
    if (!webglAvailable()) throw new MapLoadError('webgl', 'WebGL is not available on this device');
    const proto = pmtilesProtocol();
    const saved = await savedBasemap(this.config.basemapUrl);
    const archive = saved
      ? new PMTiles(new FileSource(saved))
      : new PMTiles(this.config.basemapUrl);
    this.usingSavedPack = !!saved;
    proto.add(archive);
    this.key = archive.source.getKey();
    this.lang = opts.lang;
    this.theme = opts.theme;
    this.container = container;

    const [w, s, e, n] = opts.bounds;
    const padLng = (e - w) * 0.1;
    const padLat = (n - s) * 0.1;
    const map = new maplibregl.Map({
      container,
      style: styleFor(this.config, this.key, opts.theme, opts.lang),
      center: [opts.center[0], opts.center[1]],
      zoom: opts.zoom,
      // Stay inside the pack, so areas and borders it does not cover are never shown.
      minZoom: opts.minZoom,
      maxBounds: [
        [w - padLng, s - padLat],
        [e + padLng, n + padLat],
      ],
      attributionControl: { compact: true },
      cooperativeGestures: false,
      ...(opts.lang === 'hi' ? { locale: HINDI_CONTROLS } : {}),
    });
    this.map = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    await new Promise<void>((resolve, reject) => {
      let loaded = false;
      const timer = setTimeout(
        () => !loaded && reject(new MapLoadError('timeout')),
        LOAD_TIMEOUT_MS,
      );
      map.once('load', () => {
        loaded = true;
        clearTimeout(timer);
        resolve();
      });
      map.on('error', (ev: { error?: { message?: string } }) => {
        if (loaded) return; // later tile errors (e.g. offline) do not fail the whole map
        clearTimeout(timer);
        const msg = ev.error?.message ?? 'unknown';
        reject(new MapLoadError(/sprite|glyph|style/i.test(msg) ? 'style' : 'tiles', msg));
      });
    });
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    this.map?.setStyle(styleFor(this.config, this.key, theme, this.lang), { diff: true });
    // A new style drops our own layers: draw the routes again once it is in place.
    this.map?.once('styledata', () => this.drawRoutes(false));
  }

  showRoutes(routes: DrawnRoute[]): void {
    this.routes = routes;
    this.drawRoutes(true);
  }

  showMarker(el: HTMLElement, at: LngLat | null): void {
    if (this.marker && (!at || this.marker.getElement() !== el)) {
      this.marker.remove();
      this.marker = null;
    }
    if (!at || !this.map) return;
    if (this.marker) this.marker.setLngLat([at[0], at[1]]);
    else
      this.marker = new maplibregl.Marker({ element: el, subpixelPositioning: true })
        .setLngLat([at[0], at[1]])
        .addTo(this.map);
  }

  private drawRoutes(fit: boolean): void {
    const map = this.map;
    if (!map) return;
    const ordered = [...this.routes].sort((a, b) => Number(a.selected) - Number(b.selected));
    const data: maplibregl.GeoJSONSourceSpecification['data'] = {
      type: 'FeatureCollection',
      features: ordered.map((r) => ({
        type: 'Feature',
        properties: {
          id: r.id,
          selected: r.selected ? 1 : 0,
          dashed: r.dashed ? 1 : 0,
          ...(r.selected && r.color && /^#[0-9A-Fa-f]{6}$/.test(r.color) ? { color: r.color } : {}),
        },
        geometry: { type: 'LineString', coordinates: r.points.map((p) => [p[0], p[1]]) },
      })),
    };
    const src = map.getSource('sr-routes') as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(data);
    else {
      map.addSource('sr-routes', { type: 'geojson', data });
      const dark = this.theme === 'dark';
      map.addLayer({
        id: 'sr-routes-casing',
        type: 'line',
        source: 'sr-routes',
        filter: ['!=', ['get', 'dashed'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': dark ? '#08162A' : '#FFFFFF',
          'line-width': ['case', ['==', ['get', 'selected'], 1], 9, 6],
        },
      });
      const lineColor: maplibregl.ExpressionSpecification = [
        'case',
        ['==', ['get', 'selected'], 1],
        ['coalesce', ['get', 'color'], dark ? '#7CC4FF' : '#1F6FB5'],
        dark ? '#5B6B80' : '#8A97A8',
      ];
      // Walking legs of a transit trip: dotted, drawn on their own layer.
      map.addLayer({
        id: 'sr-routes-walk',
        type: 'line',
        source: 'sr-routes',
        filter: ['==', ['get', 'dashed'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': lineColor,
          'line-width': ['case', ['==', ['get', 'selected'], 1], 4, 3],
          'line-dasharray': [0.1, 2],
        },
      });
      map.addLayer({
        id: 'sr-routes-line',
        type: 'line',
        source: 'sr-routes',
        filter: ['!=', ['get', 'dashed'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          // Selected: brand link blue (or the transit line's own colour); others: muted grey.
          // Never colour alone: width differs too.
          'line-color': lineColor,
          'line-width': ['case', ['==', ['get', 'selected'], 1], 5.5, 3.5],
        },
      });
    }
    this.container?.setAttribute('data-route-count', String(this.routes.length));
    if (fit && this.routes.length) {
      const all = this.routes.flatMap((r) => r.points);
      const lngs = all.map((p) => p[0]);
      const lats = all.map((p) => p[1]);
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 48, duration: 0, maxZoom: 15 },
      );
    }
  }

  /** For tests and diagnostics: true once the visible tiles are drawn. */
  tilesLoaded(): boolean {
    return !!this.map?.loaded() && !!this.map?.areTilesLoaded();
  }

  destroy(): void {
    this.map?.remove();
    this.map = null;
  }
}
