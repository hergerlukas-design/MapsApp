/**
 * Offline shell. Only this app's own files are cached; Mapbox's terms don't allow storing its tiles.
 * The file list and version are filled in at build time, see vite.config.js.
 */
const CACHE = 'mapsapp-__VERSION__';
const FILES = self.__FILES__;
const SHELL = new URL('./', self.location).href;
// Some servers send `Vary: Origin`, which would hide cached scripts from their own page
const fromCache = (request) => caches.match(request, { ignoreVary: true });

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Other projects on the same github.io address have their own caches
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mapsapp-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(SHELL)) return;
  if (request.mode === 'navigate') {
    // Always prefer the latest version, but start without a connection too
    event.respondWith(fetch(request).catch(() => fromCache(SHELL)));
    return;
  }
  event.respondWith(fromCache(request).then((hit) => hit ?? fetch(request)));
});
