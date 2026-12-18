import type { Provenance } from '@scarride/geo-core';

/**
 * Google web-service settings. The key is read from the server environment only
 * (set by the owner); it is never logged or sent to the browser.
 * GOOGLE_SIMULATED=1 (test/dev only) points at our own stand-in endpoints and
 * labels every value Demo, so simulated data can never pass as Live.
 */
export interface GoogleConfig {
  key: string;
  routesUrl: string;
  placesUrl: string;
  geocodeUrl: string;
  simulated: boolean;
}

export function googleConfig(
  env: Record<string, string | undefined>,
  deployEnv: string,
): GoogleConfig | null {
  const simulated = env.GOOGLE_SIMULATED === '1';
  if (simulated && deployEnv !== 'test' && deployEnv !== 'dev') {
    throw new Error('GOOGLE_SIMULATED is only allowed when DEPLOY_ENV is test or dev');
  }
  const key = env.GOOGLE_MAPS_SERVER_KEY;
  if (!key) return null;
  return {
    key,
    routesUrl: env.GOOGLE_ROUTES_URL ?? 'https://routes.googleapis.com',
    placesUrl: env.GOOGLE_PLACES_URL ?? 'https://places.googleapis.com',
    geocodeUrl: env.GOOGLE_GEOCODE_URL ?? 'https://maps.googleapis.com/maps/api/geocode/json',
    simulated,
  };
}

export function googleLabel(
  cfg: GoogleConfig,
  real: Provenance,
  source: string,
): { provenance: Provenance; source: string } {
  return cfg.simulated
    ? { provenance: 'demo', source: 'Simulated Google (test stand-in)' }
    : { provenance: real, source };
}
