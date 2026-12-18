import type { LngLat } from '@scarride/geo-core';
import { fetchJson } from './http.js';

export interface WalkPath {
  sec: number;
  distanceM: number;
  geometry: { polyline: string; precision: 6 };
}

/** Walking times and paths between points on the open map. */
export interface Walker {
  /** Seconds between one point and each of the others; null where there is no path. */
  times(one: LngLat, many: LngLat[], way: 'to' | 'from'): Promise<(number | null)[]>;
  path(from: LngLat, to: LngLat): Promise<WalkPath | null>;
}

const point = ([lon, lat]: LngLat) => ({ lon, lat });
/** A trip must not wait long for this: without it, the engine's own walk is shown. */
const TIMEOUT_MS = 2500;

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

  async times(one: LngLat, many: LngLat[], way: 'to' | 'from') {
    const a = [point(one)];
    const b = many.map(point);
    const { status, body } = await this.post('/sources_to_targets', {
      sources: way === 'to' ? a : b,
      targets: way === 'to' ? b : a,
      costing: 'pedestrian',
    });
    const rows = (body as { sources_to_targets?: { time: number | null }[][] }).sources_to_targets;
    if (status !== 200 || !rows) return many.map(() => null);
    return many.map((_, i) => (way === 'to' ? rows[0]?.[i] : rows[i]?.[0])?.time ?? null);
  }

  async path(from: LngLat, to: LngLat): Promise<WalkPath | null> {
    const { status, body } = await this.post('/route', {
      locations: [point(from), point(to)],
      costing: 'pedestrian',
      directions_type: 'none',
    });
    const trip = (
      body as {
        trip?: { legs: { shape: string }[]; summary: { time: number; length: number } };
      }
    ).trip;
    const shape = trip?.legs[0]?.shape;
    if (status !== 200 || !trip || !shape) return null;
    return {
      sec: Math.round(trip.summary.time),
      distanceM: Math.round(trip.summary.length * 1000),
      geometry: { polyline: shape, precision: 6 },
    };
  }
}
