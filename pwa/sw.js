// The service worker: it keeps this build's files on the device, so the installed app (and the web page)
// opens and plays offline once it has loaded. `npm run build` writes it to dist/sw.js with this build's
// cache name and file list in place of the two names below (the offlineCache plugin in vite.config.ts).
// The dev server has no service worker: src/main.ts registers it in a production build only.
//
// The page comes from the network when there is one, so a new build shows on the next load as it always
// has; the cached page is for when there is none. The scripts, styles and icons never change under a
// name (a new build gives them new names), so they come from the cache first. A new build's worker takes
// over at once and drops the caches of older builds.

/* global __CACHE__, __FILES__ */
const CACHE = __CACHE__;
/** this build's files, relative to the worker: the page first */
const FILES = __FILES__;
const PAGE = FILES[0];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('court-feel-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // a quick-start link (?mode=serve) is the same page
    e.respondWith(fetch(req).catch(() => caches.match(PAGE, { cacheName: CACHE }).then((hit) => hit ?? Response.error())));
    return;
  }
  e.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit ?? fetch(req)));
});
