// Caches the app so it opens instantly and works offline. Bump VERSION when files change.
const VERSION = 'bookshelf-v29';
const SHELL = ['./', 'index.html', 'styles.css?v=29', 'app.js?v=29', 'config.js?v=29', 'manifest.webmanifest', 'vendor/firebase.js?v=29', 'vendor/barcode-detector.js', 'vendor/zxing_reader.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // lookups and covers go to the network
  // Network first for the app itself so updates arrive; cache as fallback offline.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
