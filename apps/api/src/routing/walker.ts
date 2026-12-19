import type { LngLat } from '@scarride/geo-core';
import { fetchJson } from './http.js';

export interface WalkPath {
  sec: number;
  distanceM: number;
  geometry: { polyline: string; precision: 6 };
  /** Asked to avoid steps, but the way found still has some. */
  steps?: true;
}

export interface WalkOptions {
  /** Keep off steps that are on the map, at a slower pace. */
  avoidSteps?: boolean;
}

/** Walking times and paths between points on the open map. */
export interface Walker {
  /** Seconds between one point and each of the others; null where there is no path. */
  times(
    one: LngLat,
    many: LngLat[],
    way: 'to' | 'from',
    opts?: WalkOptions,
  ): Promise<(number | null)[]>;
  path(from: LngLat, to: LngLat, opts?: WalkOptions): Promise<WalkPath | null>;
}

const point = ([lon, lat]: LngLat) => ({ lon, lat });
/** A trip must not wait long for this: without it, the engine's own walk is shown. */
const TIMEOUT_MS = 2500;
/** Valhalla's "go down or up the steps" instruction. */
const STEPS = 40;

/** Valhalla's wheelchair setting keeps off mapped steps and steep ways, at 4 km/h. */
const costing = (wheelchair: boolean) => ({
  costing: 'pedestrian',
  ...(wheelchair ? { costing_options: { pedestrian: { type: 'wheelchair' } } } : {}),
});

/** Our own Valhalla server (ADR-003), walking only. */
export class ValhallaWalker implements Walker {
  constructor(private readonly baseUrl: string) {}

  private post(path: string, body: unknown) {
    return fetchJson(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: TIMEOUT_MS,
    });
  }

  async times(one: LngLat, many: LngLat[], way: 'to' | 'from', opts: WalkOptions = {}) {
    const a = [point(one)];
    const b = many.map(point);
    const { status, body } = await this.post('/sources_to_targets', {
      sources: way === 'to' ? a : b,
      targets: way === 'to' ? b : a,
      ...costing(!!opts.avoidSteps),
    });
    const rows = (body as { sources_to_targets?: { time: number | null }[][] }).sources_to_targets;
    if (status !== 200 || !rows) return many.map(() => null);
    return many.map((_, i) => (way === 'to' ? rows[0]?.[i] : rows[i]?.[0])?.time ?? null);
  }

  async path(from: LngLat, to: LngLat, opts: WalkOptions = {}): Promise<WalkPath | null> {
    const avoid = !!opts.avoidSteps;
    const found = await this.route(from, to, avoid);
    // Nothing that a wheelchair could use: the ordinary way, with its steps owned up to.
    return found ?? (avoid ? this.route(from, to, false, true) : null);
  }

  private async route(
    from: LngLat,
    to: LngLat,
    wheelchair: boolean,
    look = wheelchair,
  ): Promise<WalkPath | null> {
    const { status, body } = await this.post('/route', {
      locations: [point(from), point(to)],
      ...costing(wheelchair),
      directions_type: look ? 'maneuvers' : 'none',
    });
    const trip = (
      body as {
        trip?: {
          legs: { shape: string; maneuvers?: { type: number }[] }[];
          summary: { time: number; length: number };
        };
      }
    ).trip;
    const leg = trip?.legs[0];
    if (status !== 200 || !trip || !leg?.shape) return null;
    return {
      sec: Math.round(trip.summary.time),
      distanceM: Math.round(trip.summary.length * 1000),
      geometry: { polyline: leg.shape, precision: 6 },
      ...(leg.maneuvers?.some((m) => m.type === STEPS) ? { steps: true } : {}),
    };
  }
}
