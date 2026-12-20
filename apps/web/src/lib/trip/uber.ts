import type { LngLat } from '@scarride/geo-core';

/**
 * Uber's universal link with the trip filled in
 * (developer.uber.com/docs/riders/ride-requests/tutorials/deep-links, read 2026-12-20).
 * Every example there carries a client id, so without one ScarRide shows no such link.
 */
export function uberLink(
  clientId: string,
  from: { name: string; at: LngLat },
  to: { name: string; at: LngLat },
): string {
  const place = ({ name, at: [longitude, latitude] }: { name: string; at: LngLat }) =>
    JSON.stringify({ latitude, longitude, addressLine1: name });
  const q = new URLSearchParams({ client_id: clientId, pickup: place(from), 'drop[0]': place(to) });
  return `https://m.uber.com/looking?${q.toString()}`;
}
