/* Gironza service worker (registered only when the app is opened, never in the demo). */
const VERSION = '__VERSION__';
const SHELL = `gironza-shell-${VERSION}`;
const ASSETS = `gironza-assets-${VERSION}`;
const PRECACHE = __PRECACHE__;
const scopeUrl = path => new URL(path, self.registration.scope).toString();

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(PRECACHE.map(scopeUrl))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('gironza-') && key !== SHELL && key !== ASSETS).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const isHashedAsset = url => /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(url.pathname) || url.pathname.includes('/icons/');

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only this site's own files; AI routes and other hosts go straight to the network.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL).then(cache => cache.put(scopeUrl('./'), copy));
          }
          return response;
        })
        .catch(() => caches.match(scopeUrl('./')).then(cached => cached || Response.error())),
    );
    return;
  }

  if (isHashedAsset(url)) {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(ASSETS).then(cache => cache.put(request, copy));
        }
        return response;
      })),
    );
    return;
  }

  event.respondWith(fetch(request).catch(() => caches.match(request).then(cached => cached || Response.error())));
});
