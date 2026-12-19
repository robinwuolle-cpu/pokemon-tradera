// Realtidsbud via serverproxy (Robin valde serverproxy 2026-12-19).
//
// Traderas API kräver X-App-Id + X-App-Key på alla anrop och nyckeln
// får aldrig ligga i frontend — därför går anropen via Cloud
// Functionen i functions/ (nyckel i Secret Manager, inloggning
// krävs, se PROXY-SETUP.md). Tills funktionen är deployad backar
// det här av tyst med växande paus; sidan visar serverhämtad data
// som förut.
//
// Bara kort som faktiskt syns på skärmen pollas (Traderas tak är
// 10 000 anrop/24 h per metod och det finns ingen batch-endpoint):
// var 12:e sekund, var 6:e när ett synligt kort slutar inom
// 10 minuter. Proxyn cachar dessutom 10 s per annons. Buden
// uppdateras på plats i korten (app.js poketraderaApplyLiveBids) —
// ingen omritning, scrollen flyttas inte och listan sorteras inte om
// under fingret; nästa vanliga datauppdatering sorterar som förut.
(function () {
  "use strict";
  var url = window.POKETRADERA_PROXY_URL;
  if (!url) return;
  var grid = document.getElementById("grid");
  if (!grid || !("IntersectionObserver" in window)) return;

  var visible = new Map();   // annons-id -> sluttid (ms)
  var timer = null;
  var failures = 0;
  var inFlight = false;

  function idOf(article) {
    var key = article.getAttribute("data-key") || "";
    if (key.indexOf("vinted:") === 0) return null;   // Mix: bara Tradera
    var raw = key.indexOf("tradera:") === 0 ? key.slice(8) : key;
    var id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  }
  function endOf(article) {
    var badge = article.querySelector("[data-end]");
    var t = badge ? new Date(badge.getAttribute("data-end")).getTime() : NaN;
    return Number.isFinite(t) ? t : Infinity;
  }

  var io = new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var id = idOf(entries[i].target);
      if (id == null) continue;
      if (entries[i].isIntersecting) visible.set(id, endOf(entries[i].target));
      else visible.delete(id);
    }
    schedule(400);
  }, {rootMargin: "200px 0px"});

  var observed = new Set();
  function observeAll() {
    var current = new Set(grid.querySelectorAll("article.card[data-key]"));
    observed.forEach(function (a) {
      if (!current.has(a)) { io.unobserve(a); observed.delete(a); }
    });
    current.forEach(function (a) {
      if (!observed.has(a)) { observed.add(a); io.observe(a); }
    });
  }
  new MutationObserver(observeAll).observe(grid, {childList: true});
  observeAll();

  function nextDelay() {
    if (failures) return Math.min(300000, 30000 * Math.pow(2, failures - 1));
    var soon = false, now = Date.now();
    visible.forEach(function (end) { if (end - now < 10 * 60 * 1000) soon = true; });
    return soon ? 6000 : 12000;
  }
  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(function () { timer = null; poll(); }, ms);
  }

  async function poll() {
    if (inFlight || document.visibilityState !== "visible" || !visible.size) {
      schedule(nextDelay());
      return;
    }
    // Närmast avslut först (de buden rör sig), avslutade för mer än
    // 10 minuter sedan pollas inte — slutpriset är redan hämtat då
    // och kvoten (10 000/dygn) ska gå till pågående auktioner.
    // Nyss avslutade pollas kvar en stund så slutpriset landar live.
    var nowMs = Date.now();
    var ids = [...visible.entries()]
      .filter(function (e) { return e[1] > nowMs - 10 * 60 * 1000; })
      .sort(function (a, b) {
        var ae = a[1] <= nowMs, be = b[1] <= nowMs;
        if (ae !== be) return ae ? 1 : -1;
        return a[1] - b[1];
      })
      .slice(0, 12)
      .map(function (e) { return e[0]; });
    if (!ids.length) { schedule(nextDelay()); return; }
    var token = null;
    try {
      token = window.poketraderaIdToken
        ? await window.poketraderaIdToken() : null;
    } catch (e) { token = null; }
    if (!token) { schedule(15000); return; }   // ej inloggad ännu
    inFlight = true;
    try {
      var res = await fetch(url, {
        method: "POST",
        headers: {"Content-Type": "application/json",
          "Authorization": "Bearer " + token},
        body: JSON.stringify({ids: ids}),
      });
      if (!res.ok) throw new Error(res.status);
      var data = await res.json();
      if (data && data.items && window.poketraderaApplyLiveBids)
        window.poketraderaApplyLiveBids(data.items);
      failures = 0;
    } catch (e) {
      failures++;   // ej deployad/offline: backa av tyst
    } finally {
      inFlight = false;
      schedule(nextDelay());
    }
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") schedule(400);
  });
  document.addEventListener("poketradera-auth", function () { schedule(400); });
  schedule(1500);
})();
