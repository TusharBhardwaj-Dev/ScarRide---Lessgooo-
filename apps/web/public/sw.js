/* ScarRide service worker: app shell, offline page and map assets.
 * Navigations: network first, then a page kept with saved trips, then cache, then /offline.
 * Brand assets, Next static files and the MapLibre worker (/vendor/): cache first.
 * Map fonts and icons (/packs/_assets/, served by the API) are cached as they are
 * used, so a map saved for offline use still has its labels. The base map itself
 * is saved on request by the page (Cache Storage 'sr-packs-v1'), and so are the pages
 * for saved trips ('sr-packs-pages'). */
const VERSION = 'v3';
const ASSETS = `sr-map-assets-${VERSION}`;
const SHELL = `sr-shell-${VERSION}`;
/** Pages kept with saved trips (src/lib/saved/pages.ts), in the rider's current language. */
const PAGES = 'sr-packs-pages';
const PRECACHE = [
  '/offline',
  '/brand/logo.svg',
  '/brand/logo_192x192.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL && k !== ASSETS && !k.startsWith('sr-packs-'))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Map fonts and sprites from the API origin: cache first.
  if (url.pathname.startsWith('/packs/_assets/')) {
    event.respondWith(
      caches.open(ASSETS).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(SHELL).then((c) => c.put(req, copy));
          return res;
        })
        .catch(async () => {
          const kept = await (await caches.open(PAGES)).match(req);
          return kept || (await caches.match(req)) || caches.match('/offline');
        }),
    );
    return;
  }

  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/brand/') ||
    url.pathname.startsWith('/vendor/')
  ) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            if (res.ok) caches.open(SHELL).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
  }
});

// A leave-by notice brings ScarRide to the front.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((open) => {
      const page = open[0];
      return page ? page.focus() : self.clients.openWindow('/');
    }),
  );
});
