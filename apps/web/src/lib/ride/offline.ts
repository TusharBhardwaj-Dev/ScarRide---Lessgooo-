/** Saves the current page and everything it loaded, so it opens with no connection. */
const CACHE = 'sr-packs-test-ride';

export async function savePageOffline(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  const ready = navigator.serviceWorker.ready.then(() => true);
  const timeout = new Promise<false>((r) => setTimeout(() => r(false), 10_000));
  if (!(await Promise.race([ready, timeout]))) return false;

  const wanted = new Set([location.origin + location.pathname]);
  for (const e of performance.getEntriesByType('resource')) wanted.add(e.name);
  for (const el of document.querySelectorAll<HTMLScriptElement>('script[src]')) wanted.add(el.src);
  for (const el of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
    wanted.add(el.href);
  const urls = [...wanted].filter((u) => {
    const { origin, pathname, search } = new URL(u);
    return (
      origin === location.origin &&
      ((pathname === location.pathname && !search) ||
        pathname.startsWith('/_next/static/') ||
        pathname.startsWith('/brand/'))
    );
  });
  try {
    const cache = await caches.open(CACHE);
    await cache.addAll(urls);
    const found = await Promise.all(urls.map((u) => cache.match(u)));
    return found.every(Boolean);
  } catch {
    return false;
  }
}
