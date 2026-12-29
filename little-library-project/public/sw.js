/*
 * The Little Library — Version 6 service worker.
 *
 * Strategy:
 *  - App shell / navigations: network-first, cached "/" as the offline entry point.
 *  - Hashed static assets (Next.js, Vite, fonts): stale-while-revalidate.
 *  - Structured API reads: network-first with JSON cache fallback (IndexedDB is
 *    the authoritative offline store for collections and mutations).
 *  - Cover images and notebook attachments: cache-first, with explicit caching
 *    via CACHE_URLS when a file is saved while offline.
 *  - Mutations, auth, backup and external catalogue searches are never cached.
 */

const VERSION = 'v6';
const CACHE_SHELL = `little-library-${VERSION}-shell`;
const CACHE_ASSETS = `little-library-${VERSION}-assets`;
const CACHE_API = `little-library-${VERSION}-api`;
const CACHE_MEDIA = `little-library-${VERSION}-media`;
const ALL_CACHES = [CACHE_SHELL, CACHE_ASSETS, CACHE_API, CACHE_MEDIA];
const MAX_MEDIA_ENTRIES = 150;
const MAX_API_ENTRIES = 80;

const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon.svg',
  '/icon-maskable.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
];

const NO_CACHE_API = /^\/api\/(auth|backup|catalog|health|sync)\//;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('little-library-') && !ALL_CACHES.includes(key)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function isMediaUrl(url) {
  return (
    /^\/api\/uploads\/(covers|notebook)\//.test(url.pathname) ||
    /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(url.pathname) ||
    /^https:\/\/covers\.openlibrary\.org\//.test(url.href)
  );
}

function isStaticAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/_next/static/') ||
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/@fs/') ||
      url.pathname.startsWith('/node_modules/') ||
      /\.(css|js|mjs|woff2?|ttf|ico|map)$/i.test(url.pathname))
  );
}

function isApiUrl(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/api/');
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function putInCache(cacheName, request, response) {
  if (response.status !== 200 && response.type !== 'opaque') return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
    if (cacheName === CACHE_MEDIA) await trimCache(cacheName, MAX_MEDIA_ENTRIES);
    if (cacheName === CACHE_API) await trimCache(cacheName, MAX_API_ENTRIES);
  } catch {
    // Quota exceeded or an opaque/unsupported response: caching is best-effort.
  }
}

async function networkFirst(request, cacheName, fallbackFactory) {
  try {
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') await putInCache(cacheName, request, response);
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallbackFactory) return fallbackFactory();
    return Response.error();
  }
}

async function staleWhileRevalidate(event, request, cacheName) {
  const cached = await caches.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) return putInCache(cacheName, request, response);
      return undefined;
    })
    .catch(() => undefined);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  try {
    const response = await fetch(request);
    if (response.ok) await putInCache(cacheName, request, response);
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin && !isMediaUrl(url)) return;
  if (request.headers.has('range')) return;
  if (url.pathname.startsWith('/@vite/') || url.pathname.startsWith('/__nextjs') || url.pathname.includes('hot-update')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      networkFirst(request, CACHE_SHELL, async () => (await caches.match('/')) || Response.error()),
    );
    return;
  }

  if (isApiUrl(url)) {
    if (NO_CACHE_API.test(url.pathname) || url.pathname === '/api/sync/state') {
      event.respondWith(fetch(request).catch(() => jsonOfflineError()));
      return;
    }
    if (isMediaUrl(url)) {
      event.respondWith(networkFirst(request, CACHE_MEDIA));
      return;
    }
    event.respondWith(
      networkFirst(request, CACHE_API, async () => {
        const cached = (await caches.match(request)) || (await caches.match(url.pathname));
        if (cached) return cached;
        return jsonOfflineError();
      }),
    );
    return;
  }

  if (isMediaUrl(url)) {
    event.respondWith(
      networkFirst(request, CACHE_MEDIA, async () => (await caches.match(request)) || Response.error()),
    );
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(event, request, CACHE_ASSETS));
  }
});

function jsonOfflineError() {
  return new Response(
    JSON.stringify({ detail: 'You are offline. Showing the last synchronized copy stored on this device.' }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    },
  );
}

self.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (message.type === 'CLEAR_CACHE') {
    event.waitUntil(Promise.all(ALL_CACHES.map((name) => caches.delete(name))));
    return;
  }
  if (message.type === 'CACHE_URLS' && Array.isArray(message.urls)) {
    event.waitUntil(
      Promise.all(
        message.urls
          .filter((value) => typeof value === 'string')
          .slice(0, 40)
          .map(async (value) => {
            const request = new Request(value, { credentials: 'same-origin' });
            if (await caches.match(request)) return;
            try {
              const response = await fetch(request);
              if (response.ok || response.type === 'opaque') {
                await putInCache(CACHE_MEDIA, request, response);
              }
            } catch {
              // The URL will be cached on the next successful connection.
            }
          }),
      ),
    );
  }
});
