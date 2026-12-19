/**
 * Keeps whole pages on the phone, so they open with no connection even if they were never
 * opened before. The service worker falls back to this copy (public/sw.js).
 */
const CACHE = 'sr-packs-pages';
/** Language of the saved copies; also says that there are any. */
export const PAGES_LANG = 'sr-offline-pages';
/** What a rider needs on the way: their trips and the station guides. */
const PATHS = ['/trips', '/metro'];

const FILES = /\/(?:_next\/static|brand)\/[^"'\\\s<>()]+/g;

export async function savePages(lang: string): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  const ready = navigator.serviceWorker.ready.then(() => true);
  const timeout = new Promise<false>((r) => setTimeout(() => r(false), 10_000));
  if (!(await Promise.race([ready, timeout]))) return false;
  try {
    const cache = await caches.open(CACHE);
    const pages = await Promise.all(
      PATHS.map(async (path) => {
        const res = await fetch(path, { cache: 'no-store' });
        if (!res.ok || res.redirected) throw new Error(`${path}: ${res.status}`);
        return { path, html: await res.text() };
      }),
    );
    const files = new Set(pages.flatMap((p) => p.html.match(FILES) ?? []));
    const add = async (f: string) => {
      if (!(await cache.match(f))) await cache.add(f);
    };
    await Promise.all([...files].map(add));
    // Fonts and images that the style sheets name.
    for (const css of [...files].filter((f) => /\.css(\?|$)/.test(f))) {
      const text = (await (await cache.match(css))?.text()) ?? '';
      for (const [, url] of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        if (!url || url.startsWith('data:')) continue;
        const { origin, pathname } = new URL(url, new URL(css, location.origin));
        if (origin !== location.origin) continue;
        files.add(pathname);
        await add(pathname);
      }
    }
    for (const { path, html } of pages)
      await cache.put(
        path,
        new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
      );
    // Files of an older version of the site.
    const keep = new Set([...PATHS, ...files]);
    for (const req of await cache.keys()) {
      const { pathname, search } = new URL(req.url);
      if (!keep.has(pathname + search)) await cache.delete(req);
    }
    localStorage.setItem(PAGES_LANG, lang);
    return true;
  } catch {
    return false;
  }
}
