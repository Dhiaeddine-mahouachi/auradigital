/* AuraDigital Admin service worker.
 *
 * Security rules:
 *  - /api/* requests are never intercepted or cached (customer and financial
 *    data always come from the network, with the server's no-store headers).
 *  - Only static shell files under /admin/ are cached, and only 200 same-origin
 *    responses. HTML is cached for offline start-up only; it contains no data.
 *  - Caches are versioned; old versions are deleted on activate.
 *  - A new version waits until the user accepts the update (SKIP_WAITING).
 *  - On logout the page sends PURGE and every admin cache is deleted.
 */
const VERSION = "admin-v2-20261206-1";
const CACHE = "aura-admin-shell-" + VERSION;
const PRECACHE = [
  "/admin/offline.html",
  "/admin/mobile-shell.css?v=20261206",
  "/admin/icons/icon-192.png",
];
const STATIC = /\.(?:js|css|png|webp|svg|woff2?|webmanifest)$/i;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("aura-admin-shell-") && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.origin && event.origin !== self.location.origin) return;
  const type = event.data && event.data.type;
  if (type === "SKIP_WAITING") self.skipWaiting();
  if (type === "PURGE") event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("aura-admin-shell-")).map(key => caches.delete(key)))));
});

function cacheable(request, url) {
  if (request.method !== "GET" || url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (!url.pathname.startsWith("/admin/")) return false;
  return request.mode === "navigate" || STATIC.test(url.pathname);
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (!cacheable(request, url)) return; // browser handles it normally (all API traffic)
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic" && !response.headers.has("Set-Cookie")) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match("/admin/offline.html")) || Response.error();
      return Response.error();
    }
  })());
});
