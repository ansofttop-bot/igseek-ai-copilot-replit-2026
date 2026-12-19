const CACHE_NAME = 'igseek-shell-v3';
// The payload never contains email bodies or OAuth data.
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* invalid push */ }
  event.waitUntil(self.registration.showNotification(payload.title || 'IGseek', {
    body: payload.body || 'Откройте помощника IGseek.',
    icon: `${APP_ROOT}pwa-192x192.png`,
    tag: payload.tag || 'igseek-assistant-briefing',
    data: { url: payload.url || `${APP_ROOT}app?assistant=1` },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = new URL(`${APP_ROOT}app?assistant=1`, self.location.origin);
  try {
    const candidate = new URL(event.notification.data?.url, self.location.origin);
    if (candidate.origin === self.location.origin) target = candidate;
  } catch { /* default same-origin target */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
    const existing = windows.find(client => new URL(client.url).origin === target.origin);
    if (existing) { await existing.navigate(target.href); return existing.focus(); }
    return self.clients.openWindow(target.href);
  }));
});
const APP_ROOT = new URL('./', self.location.href).pathname;
const OFFLINE_ASSETS = [
  APP_ROOT,
  `${APP_ROOT}favicon.svg`,
  `${APP_ROOT}pwa-192x192.png`,
  `${APP_ROOT}pwa-512x512.png`,
  `${APP_ROOT}pwa-maskable-512x512.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    // A missing icon or an offline page must not prevent push registration.
    caches.open(CACHE_NAME).then(cache => Promise.allSettled(OFFLINE_ASSETS.map(url => cache.add(url))))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key.startsWith('igseek-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.headers.has('range') || request.destination === 'video' || request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || (await caches.match(APP_ROOT))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
