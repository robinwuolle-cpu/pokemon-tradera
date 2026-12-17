// Service worker: app-skal för PWA/notiser. Data (today.json) hämtas
// alltid färskt från nätet — cacha aldrig priser/bud.
// OBS: riktig push med stängd app kräver en push-server; den här
// workern visar notiser som sidan själv triggar medan den är öppen.
const CACHE = "pokemon-tradera-v3";
const SHELL = ["index.html", "vinted.html", "assets/style.css",
  "assets/app.js", "assets/vinted.js", "assets/icon.svg",
  "assets/icon-maskable.svg", "assets/favicon.svg",
  "assets/apple-touch-icon.png", "assets/icon-192.png",
  "assets/icon-512.png", "assets/icon-maskable-512.png",
  "manifest.webmanifest"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))
    .then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.includes("/data/"))
    return; // data alltid från nätet
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
    return res;
  }).catch(() => caches.match(e.request)));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({type: "window"}).then(list => {
    for (const client of list) if ("focus" in client) return client.focus();
    return clients.openWindow("index.html");
  }));
});
