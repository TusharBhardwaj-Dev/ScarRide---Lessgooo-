import type { MapSession, OpenConfig } from './types';

/**
 * Offline region packs (R9, brief §3.3): the whole PMTiles base map is stored in
 * Cache Storage on request, then read locally, so the map works with no network.
 * Fonts and icons are cached by the service worker as they are used.
 * Cities that share a map file (Delhi and its neighbours) share the saved copy too.
 */
const CACHE = 'sr-packs-v1';
type Saved = MapSession & { savedAt: string };
const urlOf = (s: MapSession) => (s.config as OpenConfig).basemapUrl;
/** ".../packs/in-dl-ncr/2026.12.1/basemap.pmtiles" -> one saved copy for "in-dl-ncr". */
const metaKey = (basemapUrl: string) =>
  `/__sr-offline/${/\/packs\/([^/]+)\//.exec(basemapUrl)?.[1] ?? 'map'}.json`;

export function offlineSupported(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

export async function packSize(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const len = res.headers.get('content-length');
    return len ? Number(len) : null;
  } catch {
    return null;
  }
}

export async function savePack(session: MapSession): Promise<void> {
  const config = session.config as OpenConfig;
  const cache = await caches.open(CACHE);
  const res = await fetch(config.basemapUrl);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  await removePack(config.basemapUrl);
  await cache.put(config.basemapUrl, res);
  const meta = { ...session, sessionId: null, alternate: false, savedAt: new Date().toISOString() };
  await cache.put(
    metaKey(config.basemapUrl),
    new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }),
  );
}

/** Takes the saved copy off the device, older versions of the same map included. */
export async function removePack(basemapUrl: string): Promise<void> {
  const cache = await caches.open(CACHE);
  const meta = await cache.match(metaKey(basemapUrl));
  if (meta) await cache.delete(urlOf((await meta.json()) as Saved));
  await cache.delete(basemapUrl);
  await cache.delete(metaKey(basemapUrl));
}

/** The saved session for a map file (an older version does not count), or any saved one. */
export async function savedSession(basemapUrl?: string): Promise<Saved | null> {
  if (!offlineSupported()) return null;
  const cache = await caches.open(CACHE);
  if (basemapUrl) {
    const res = await cache.match(metaKey(basemapUrl));
    const saved = res ? ((await res.json()) as Saved) : null;
    return saved && urlOf(saved) === basemapUrl ? saved : null;
  }
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith('/__sr-offline/')) {
      const res = await cache.match(req);
      if (res) return (await res.json()) as Saved;
    }
  }
  return null;
}

/** The saved base map as a File (PMTiles FileSource), or null when not saved. */
export async function savedBasemap(url: string): Promise<File | null> {
  if (!offlineSupported()) return null;
  const res = await (await caches.open(CACHE)).match(url);
  if (!res) return null;
  return new File([await res.blob()], url);
}
