// SOLO LIVING SCHEDULE service worker: lets the app open and work with no internet.
const VERSION = '__VERSION__';
const APP_CACHE = `sls-app-${VERSION}`;
const PRECACHE = __PRECACHE__;
const SCOPE = new URL('./', self.location.href).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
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
            .filter((k) => k.startsWith('sls-app-') && k !== APP_CACHE)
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

  if (url.origin !== self.location.origin) return;

  // The page itself: try the network first so updates arrive, fall back to the saved copy offline.
  // Only the app's own page is kept; opening any other file directly goes to the network.
  if (req.mode === 'navigate') {
    if (url.pathname !== SCOPE && url.pathname !== `${SCOPE}index.html`) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put('./', copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match('./', { cacheName: APP_CACHE, ignoreVary: true })
            .then((r) => r || caches.match(req, { ignoreVary: true })),
        ),
    );
    return;
  }

  // Built files have unique names, so the saved copy is always right.
  event.respondWith(
    // Hosts may add Vary headers (Origin, Accept-Encoding); the files never change, so ignore them.
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
