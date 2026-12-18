import {
  scoped,
  type LngLat,
  type Place,
  type PlaceSearchOptions,
  type PlacesProvider,
  type ProfileScoped,
  type Sourced,
} from '@scarride/geo-core';
import { googleLabel, type GoogleConfig } from './google.js';
import { fetchJson, nowIso } from './http.js';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | number | undefined>;
}

function photonKind(p: PhotonFeature['properties']): string {
  const key = String(p.osm_key ?? '');
  const value = String(p.osm_value ?? '');
  if (key === 'railway' || (key === 'public_transport' && value === 'station')) return 'station';
  if (key === 'aeroway') return 'airport';
  if (key === 'highway') return 'street';
  if (key === 'place') return 'locality';
  if (p.housenumber) return 'address';
  return 'poi';
}

function photonPlace(f: PhotonFeature): Place {
  const p = f.properties;
  const name = String(p.name ?? [p.housenumber, p.street].filter(Boolean).join(' ') ?? '');
  const secondary = [
    p.street && p.name ? p.street : undefined,
    p.locality,
    p.district,
    p.city,
    p.state,
  ]
    .filter((x, i, a) => x && a.indexOf(x) === i && x !== name)
    .join(', ');
  return {
    id: `osm:${String(p.osm_type)}${String(p.osm_id)}`,
    name,
    ...(secondary ? { secondary } : {}),
    location: [f.geometry.coordinates[0], f.geometry.coordinates[1]],
    kind: photonKind(p),
  };
}

/** Profile O search: Photon on OpenStreetMap, self-hosted (brief §3.2). */
export class PhotonPlacesProvider implements PlacesProvider<'O'> {
  readonly profile = 'O' as const;
  constructor(private readonly baseUrl: string) {}

  private lang(lang: string) {
    // The Photon India database has English and local names; Hindi shows the local name.
    return lang === 'en' ? 'en' : 'default';
  }

  async search(
    input: string,
    opts: PlaceSearchOptions,
  ): Promise<ProfileScoped<'O', Sourced<Place[]>>> {
    const q = new URLSearchParams({
      q: input,
      limit: String(opts.limit ?? 8),
      lang: this.lang(opts.lang),
    });
    if (opts.near) {
      q.set('lon', String(opts.near[0]));
      q.set('lat', String(opts.near[1]));
    }
    if (opts.bbox) q.set('bbox', opts.bbox.join(','));
    const { status, body } = await fetchJson(`${this.baseUrl}/api?${q.toString()}`, {
      timeoutMs: 5000,
    });
    const features =
      status === 200 ? ((body as { features?: PhotonFeature[] }).features ?? []) : [];
    const places = features.map(photonPlace).filter((p) => p.name);
    return scoped('O', {
      value: places,
      provenance: 'live',
      source: 'OpenStreetMap (Photon)',
      asOf: nowIso(),
    });
  }

  async details(): Promise<ProfileScoped<'O', Place | null>> {
    // Photon results already carry their location.
    return scoped('O', null);
  }

  async reverse(at: LngLat, opts: { lang: string }): Promise<ProfileScoped<'O', Place | null>> {
    const q = new URLSearchParams({
      lon: String(at[0]),
      lat: String(at[1]),
      lang: this.lang(opts.lang),
      limit: '1',
    });
    const { status, body } = await fetchJson(`${this.baseUrl}/reverse?${q.toString()}`, {
      timeoutMs: 5000,
    });
    const f = status === 200 ? (body as { features?: PhotonFeature[] }).features?.[0] : undefined;
    return scoped('O', f ? { ...photonPlace(f), location: at } : null);
  }
}

interface GSuggestion {
  placePrediction?: {
    placeId: string;
    text?: { text?: string };
    structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
    types?: string[];
  };
}

/** Profile G search: Places API (New) autocomplete + details, session-billed. */
export class GooglePlacesProvider implements PlacesProvider<'G'> {
  readonly profile = 'G' as const;
  constructor(private readonly cfg: GoogleConfig) {}

  async search(
    input: string,
    opts: PlaceSearchOptions,
  ): Promise<ProfileScoped<'G', Sourced<Place[]>>> {
    const body: Record<string, unknown> = {
      input,
      sessionToken: opts.sessionToken,
      languageCode: opts.lang === 'hi' ? 'hi' : 'en-IN',
      includedRegionCodes: ['in'],
    };
    if (opts.bbox) {
      const [w, s, e, n] = opts.bbox;
      body.locationRestriction = {
        rectangle: { low: { latitude: s, longitude: w }, high: { latitude: n, longitude: e } },
      };
    }
    const { status, body: res } = await fetchJson(`${this.cfg.placesUrl}/v1/places:autocomplete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': this.cfg.key },
      body: JSON.stringify(body),
      timeoutMs: 5000,
    });
    const suggestions =
      status === 200 ? ((res as { suggestions?: GSuggestion[] }).suggestions ?? []) : [];
    const places: Place[] = suggestions.flatMap((s) => {
      const p = s.placePrediction;
      if (!p) return [];
      const name = p.structuredFormat?.mainText?.text ?? p.text?.text ?? '';
      const secondary = p.structuredFormat?.secondaryText?.text;
      return [
        {
          id: p.placeId,
          name,
          ...(secondary ? { secondary } : {}),
          kind: p.types?.includes('transit_station') ? 'station' : 'poi',
        },
      ];
    });
    return scoped('G', {
      value: places,
      ...googleLabel(this.cfg, 'live', 'Google Places'),
      asOf: nowIso(),
    });
  }

  async details(
    id: string,
    opts: { lang: string; sessionToken: string },
  ): Promise<ProfileScoped<'G', Place | null>> {
    const q = new URLSearchParams({
      sessionToken: opts.sessionToken,
      languageCode: opts.lang === 'hi' ? 'hi' : 'en-IN',
    });
    const { status, body } = await fetchJson(
      `${this.cfg.placesUrl}/v1/places/${encodeURIComponent(id)}?${q.toString()}`,
      {
        headers: {
          'X-Goog-Api-Key': this.cfg.key,
          'X-Goog-FieldMask': 'id,displayName,formattedAddress,location',
        },
        timeoutMs: 5000,
      },
    );
    const p = body as {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude: number; longitude: number };
    };
    if (status !== 200 || !p.location) return scoped('G', null);
    return scoped('G', {
      id: p.id ?? id,
      name: p.displayName?.text ?? '',
      ...(p.formattedAddress ? { secondary: p.formattedAddress } : {}),
      location: [p.location.longitude, p.location.latitude],
    });
  }

  async reverse(at: LngLat, opts: { lang: string }): Promise<ProfileScoped<'G', Place | null>> {
    const q = new URLSearchParams({
      latlng: `${at[1]},${at[0]}`,
      key: this.cfg.key,
      language: opts.lang === 'hi' ? 'hi' : 'en',
    });
    const { status, body } = await fetchJson(`${this.cfg.geocodeUrl}?${q.toString()}`, {
      timeoutMs: 5000,
    });
    const r = (body as { results?: { place_id: string; formatted_address: string }[] })
      .results?.[0];
    if (status !== 200 || !r) return scoped('G', null);
    return scoped('G', { id: r.place_id, name: r.formatted_address, location: at });
  }
}
