// Service worker: app-skal för PWA/notiser. Data (today.json) hämtas
// alltid färskt från nätet — cacha aldrig priser/bud.
// OBS: riktig push med stängd app kräver en push-server; den här
// workern visar notiser som sidan själv triggar medan den är öppen.
const CACHE = "pokescalpergang-v111";
const SHELL = ["index.html", "vinted.html", "mix.html", "assets/style.css",
  "assets/category.js", "assets/corrections.js", "assets/android-bridge.js", "assets/app.js", "assets/vinted.js", "assets/firebase-config.js", "assets/auth-chat.js", "assets/scroll-arrows.js", "assets/menu-panel.js", "assets/stale-refresh.js", "assets/proxy-config.js", "assets/realtime-bids.js", "assets/pricecharting.js", "assets/pokemon-search.js", "assets/card-scan.js", "assets/sold.js", "assets/upgrades10.js", "assets/icon.svg?v=20261217pokeball2",
  "assets/icon-maskable.svg?v=20261217pokeball2", "assets/favicon.svg?v=20261217pokeball2",
  "assets/apple-touch-icon.png?v=20261217pokeball2", "assets/icon-192.png?v=20261217pokeball2",
  "assets/icon-512.png?v=20261217pokeball2", "assets/icon-maskable-512.png?v=20261217pokeball2",
  "manifest.webmanifest?v=20261217pokeball2"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"}))))
    .then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin)
    return; // andra sajter (Tradera/Vinted, inkl. deras
            // cookies/sessioner) går alltid direkt mot nätet
  if (url.pathname.includes("/data/")) {
    // Offline (punkt 14): nätet först, senast hämtade data som
    // reserv så listan fungerar utan uppkoppling.
    e.respondWith(fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request, {ignoreSearch: true})));
    return;
  }
  // Skal (HTML/CSS/JS/ikoner): cache först, uppdatera i
  // bakgrunden (stale-while-revalidate). Vid återöppning målas
  // sidan — med laddskärmen — direkt ur cachen i stället för
  // svart skärm medan nätet svarar (Robin 2026-12-19). Ny
  // version slår igenom vid nästa laddning; data ovan hämtas
  // fortfarande alltid färskt från nätet.
  // Exakt träff först (cache-bustad ?v=), annars samma fil utan
  // query (precachade skalet) så första målningen aldrig väntar.
  e.respondWith(caches.match(e.request)
    .then(exact => exact || caches.match(e.request, {ignoreSearch: true}))
    .then(cached => {
    const network = fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    });
    if (cached) {
      e.waitUntil(network.catch(() => {}));
      return cached;
    }
    return network;
  }));
});
function notificationListingUrl(value){
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return "";
    const tradera = ["tradera.com", "www.tradera.com"].includes(url.hostname) && /^\/item\//.test(url.pathname);
    const vinted = ["vinted.se", "www.vinted.se"].includes(url.hostname) && /^\/items\//.test(url.pathname);
    if (!tradera && !vinted) return "";
    url.protocol = "https:";
    return url.href;
  } catch { return ""; }
}
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const data = e.notification.data || {};
  const url = notificationListingUrl(data.url);
  // Öppna exakt annons direkt, även om PWA:n redan är öppen.
  if (url) {
    e.waitUntil(clients.openWindow(url));
    return;
  }
  // Äldre notiser utan annonslänk får bara öppna appen.
  const page = ["index.html", "vinted.html", "mix.html"].includes(data.url) ? data.url : "index.html";
  e.waitUntil(clients.matchAll({type: "window"}).then(list => {
    for (const client of list) if ("focus" in client) return client.focus();
    return clients.openWindow(page);
  }));
});
