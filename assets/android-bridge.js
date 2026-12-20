// Android-appen (APK:n i android/): nativ notisbrygga.
//
// I en WebView saknas Notification-API:t helt, så sidans notiser
// (5 min kvar, favoritträff, prislarm, nya fynd) skulle tyst utebli.
// Finns bryggan window.PokeScalperGangAndroid (bara i APK:n) läggs en
// Notification-shim ovanpå den, och ⭐ Följer/favoriter synkas till
// appen så bakgrundsjobbet kan notifiera även med appen stängd.
// I vanlig webbläsare gör filen ingenting.
(function () {
  var bridge = window.PokeScalperGangAndroid;
  if (!bridge) return;

  window.__psgAndroid = true;
  // Annonslänk i notisen: annonsprofilen i appen först (Robin
  // 2026-12-20) — skicka djup-länk #annons=<url> till appen i
  // stället för annonsen direkt. Fungerar med befintlig APK:
  // MainActivity laddar URL:en i WebViewn.
  function profileUrl(url) {
    try {
      var u = new URL(url);
      if (!/(^|\.)(tradera\.com|vinted\.[a-z]+)$/.test(u.hostname) ||
          !/^\/(item|items)\/\d+/.test(u.pathname)) return url;
      var dir = location.pathname.replace(/[^/]*$/, "");
      var page = /mix\.html$/.test(location.pathname) ? "mix.html"
        : /vinted\./.test(u.hostname) ? "vinted.html" : "index.html";
      return location.origin + dir + page +
        "#annons=" + encodeURIComponent(url);
    } catch (e) { return url; }
  }
  window.__psgNotify = function (title, body, url) {
    try { bridge.notify(String(title || ""), String(body || ""),
      profileUrl(String(url || ""))); return true; }
    catch (e) { return false; }
  };

  if (!window.Notification) {
    var Shim = function (title, opts) {
      window.__psgNotify(title, (opts && opts.body) || "",
        (opts && opts.data && opts.data.url) || "");
    };
    Object.defineProperty(Shim, "permission", {
      get: function () {
        try { return bridge.permissionState(); } catch (e) { return "default"; }
      }
    });
    Shim.requestPermission = function () {
      try { bridge.requestNotifications(); } catch (e) {}
      return Promise.resolve(Shim.permission);
    };
    window.Notification = Shim;
  }

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch (e) { return fallback; }
  }
  function sync() {
    try {
      bridge.syncState(JSON.stringify({
        marks: readJson("pokemon-tradera-marks-v1", {}),
        vintedMarks: readJson("pokemon-vinted-marks-v1", {}),
        markedCards: readJson("pokemon-tradera-marked-cards-v1", {}),
        favorites: readJson("pokemon-tradera-favorites-v1", []),
        newDeal: localStorage.getItem("pokemon-newdeal-notify-v1") !== "0"
      }));
    } catch (e) {}
  }
  sync();
  setInterval(sync, 30000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) sync();
  });
})();
