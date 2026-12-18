// Gammal data (>2 timmar, åldersvarningen i statusraden): erbjud
// uppdatering direkt i sidan i stället för att bara varna.
// Knappen hämtar datafilen på nytt (cache-bustad) och jämför
// generatedAt med den som visas: finns nyare data laddas sidan om
// så bud/maxbud räknas på den; annars har servern (GitHub Actions,
// Tradera ~var 30:e minut, Vinted varje timme) inte hämtat ännu —
// då kollas det automatiskt var 60:e sekund och sidan laddas om
// så fort ny data landar, utan att Robin behöver trycka igen.
// Har Robin tryckt "Uppdatera nu" visas bannern inte igen på en
// halvtimme (sparas i localStorage, gäller alla tre sidorna och
// överlever omladdning) — bakgrundskollen fortsätter ändå, så
// sidan laddas fortfarande om själv när ny data landar.
// Realtidsbud per kort går inte härifrån: Traderas API kräver
// X-App-Id + X-App-Key på ALLA anrop, och nyckeln får aldrig ligga
// i frontend (vem som helst kunde läsa den). Det kräver en
// serverproxy (t.ex. Cloud Function) som håller nyckeln.
(function () {
  "use strict";
  var page = location.pathname.split("/").pop() || "index.html";
  var SOURCES = page === "vinted.html"
    ? [["Vinted", "data/vinted.json"]]
    : page === "mix.html"
      ? [["Tradera", "data/today.json"], ["Vinted", "data/vinted.json"]]
      : [["Tradera", "data/today.json"]];
  var shownAt = {};   // källa -> generatedAt (ms) som sidan visar
  var banner = null, msg = null, btn = null;
  var polling = false, checking = false;
  var HIDE_KEY = "pokemon-tradera-stale-refresh-hide-until";
  var HIDE_MS = 30 * 60 * 1000;
  var feedbackUntil = 0;  // visa resultatet kort efter knapptryck
  var wakeTimer = null;
  function hideUntil() {
    try { return +localStorage.getItem(HIDE_KEY) || 0; }
    catch (e) { return 0; }
  }
  function suppressed() {
    return Date.now() < hideUntil() && Date.now() >= feedbackUntil;
  }

  function statusEl() { return document.getElementById("status"); }
  function isStaleText(t) {
    return /timmar gammal|äldre än två timmar/.test(t || "");
  }
  // Statusraden skriver "(uppdaterad 2026-12-18 06:44:08)" — plocka
  // ut den så vi vet vilken datageneration som visas.
  function parseShown(t) {
    var m = /uppdaterad (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(t || "");
    if (!m) return;
    var ms = new Date(m[1] + "T" + m[2]).getTime();
    if (!isFinite(ms)) return;
    for (var i = 0; i < SOURCES.length; i++)
      if (!shownAt[SOURCES[i][0]]) shownAt[SOURCES[i][0]] = ms;
  }
  function ensureBanner() {
    if (banner) return banner;
    var st = statusEl();
    if (!st) return null;
    banner = document.createElement("div");
    banner.id = "staleRefresh";
    banner.setAttribute("role", "status");
    banner.style.cssText = "max-width:1200px;margin:0 auto 16px;padding:12px 16px;" +
      "border:1px solid #8a6d1f;border-radius:12px;background:rgba(255,193,7,.08);" +
      "display:flex;flex-wrap:wrap;gap:10px;align-items:center";
    msg = document.createElement("span");
    msg.textContent = "Datan är gammal — buden kan ha ändrats sedan dess.";
    btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "🔄 Uppdatera nu";
    btn.style.cssText = "padding:8px 14px;border-radius:999px;border:0;" +
      "background:#f5c542;color:#14161c;font-weight:700;cursor:pointer";
    btn.addEventListener("click", function () {
      try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_MS)); }
      catch (e) { /* privat läge: bannern göms bara i den här vyn */ }
      check(true);
    });
    banner.appendChild(msg);
    banner.appendChild(btn);
    st.after(banner);
    return banner;
  }
  function setMsg(t) { if (msg) msg.textContent = t; }
  function fetchGenerated(url) {
    return fetch(url + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        var ms = d && d.generatedAt ? new Date(d.generatedAt).getTime() : NaN;
        return isFinite(ms) ? ms : null;
      });
  }
  function check(manual) {
    if (checking) return;
    checking = true;
    if (btn) { btn.disabled = true; btn.textContent = "Hämtar…"; }
    Promise.allSettled(SOURCES.map(function (s) { return fetchGenerated(s[1]); }))
      .then(function (results) {
        checking = false;
        if (btn) { btn.disabled = false; btn.textContent = "🔄 Uppdatera nu"; }
        var newer = false, anyOk = false;
        results.forEach(function (r, i) {
          if (r.status !== "fulfilled" || r.value == null) return;
          anyOk = true;
          var name = SOURCES[i][0];
          if (!shownAt[name]) shownAt[name] = r.value;
          else if (r.value > shownAt[name] + 1000) newer = true;
        });
        if (newer) {
          setMsg("Ny data hittad — laddar om med senaste buden…");
          location.reload();
          return;
        }
        var now = new Date().toLocaleTimeString("sv-SE",
          { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        if (!anyOk) {
          setMsg("Kunde inte hämta data just nu (" + now + ") — försöker igen automatiskt var 60:e sekund.");
        } else {
          setMsg("Ingen nyare data på servern ännu (kollat " + now + "). " +
            "Servern hämtar Tradera ungefär var 30:e minut och Vinted varje timme; " +
            "sidan laddas om automatiskt så fort ny data landar.");
        }
        if (manual) {
          // Visa beskedet några sekunder, göm sedan bannern i
          // en halvtimme (se HIDE_KEY).
          feedbackUntil = Date.now() + 4000;
          sync();
          setTimeout(sync, 4100);
        }
        startPolling();
      });
  }
  function startPolling() {
    if (polling) return;
    polling = true;
    setInterval(function () {
      if (document.visibilityState === "visible") check(false);
    }, 60 * 1000);
  }
  function sync() {
    var st = statusEl();
    if (!st) return;
    parseShown(st.textContent);
    if (isStaleText(st.textContent) && !suppressed()) {
      if (ensureBanner()) banner.style.display = "flex";
      // Börja kolla direkt så sidan vaknar av sig själv när
      // nästa serverhämtning landar, även utan knapptryck.
      startPolling();
    } else {
      if (banner) banner.style.display = "none";
      if (isStaleText(st.textContent)) {
        // Gammal data men bannern är nedtystad en halvtimme:
        // bakgrundskollen fortsätter, och bannern får komma
        // tillbaka när halvtimmen gått om datan fortfarande är
        // gammal.
        startPolling();
        var wait = hideUntil() - Date.now();
        if (wait > 0 && !wakeTimer)
          wakeTimer = setTimeout(function () { wakeTimer = null; sync(); },
            wait + 50);
      }
    }
  }
  function init() {
    var st = statusEl();
    if (!st) return;
    new MutationObserver(sync).observe(st,
      { childList: true, characterData: true, subtree: true });
    // Tillbaka till appen med gammal data: kolla direkt i stället
    // för att vänta på nästa 60-sekunderspoll (iOS pausar timers).
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" &&
          isStaleText(statusEl() && statusEl().textContent)) check(false);
    });
    sync();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
