import {
  decodePolyline,
  encodePolyline,
  RoutingError,
  scoped,
  type LngLat,
  type ProfileScoped,
  type RoadMode,
  type RoadRoute,
  type RouteRequest,
  type RouteStep,
  type RoutingProvider,
} from '@scarride/geo-core';
import { fetchJson, nowIso } from './http.js';

interface VManeuver {
  instruction: string;
  length: number;
  time: number;
  toll?: boolean;
  street_names?: string[];
}
interface VLeg {
  shape: string;
  maneuvers: VManeuver[];
}
interface VTrip {
  legs: VLeg[];
  summary: { time: number; length: number; has_toll?: boolean };
}
interface VResponse {
  trip?: VTrip;
  alternates?: { trip: VTrip }[];
  error_code?: number;
  error?: string;
}

const COSTING: Record<RoadMode, string> = {
  car: 'auto',
  'two-wheeler': 'motorcycle',
  walk: 'pedestrian',
};
/** Valhalla narrative languages we use; others fall back to English. */
const LANG: Record<string, string> = { en: 'en-US', hi: 'hi-IN' };

/** "2026-12-17T08:30:00+05:30" → "2026-12-17T08:30" in India time (Valhalla wants local time). */
function localIst(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000);
  return d.toISOString().slice(0, 16);
}

/** Main roads by distance, for a short "via" label. */
function viaSummary(maneuvers: VManeuver[]): string {
  const byName = new Map<string, number>();
  for (const m of maneuvers) {
    const name = m.street_names?.[0];
    if (name) byName.set(name, (byName.get(name) ?? 0) + m.length);
  }
  return [...byName.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([n]) => n)
    .join(', ');
}

/**
 * Profile O road routing on our own Valhalla graph (ADR-003 §1). No live traffic:
 * durations are labelled Estimated.
 */
export class ValhallaRoutingProvider implements RoutingProvider<'O'> {
  readonly profile = 'O' as const;
  readonly hasLiveTraffic = false;

  constructor(private readonly baseUrl: string) {}

  async route(req: RouteRequest): Promise<ProfileScoped<'O', RoadRoute[]>> {
    const costing = COSTING[req.mode];
    const vehicle = req.mode !== 'walk';
    const body: Record<string, unknown> = {
      // Vehicles never board passenger ferries, and a stop at a jetty must not snap onto
      // the ferry line (CSMT -> Gateway of India became a 22 km ferry ride; bench 2026-12-17).
      locations: req.stops.map(([lon, lat]) => ({
        lon,
        lat,
        type: 'break',
        ...(vehicle ? { search_filter: { exclude_ferry: true } } : {}),
      })),
      costing,
      costing_options: {
        [costing]: {
          ...(req.avoidTolls ? { exclude_tolls: true } : {}),
          ...(vehicle ? { use_ferry: 0 } : {}),
        },
      },
      units: 'kilometers',
      language: LANG[req.lang] ?? 'en-US',
      directions_type: 'instructions',
    };
    if (req.avoid?.length)
      body.exclude_locations = req.avoid.slice(0, 50).map(([lon, lat]) => ({ lon, lat }));
    if (req.stops.length === 2) body.alternates = 2;
    if (req.time.type !== 'now')
      body.date_time = { type: req.time.type === 'depart' ? 1 : 2, value: localIst(req.time.at) };

    const { status, body: res } = await fetchJson(`${this.baseUrl}/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const v = res as VResponse;
    if (status !== 200 || !v.trip) {
      // 171: no road near a point; 442/443: no path between points.
      throw new RoutingError('no-route', v.error ?? `Valhalla HTTP ${status}`);
    }
    const trips = [v.trip, ...(v.alternates ?? []).map((a) => a.trip)];
    const asOf = nowIso();
    return scoped(
      'O',
      trips.map((t, i) => this.toRoute(t, i, req, asOf)),
    );
  }

  private toRoute(trip: VTrip, index: number, req: RouteRequest, asOf: string): RoadRoute {
    const points: LngLat[] = [];
    const steps: RouteStep[] = [];
    const maneuvers: VManeuver[] = [];
    for (const leg of trip.legs) {
      const pts = decodePolyline(leg.shape, 6);
      points.push(...(points.length ? pts.slice(1) : pts));
      for (const m of leg.maneuvers) {
        maneuvers.push(m);
        steps.push({
          instruction: m.instruction,
          distanceM: Math.round(m.length * 1000),
          durationSec: Math.round(m.time),
          ...(m.toll ? { toll: true } : {}),
        });
      }
    }
    const durationSec = Math.round(trip.summary.time);
    const route: RoadRoute = {
      id: `o-${index}`,
      summary: viaSummary(maneuvers),
      distanceM: Math.round(trip.summary.length * 1000),
      duration: {
        value: durationSec,
        provenance: 'estimated',
        source: 'OpenStreetMap road speeds (Valhalla), no live traffic',
        asOf,
        method: '/trust#road-times',
      },
      trafficAware: false,
      geometry: { polyline: encodePolyline(points, 6), precision: 6 },
      usesTolls: !!trip.summary.has_toll || maneuvers.some((m) => m.toll),
      tollPlazas: [],
      tolls: { value: null, provenance: 'unavailable', source: 'not yet computed', asOf },
      steps,
    };
    if (req.time.type === 'arrive') {
      route.leaveAt = new Date(new Date(req.time.at).getTime() - durationSec * 1000).toISOString();
    }
    return route;
  }
}
