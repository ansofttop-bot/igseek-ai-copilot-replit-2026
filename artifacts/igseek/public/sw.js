const APP_ROOT = new URL('./', self.location.href).pathname;
const SHELL = self.IGSEEK_SHELL; // Embedded by Vite in production; dev push does not need a cache.
const PREFIX = `igseek-shell-v4:${APP_ROOT}:`;
const CACHE_NAME = SHELL && PREFIX + SHELL.entry;
const ICONS = ['favicon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'];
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
// Cache only anonymous, successful public build assets. In particular, never put
// a navigation response in Cache Storage: it may be personalized or a login page.
function cacheable(r) {
  return r.status === 200 && !r.redirected && !/\b(private|no-store)\b/i.test(r.headers.get('cache-control') || '');
}

async function fillShell(cache) {
  const save = async file => {
    const url = APP_ROOT + file;
    const r = await fetch(url, { credentials: 'omit', cache: 'reload', redirect: 'error' });
    const isHtml = (r.headers.get('content-type') || '').toLowerCase().includes('text/html');
    if (!cacheable(r) || isHtml !== (file === SHELL.entry)) throw new Error('Shell not ready');
    await cache.put(url, r);
  };
  // Store HTML last. Its presence means every dependency is available offline.
  await Promise.all(SHELL.files.map(save));
  await save(SHELL.entry);
  await Promise.allSettled(ICONS.map(save));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (SHELL) {
      try { await fillShell(await caches.open(CACHE_NAME)); }
      catch (error) {
        // Never replace a working offline shell with an incomplete update. On a
        // first install a cache failure must not disable Web Push registration.
        if (self.registration.active) throw error;
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    if (SHELL) {
      const old = (await caches.keys()).filter(key => (key.startsWith(PREFIX) && key !== CACHE_NAME)
        || (APP_ROOT === '/' && /^igseek-shell-v\d+$/.test(key)));
      await Promise.all(old.map(key => caches.delete(key)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const r = event.request;
  const url = new URL(r.url);
  if (!SHELL || r.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(APP_ROOT)
    || /(?:^|\/)api(?:\/|$)/.test(url.pathname) || r.headers.has('authorization')
    || r.headers.has('range') || r.destination === 'video') return;

  if (r.mode === 'navigate') {
    // This standalone public document must NEVER fall through to a cached account's SPA.
    if (url.pathname === APP_ROOT + 'animation-demo.html') {
      event.respondWith(fetch(r).catch(() => new Response(
        'Animation demo is offline. Reconnect and reload. / Нет сети. Подключитесь и обновите страницу с анимацией.',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } },
      )));
      return;
    }
    event.respondWith(fetch(r).catch(async () =>
      (await caches.match(APP_ROOT + SHELL.entry, { cacheName: CACHE_NAME }).catch(() => undefined))
        || new Response('IGseek is offline. Reconnect and reload. / Нет сети. Подключитесь и обновите страницу.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })));
    return;
  }
  // Only immutable Vite assets are suitable for cache-first. Other same-origin
  // resources (including user files, plugins and auth endpoints) stay network-only.
  if (url.search || !(url.pathname.startsWith(APP_ROOT + 'assets/') || ICONS.includes(url.pathname.slice(APP_ROOT.length)))) return;
  event.respondWith((async () => {
    const cached = await caches.match(r, { cacheName: CACHE_NAME }).catch(() => undefined);
    if (cached) return cached;
    const response = await fetch(r);
    if (cacheable(response) && !(response.headers.get('content-type') || '').includes('text/html')) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(r, copy)).catch(() => {}));
    }
    return response;
  })());
});
