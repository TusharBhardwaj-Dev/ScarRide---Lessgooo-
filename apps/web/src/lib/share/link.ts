import { readSharedTrip, type SharedTrip } from '@scarride/geo-core';

/**
 * A shared trip travels inside the link, behind the "#". Browsers don't send that part to any
 * server, so we never see who shares what.
 */
export function shareLink(trip: SharedTrip, origin: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify(trip));
  const b64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
  return `${origin}/shared#${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export function readLink(hash: string): SharedTrip | null {
  const s = hash.replace(/^#/, '');
  if (!s || s.length > 8000) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return readSharedTrip(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}
