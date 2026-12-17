import type { MapFailureReason, MapProfile } from '@scarride/geo-core';
import type { MapSession } from './types';

export async function requestSession(
  apiUrl: string,
  body: { region?: string; exclude?: MapProfile[]; preview?: boolean },
): Promise<MapSession> {
  const res = await fetch(`${apiUrl}/v1/map/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`map session ${res.status}`);
  return (await res.json()) as MapSession;
}

/** Fire-and-forget: tells the API whether the map loaded, for its circuit breaker. */
export function reportHealth(
  apiUrl: string,
  sessionId: string | null,
  ok: boolean,
  reason?: MapFailureReason,
) {
  if (!sessionId) return;
  fetch(`${apiUrl}/v1/map/health`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, ok, reason }),
    keepalive: true,
  }).catch(() => {});
}
