const CACHE = 'savebank-app-v1';
const PRECACHE = [
  '/favicon.svg',
  '/js/user-app.js',
  '/app/manifest.webmanifest',
  '/app/icon-192.png',
  '/app/icon-512.png',
  '/app/icon-maskable-512.png',
  '/app/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => undefined)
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
            .filter((key) => key.startsWith('savebank-app-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function offlineResponse() {
  return new Response(
    '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · SaveBanking</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#081b33;color:#e0f2fe;font-family:system-ui,sans-serif;text-align:center;padding:24px"><div><h1 style="font-size:22px;margin:0 0 8px">Kamu sedang offline</h1><p style="margin:0;color:#93c5fd;font-size:14px;line-height:1.5">Sambungkan kembali internet untuk membuka SaveBanking dan mencatat pengeluaran.</p></div></body></html>',
    {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  );
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/_astro/') ||
    pathname.startsWith('/app/') ||
    pathname.startsWith('/js/') ||
    pathname === '/favicon.svg' ||
    pathname === '/favicon.ico'
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch (err) {
    return offlineResponse();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/login') || url.pathname.startsWith('/setup')) {
    return;
  }
  if (url.pathname === '/app-sw.js') return;

  if (request.mode === 'navigate') {
    if (url.pathname !== '/app' && url.pathname !== '/app/' && !url.pathname.startsWith('/app/')) return;
    event.respondWith(
      fetch(request).catch(() => offlineResponse()),
    );
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
