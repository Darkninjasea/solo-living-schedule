/* SOLO LIVING SCHEDULE service worker: keeps the app itself (pages, scripts, styles, fonts) so it
 * opens without a connection. It never stores or answers /api requests: data shown offline
 * comes from the app's own saved screens, and changes go through its offline queue. */
const BUILD = '__BUILD_ID__';
const CACHE = `sls-app-${BUILD}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('sls-app-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Pages: the network first (so a new version shows at once), the kept app when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/').then((hit) => hit || Response.error())),
    );
    return;
  }

  // Scripts, styles, fonts and icons have content hashes or rarely change: kept copy first.
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok && url.pathname.startsWith('/assets/')) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});

// ── Alerts while the app is closed ──────────────────────────────────────────

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // Still shown below: a push must always end in something visible.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'SOLO LIVING SCHEDULE', {
      body: message.body || undefined,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      // The same notification twice replaces itself.
      tag: message.id || 'sls',
      data: { link: message.link || '/notifications' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Only ever a page of this app.
  const url = new URL(event.notification.data?.link || '/', self.location.origin);
  const target = url.origin === self.location.origin ? url.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => 'focus' in w);
      if (!open) return self.clients.openWindow(target);
      open.postMessage({
        type: 'sls-open',
        path: new URL(target).pathname + new URL(target).search,
      });
      return open.focus();
    }),
  );
});
