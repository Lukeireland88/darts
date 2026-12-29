// Offline support for the darts scorer.
//
// Every request goes to the network first and revalidates with the server,
// so a new release shows up on the next load without editing this file.
// The cached copy is used only when the network fails or is too slow.
// Add new app files to PRECACHE so they are stored on the very first visit.

const CACHE = 'oche-darts-v2';
const TIMEOUT_MS = 3000;
const PRECACHE = [
  './',
  'manifest.webmanifest',
  'styles.css',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'js/app.js',
  'js/board.js',
  'js/checkout.js',
  'js/darts.js',
  'js/engine.js',
  'js/parse.js',
  'js/utterance.js',
  'js/voice.js',
];

const abs = (path) => new URL(path, self.registration.scope).href;
const HOME = abs('./');

// Set once a load has fallen back to the cache, so the rest of that load
// comes from the cache too instead of waiting on every file.
let slowUntil = 0;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE.map((p) => new Request(abs(p), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('oche-darts-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Stops the browser reusing its in-memory copy and skipping this worker.
async function fresh(res) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  headers.delete('Expires');
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

function cacheKey(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  if (request.mode === 'navigate') {
    return url.href.split(/[?#]/)[0] === HOME || abs(url.pathname) === abs('index.html') ? HOME : null;
  }
  return url.href;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const key = cacheKey(request);
  if (!key) return;
  event.respondWith(networkFirst(event, key));
});

async function networkFirst(event, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, { ignoreVary: true });

  // 'no-cache' skips the browser's HTTP cache freshness window (10 minutes on GitHub Pages).
  const network = fetch(key, { cache: 'no-cache', credentials: 'same-origin' }).then(async (res) => {
    if (res.redirected) return Response.redirect(res.url, 302);
    if (res.status !== 200) return res;
    const out = await fresh(res);
    await cache.put(key, out.clone()).catch(() => {});
    return out;
  });

  if (!cached) return network;
  event.waitUntil(network.catch(() => {}));

  const isPage = event.request.mode === 'navigate';
  if (!isPage && Date.now() < slowUntil) return fresh(cached);

  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, TIMEOUT_MS, null); });
  try {
    const res = await Promise.race([network, timeout]);
    if (!res) {
      slowUntil = Date.now() + 10000;
      return fresh(cached);
    }
    if (res.status >= 500) return fresh(cached);
    slowUntil = 0;
    return res;
  } catch {
    return fresh(cached);
  } finally {
    clearTimeout(timer);
  }
}
