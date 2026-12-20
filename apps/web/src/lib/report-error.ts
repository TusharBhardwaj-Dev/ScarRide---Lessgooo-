/** The first part of the address, which says which page it was and nothing more. */
const PAGES = [
  'trips',
  'tickets',
  'trains',
  'metro',
  'alerts',
  'meet',
  'kits',
  'commute',
  'safety',
  'shared',
  'partners',
  'cities',
] as const;
const MAX_PER_VISIT = 3;
let sent = 0;

/** Counts a fault on our server as two words: no message, no address, nothing about the visitor. */
export function reportError(apiUrl: string, kind: 'page' | 'script') {
  if (sent >= MAX_PER_VISIT) return;
  sent += 1;
  const first = location.pathname.split('/')[1] ?? '';
  const page = first === '' ? 'home' : (PAGES.find((p) => p === first) ?? 'other');
  void fetch(`${apiUrl}/v1/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, page }),
    keepalive: true,
  }).catch(() => undefined);
}
