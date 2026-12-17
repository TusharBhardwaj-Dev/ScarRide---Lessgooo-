import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import { FileSource, PMTiles, Protocol } from 'pmtiles';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { savedBasemap } from './offline-pack';
import {
  LOAD_TIMEOUT_MS,
  MapLoadError,
  type BrowserMapRenderer,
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
export class OpenMapRenderer implements BrowserMapRenderer {
  readonly profile = 'O' as const;
  private map: maplibregl.Map | null = null;
  private key = '';
  private lang = 'en';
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
    this.map?.setStyle(styleFor(this.config, this.key, theme, this.lang), { diff: true });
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
