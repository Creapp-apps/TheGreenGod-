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

// Avisos push: el servidor manda { title, body, url, tag }. Nunca llevan el contenido de los mensajes.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // aviso sin formato: se muestra el genérico
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Novedades en el panel";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/api/pwa-icon?s=192",
      badge: "/api/pwa-icon?s=192",
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/admin" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/admin";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ("focus" in w) {
          if ("navigate" in w) w.navigate(url).catch(() => {});
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
