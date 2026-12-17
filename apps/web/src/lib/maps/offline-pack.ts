import type { MapSession, OpenConfig } from './types';

/**
 * Offline region packs (R9, brief §3.3): the whole PMTiles base map is stored in
 * Cache Storage on request, then read locally, so the map works with no network.
 * Fonts and icons are cached by the service worker as they are used.
 */
const CACHE = 'sr-packs-v1';
const metaKey = (regionId: string) => `/__sr-offline/${regionId}.json`;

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
  await cache.put(config.basemapUrl, res);
  const meta = { ...session, sessionId: null, alternate: false, savedAt: new Date().toISOString() };
  await cache.put(
    metaKey(session.region.id),
    new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }),
  );
}

export async function removePack(regionId: string): Promise<void> {
  const cache = await caches.open(CACHE);
  const meta = await savedSession(regionId);
  if (meta?.config) await cache.delete((meta.config as OpenConfig).basemapUrl);
  await cache.delete(metaKey(regionId));
}

export async function savedSession(
  regionId?: string,
): Promise<(MapSession & { savedAt: string }) | null> {
  if (!offlineSupported()) return null;
  const cache = await caches.open(CACHE);
  if (regionId) {
    const res = await cache.match(metaKey(regionId));
    return res ? ((await res.json()) as MapSession & { savedAt: string }) : null;
  }
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith('/__sr-offline/')) {
      const res = await cache.match(req);
      if (res) return (await res.json()) as MapSession & { savedAt: string };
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
