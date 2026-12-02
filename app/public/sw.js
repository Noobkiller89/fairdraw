// FairDraw Service Worker — PWA offline support
const CACHE = 'fairdraw-v2';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icons/icon-192.webp',
  '/icons/icon-512.webp',
];

// Install: cache core assets
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Activate: clean old caches
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: network first, cache fallback
self.addEventListener('fetch', e => {
  // Exclude non-GET requests immediately
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // [M3.2] Exclude dynamic routes, localhost APIs, and Cloud Functions from Service Worker caching
  if (
    url.hostname.includes('cloudfunctions.net') ||
    url.pathname.startsWith('/cert/') ||
    url.pathname.startsWith('/dash') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.includes('/extractComments') ||
    url.pathname.includes('/checkApifyStatus') ||
    url.pathname.includes('/getResults')
  ) {
    return; // Bypass Service Worker caching entirely, request directly from network
  }
  
  // Skip caching cross-origin requests
  if (!e.request.url.startsWith(self.location.origin)) return;
  
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
