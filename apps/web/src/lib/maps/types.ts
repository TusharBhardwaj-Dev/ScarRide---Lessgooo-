import type { BBox, LngLat, MapFailureReason, MapProfile } from '@scarride/geo-core';

export interface SessionRegion {
  id: string;
  name: { en: string; hi: string };
  center: LngLat;
  zoom: number;
  minZoom: number;
  bbox: BBox;
}

export interface OpenConfig {
  basemapUrl: string;
  glyphsUrl: string;
  spriteBaseUrl: string;
  attribution: string;
  packVersion: string;
}

export interface GoogleConfig {
  apiKey: string;
  scriptUrl: string;
  region: string;
}

export interface MapSession {
  sessionId: string | null;
  preview: boolean;
  profile: MapProfile | null;
  alternate: boolean;
  skipped: { profile: MapProfile; reason: string }[];
  region: SessionRegion;
  config: OpenConfig | GoogleConfig | null;
}

export interface MountOptions {
  center: LngLat;
  zoom: number;
  minZoom: number;
  bounds: BBox;
  theme: 'light' | 'dark';
  lang: string;
}

/** A route line to draw. Only routes from the map's own profile are ever passed in. */
export interface DrawnRoute {
  id: string;
  points: LngLat[];
  selected: boolean;
  /** Line colour for a selected transit ride ("#RRGGBB"); default is the brand route colour. */
  color?: string;
  /** Walking parts of a transit trip are dotted. */
  dashed?: boolean;
}

export interface BrowserMapRenderer {
  readonly profile: MapProfile;
  mount(container: HTMLElement, opts: MountOptions): Promise<void>;
  setTheme(theme: 'light' | 'dark'): void;
  /** Replaces the drawn routes and fits the view to them (empty list clears). */
  showRoutes(routes: DrawnRoute[]): void;
  /** Puts an element on the map centred on a point, or takes it off. */
  showMarker(el: HTMLElement, at: LngLat | null): void;
  destroy(): void;
}

export class MapLoadError extends Error {
  constructor(
    readonly reason: MapFailureReason,
    detail?: string,
  ) {
    super(detail ?? reason);
    this.name = 'MapLoadError';
  }
}

export const LOAD_TIMEOUT_MS = 20_000;
