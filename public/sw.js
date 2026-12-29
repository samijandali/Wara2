// Wara2 service worker: lets the app open with no connection.
// The app shell is fetched from the network first (so a deploy shows up on the
// next load) and falls back to the cached copy offline. /api is never cached.
const CACHE = "wara2-shell-v9";
const SHELL = ["/", "/index.html", "/app.css", "/logic.js", "/games.js", "/event-logic.js", "/event-views.js", "/app.js", "/vendor/qrcode.js", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png",
  "/fonts/lalezar-latin.woff2", "/fonts/lalezar-arabic.woff2", ...[400, 600, 700, 800].flatMap((x) => [`/fonts/baloo-latin-${x}.woff2`, `/fonts/baloo-arabic-${x}.woff2`])];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("wara2-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith("/api/")) return;

  if (url.origin !== location.origin) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        // never cache the login page a signed-out visit gets redirected to
        if (res.ok && !res.redirected && !url.pathname.startsWith("/login")) {
          const copy = res.clone(); // clone now, before the page reads the body
          caches.open(CACHE).then((c) => c.put(req.mode === "navigate" ? "/index.html" : req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (req.mode === "navigate" ? caches.match("/index.html") : Response.error()))
  );
});
