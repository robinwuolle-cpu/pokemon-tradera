// Gammal data (>2 timmar, åldersvarningen i statusraden): erbjud
// uppdatering direkt i sidan i stället för att bara varna.
// Knappen hämtar datafilen på nytt (cache-bustad) och jämför
// generatedAt med den som visas: finns nyare data laddas sidan om
// så bud/maxbud räknas på den; annars har servern (GitHub Actions,
// Tradera ~var 30:e minut, Vinted varje timme) inte hämtat ännu —
// då kollas det automatiskt var 60:e sekund och sidan laddas om
// så fort ny data landar, utan att Robin behöver trycka igen.
// Har Robin tryckt "Uppdatera nu" visas varken bannern eller
// åldersvarningen i statusraden igen på en halvtimme (sparas i
// localStorage, gäller alla tre sidorna och överlever omladdning)
// — efter trycket är båda texterna irrelevant information, även
// om de är sanna. Bakgrundskollen fortsätter ändå, så sidan
// laddas fortfarande om själv när ny data landar; är datan
// fortfarande gammal efter halvtimmen kommer båda tillbaka.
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
  var wakeTimer = null;
  // Statusraden skrivs av app.js/vinted.js (åldersvarning + ev.
  // andra varningar i samma text). Åldersvarningen lindas in i
  // en egen span så den kan döljas under nedtystningen medan
  // andra varningar syns kvar, och visas igen när halvtimmen
  // gått. Skriver appen en ny statusrad försvinner spanen och
  // den nya texten bearbetas på nytt.
  var staleActive = false;   // senaste app-status hade åldersvarning
  var AGE_RE = /⚠️\s*(?:Tradera-datan|Vinted-datan|Datan) är \d+ timmar gammal \(uppdaterad [^)]*\) — bud\/maxbud kan vara inaktuella\.|⚠️\s*(?:Tradera-datan|Datan) är från \d{4}-\d{2}-\d{2} \(uppdaterad [^)]*\) — dagens auktioner har inte hämtats än, sidan laddas om själv när de landar\.|Annonserna är äldre än två timmar\. Kontrollera aktuellt pris och tillgänglighet på Vinted\.|Annonserna är äldre än två timmar\./g;
  function hideUntil() {
    try { return +localStorage.getItem(HIDE_KEY) || 0; }
    catch (e) { return 0; }
  }
  function suppressed() {
    return Date.now() < hideUntil();
  }
  function wrapAgeWarning(st) {
    var raw = st.textContent || "";
    var frag = document.createDocumentFragment();
    var last = 0, m;
    AGE_RE.lastIndex = 0;
    while ((m = AGE_RE.exec(raw))) {
      if (m.index > last)
        frag.appendChild(document.createTextNode(raw.slice(last, m.index)));
      var span = document.createElement("span");
      span.className = "stale-age-warning";
      span.textContent = m[0];
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (!last) return;  // inget känt format: rör inte texten
    if (last < raw.length)
      frag.appendChild(document.createTextNode(raw.slice(last)));
    st.textContent = "";
    st.appendChild(frag);
  }

  function statusEl() { return document.getElementById("status"); }
  function isStaleText(t) {
    return /timmar gammal|äldre än två timmar|dagens auktioner har inte hämtats än/.test(t || "");
  }
  // Statusraden skriver "(uppdaterad 2026-12-18 06:44:08)" — plocka
  // ut den så vi vet vilken datageneration som visas.
  function parseShown(t) {
    // Per källa: Mix kan ha två varningar med olika tider. Samma
    // tid för båda gav omladdningsloop var 60:e s när ena källan
    // var gammal och andra färsk.
    var re = /(Tradera|Vinted)-datan[^()]*\(uppdaterad (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/g, m, any = false;
    while ((m = re.exec(t || ""))) {
      var ms = new Date(m[2] + "T" + m[3]).getTime();
      if (isFinite(ms) && !shownAt[m[1]]) { shownAt[m[1]] = ms; any = true; }
    }
    if (any || SOURCES.length !== 1) return;
    m = /uppdaterad (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(t || "");
    if (!m) return;
    var ms2 = new Date(m[1] + "T" + m[2]).getTime();
    if (isFinite(ms2) && !shownAt[SOURCES[0][0]]) shownAt[SOURCES[0][0]] = ms2;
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
      catch (e) { /* privat läge: texterna göms bara i den här vyn */ }
      // Dölj banner + åldersvarning direkt — efter trycket är de
      // irrelevant information. Bakgrundskollen kör vidare och
      // laddar om sidan själv om nyare data finns/landar.
      sync();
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
          // Laddskärmen direkt, ingen svart skärm under omladdningen.
          if (window.__pokeShowLoading) window.__pokeShowLoading();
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
        // Inget besked visas efter manuellt tryck: banner och
        // åldersvarning är redan dolda en halvtimme (se HIDE_KEY),
        // och finns nyare data laddas sidan om ovan.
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
    var spans = st.querySelectorAll(".stale-age-warning");
    if (!spans.length) {
      // Ny statusrad från appen (vår span saknas): bedöm den och
      // linda in åldersvarningen om datan är gammal.
      staleActive = isStaleText(st.textContent);
      parseShown(st.textContent);
      if (staleActive) {
        wrapAgeWarning(st);
        spans = st.querySelectorAll(".stale-age-warning");
      }
    }
    if (staleActive && suppressed()) {
      // Nedtystat en halvtimme efter tryck: dölj både bannern
      // och åldersvarningen (andra varningar i statusraden
      // behålls). Bakgrundskollen fortsätter, och båda texterna
      // får komma tillbaka när halvtimmen gått om datan
      // fortfarande är gammal.
      if (banner) banner.style.display = "none";
      spans.forEach(function (s) { s.style.display = "none"; });
      startPolling();
      var wait = hideUntil() - Date.now();
      if (wait > 0 && !wakeTimer)
        wakeTimer = setTimeout(function () { wakeTimer = null; sync(); },
          wait + 50);
    } else if (staleActive) {
      // Halvtimmen har gått (eller inget tryck ännu): visa
      // åldersvarningen och bannern igen, och börja kolla direkt
      // så sidan vaknar av sig själv när nästa serverhämtning
      // landar, även utan knapptryck.
      spans.forEach(function (s) { s.style.display = ""; });
      if (ensureBanner()) banner.style.display = "flex";
      startPolling();
    } else {
      if (banner) banner.style.display = "none";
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
      if (document.visibilityState === "visible" && staleActive) check(false);
    });
    sync();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
