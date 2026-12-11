// Service worker mínimo: hace instalable la app y muestra un aviso si se abre sin conexión.
// A propósito NO guarda en caché páginas ni datos del panel (conversaciones, datos de salud): todo va siempre a la red.
const OFFLINE_URL = "/offline.html";
const CACHE = "shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE_URL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return; // todo lo demás, directo a la red
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
});
