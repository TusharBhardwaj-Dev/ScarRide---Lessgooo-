import {
  RoutingError,
  scoped,
  type ProfileScoped,
  type RoadMode,
  type RoadRoute,
  type RouteRequest,
  type RoutingProvider,
} from '@scarride/geo-core';
import { googleLabel, type GoogleConfig } from './google.js';
import { fetchJson, nowIso } from './http.js';

interface GMoney {
  currencyCode: string;
  units?: string;
  nanos?: number;
}
interface GRoute {
  distanceMeters?: number;
  duration?: string;
  staticDuration?: string;
  description?: string;
  polyline?: { encodedPolyline?: string };
  travelAdvisory?: { tollInfo?: { estimatedPrice?: GMoney[] } };
  legs?: {
    steps?: {
      distanceMeters?: number;
      staticDuration?: string;
      navigationInstruction?: { instructions?: string };
    }[];
  }[];
}

const MODE: Record<RoadMode, string> = { car: 'DRIVE', 'two-wheeler': 'TWO_WHEELER', walk: 'WALK' };
const FIELDS = [
  'routes.distanceMeters',
  'routes.duration',
  'routes.staticDuration',
  'routes.description',
  'routes.polyline.encodedPolyline',
  'routes.travelAdvisory.tollInfo',
  'routes.legs.steps.distanceMeters',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.navigationInstruction.instructions',
].join(',');

const secs = (d?: string) => (d ? Math.round(parseFloat(d)) : 0);
const pt = ([lng, lat]: readonly [number, number]) => ({
  location: { latLng: { latitude: lat, longitude: lng } },
});

/**
 * Profile G road routing: Google Routes API computeRoutes (traffic-aware, toll
 * estimate, avoid tolls). Results are shown only on a Google map and never stored.
 */
export class GoogleRoutesProvider implements RoutingProvider<'G'> {
  readonly profile = 'G' as const;
  readonly hasLiveTraffic = true;

  constructor(private readonly cfg: GoogleConfig) {}

  async route(req: RouteRequest): Promise<ProfileScoped<'G', RoadRoute[]>> {
    const [origin, ...rest] = req.stops;
    const destination = rest.pop();
    if (!origin || !destination) throw new RoutingError('no-route', 'need two points');
    const drive = req.mode !== 'walk';
    const body: Record<string, unknown> = {
      origin: pt(origin),
      destination: pt(destination),
      intermediates: rest.map(pt),
      travelMode: MODE[req.mode],
      routingPreference: drive ? 'TRAFFIC_AWARE' : undefined,
      computeAlternativeRoutes: rest.length === 0,
      routeModifiers: drive ? { avoidTolls: req.avoidTolls } : undefined,
      extraComputations: drive ? ['TOLLS'] : undefined,
      languageCode: req.lang === 'hi' ? 'hi' : 'en-IN',
      regionCode: 'IN',
      units: 'METRIC',
    };
    // computeRoutes accepts a departure time for driving; "arrive by" is planned from now.
    if (req.time.type === 'depart' && drive) body.departureTime = req.time.at;

    const { status, body: res } = await fetchJson(
      `${this.cfg.routesUrl}/directions/v2:computeRoutes`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.cfg.key,
          'X-Goog-FieldMask': FIELDS,
        },
        body: JSON.stringify(body),
      },
    );
    if (status === 401 || status === 403)
      throw new RoutingError('provider-down', `Google Routes refused the key (HTTP ${status})`);
    const routes = (res as { routes?: GRoute[] } | null)?.routes ?? [];
    if (status !== 200 || routes.length === 0)
      throw new RoutingError('no-route', `Google Routes HTTP ${status}`);
    const asOf = nowIso();
    return scoped(
      'G',
      routes.map((r, i) => this.toRoute(r, i, req, asOf)),
    );
  }

  private toRoute(r: GRoute, index: number, req: RouteRequest, asOf: string): RoadRoute {
    const durationSec = secs(r.duration);
    const toll = r.travelAdvisory?.tollInfo;
    const inr = toll?.estimatedPrice?.find((p) => p.currencyCode === 'INR');
    const durLabel = googleLabel(
      this.cfg,
      req.mode === 'walk' ? 'estimated' : 'live',
      'Google Routes, live traffic',
    );
    const tollLabel = googleLabel(this.cfg, 'estimated', 'Google Routes toll estimate');
    const route: RoadRoute = {
      id: `g-${index}`,
      summary: r.description ?? '',
      distanceM: r.distanceMeters ?? 0,
      duration: { value: durationSec, ...durLabel, asOf },
      trafficAware: req.mode !== 'walk',
      geometry: { polyline: r.polyline?.encodedPolyline ?? '', precision: 5 },
      usesTolls: toll !== undefined,
      tollPlazas: [],
      tolls:
        toll === undefined
          ? { value: 0, ...googleLabel(this.cfg, 'estimated', 'Google Routes: no tolls'), asOf }
          : inr
            ? { value: Number(inr.units ?? 0) + (inr.nanos ?? 0) / 1e9, ...tollLabel, asOf }
            : {
                value: null,
                provenance: 'unavailable',
                source: 'Toll road: Google gave no price',
                asOf,
              },
      steps: (r.legs ?? []).flatMap((l) =>
        (l.steps ?? []).map((s) => ({
          instruction: s.navigationInstruction?.instructions ?? '',
          distanceM: s.distanceMeters ?? 0,
          durationSec: secs(s.staticDuration),
        })),
      ),
    };
    if (req.time.type === 'arrive') {
      route.leaveAt = new Date(new Date(req.time.at).getTime() - durationSec * 1000).toISOString();
    }
    return route;
  }
}
