// Scraper-idéer från gamla Tradera-scrapern (Robin 2026-12-30):
// 1) Klistra in en Tradera-länk och bevaka annonsen.
// 2) Egen sökordshämtning på begäran + bevakning av sökordet.
// 3) Tätare koll på bevakade annonser nära avslut.
//
// Ärligt om gränsen: utan server/proxy kan klienten inte hämta en
// enskild annons direkt från Tradera (API-nyckeln får aldrig ligga
// i sidan, och Robin tackade nej till Blaze-kostnaden för proxyn).
// Därför läser verktyget samma datafiler som appen (today/vinted/
// ebay.json), hämtade färskt utan cache vid varje koll. En annons
// som inte finns i dagens hämtning bevakas ändå och dyker upp med
// pris/sluttid så fort den landar i datan. Sökordet söks direkt i
// all hämtad data och läggs dessutom som favoritsökord, så befintliga
// notiser tar nya träffar vid nästa serverhämtning.
(function () {
  "use strict";
  var controls = document.querySelector(".controls");
  if (!controls || document.getElementById("scraperTools")) return;

  var LINKS_KEY = "pokemon-watched-links-v1";
  var FAV_KEY = "pokemon-tradera-favorites-v1";
  var DATA = [["Tradera", "data/today.json"], ["Vinted", "data/vinted.json"],
              ["eBay", "data/ebay.json"]];

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
              "'": "&#39;"}[ch];
    });
  }
  function kr(n) {
    return n == null ? "–" : Number(n).toLocaleString("sv-SE") + " kr";
  }
  function timeLeft(end) {
    var ms = new Date(end).getTime() - Date.now();
    if (!isFinite(ms)) return "";
    if (ms <= 0) return "🏁 Avslutad";
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60);
    return "⏳ " + (h ? h + " tim " : "") + m + " min kvar";
  }
  // Tradera-länk -> annons-id. Bara tradera.com, bara https/http.
  function parseTraderaLink(raw) {
    try {
      var u = new URL(String(raw || "").trim());
      if (!/(^|\.)tradera\.com$/.test(u.hostname)) return null;
      var m = u.pathname.match(/\/(?:item|items)\/(\d+)/) ||
              u.pathname.match(/-(\d{6,})(?:\/|$)/);
      if (!m) return null;
      return {id: m[1], url: "https://www.tradera.com" + u.pathname};
    } catch (e) { return null; }
  }
  function norm(s) {
    return String(s || "").toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function keywordHits(cards, keyword) {
    var words = norm(keyword).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return cards.filter(function (c) {
      var hay = norm(c.title + " " + (c.cardmarket && c.cardmarket.name || "") +
                     " " + (c.cardmarket && c.cardmarket.setName || ""));
      return words.every(function (w) { return hay.includes(w); });
    }).sort(function (a, b) {
      return (new Date(a.endDate || 8640000000000000) -
              new Date(b.endDate || 8640000000000000));
    });
  }

  var box = document.createElement("div");
  box.id = "scraperTools";
  box.className = "scraper-tools";
  box.innerHTML =
    "<strong>🔗 Bevaka annons / sökord</strong>" +
    '<div class="scraper-row"><input id="watchLinkInput" type="url" ' +
    'inputmode="url" placeholder="Klistra in Tradera-länk…" ' +
    'aria-label="Tradera-länk att bevaka">' +
    '<button type="button" id="watchLinkBtn" class="toolbtn">Bevaka länk</button></div>' +
    '<div class="scraper-row"><input id="watchKeywordInput" type="search" ' +
    'placeholder="Eget sökord, t.ex. mewtwo base set…" ' +
    'aria-label="Eget sökord">' +
    '<button type="button" id="watchKeywordSearch" class="toolbtn">Sök nu</button>' +
    '<button type="button" id="watchKeywordBtn" class="toolbtn">Bevaka sökord</button></div>' +
    '<div id="scraperMsg" class="small" role="status"></div>' +
    '<div id="scraperResults"></div>' +
    '<div id="scraperWatched"></div>';
  controls.appendChild(box);

  var msg = box.querySelector("#scraperMsg");
  var results = box.querySelector("#scraperResults");
  var watchedEl = box.querySelector("#scraperWatched");
  var lastCards = [];        // senaste färska datan, alla källor
  var lastGenerated = "";

  function watchedLinks() { return load(LINKS_KEY, []); }

  function renderWatched() {
    var links = watchedLinks();
    if (!links.length) { watchedEl.innerHTML = ""; return; }
    watchedEl.innerHTML = "<strong>Bevakade länkar (" + links.length + ")</strong>" +
      links.map(function (w, i) {
        var found = lastCards.find(function (c) {
          return String(c.id) === String(w.id) &&
                 (c.source || "Tradera") === "Tradera";
        });
        var line = found
          ? esc(found.title) + " · <strong>" + kr(found.currentPriceSek) +
            "</strong>" + (found.bidCount != null
              ? " · " + found.bidCount + " bud" : "") +
            (found.endDate ? " · " + timeLeft(found.endDate) : "")
          : "Inte i dagens hämtning än — bevakas och visas med pris " +
            "så fort den landar i datan.";
        return '<div class="scraper-item"><span>' + line + "</span> " +
          '<a href="' + esc(w.url) + '">Till annonsen ↗</a> ' +
          '<button type="button" class="chip" data-watch-remove="' + i +
          '" title="Sluta bevaka">✕</button></div>';
      }).join("");
    watchedEl.querySelectorAll("[data-watch-remove]").forEach(function (b) {
      b.addEventListener("click", function () {
        var links2 = watchedLinks();
        links2.splice(Number(b.dataset.watchRemove), 1);
        save(LINKS_KEY, links2);
        renderWatched();
      });
    });
  }

  async function refreshData() {
    var all = [], generated = "";
    await Promise.all(DATA.map(async function (pair) {
      try {
        var res = await fetch(pair[1] + "?t=" + Date.now(),
                              {cache: "no-store"});
        if (!res.ok) return;
        var d = await res.json();
        if (d.generatedAt && d.generatedAt > generated)
          generated = d.generatedAt;
        (d.cards || []).forEach(function (c) {
          if (c && typeof c.title === "string")
            all.push(Object.assign({}, c, {source: pair[0]}));
        });
      } catch (e) { /* källan nere: visa resten ärligt */ }
    }));
    lastCards = all;
    lastGenerated = generated;
    renderWatched();
    return all;
  }

  box.querySelector("#watchLinkBtn").addEventListener("click", async function () {
    var input = box.querySelector("#watchLinkInput");
    var parsed = parseTraderaLink(input.value);
    if (!parsed) {
      msg.textContent = "⚠️ Det där ser inte ut som en Tradera-annonslänk " +
        "(tradera.com/item/…).";
      return;
    }
    var links = watchedLinks();
    if (!links.some(function (w) { return String(w.id) === parsed.id; })) {
      links.push({id: parsed.id, url: parsed.url, addedAt: Date.now()});
      save(LINKS_KEY, links);
    }
    input.value = "";
    msg.textContent = "🔗 Bevakar annonsen — kollar färsk data…";
    await refreshData();
    var found = lastCards.some(function (c) {
      return String(c.id) === parsed.id && c.source === "Tradera";
    });
    msg.textContent = found
      ? "✅ Annonsen finns i datan — pris och sluttid nedan, uppdateras automatiskt."
      : "🔗 Bevakad. Den är inte i dagens hämtning än (datan täcker " +
        "auktioner som slutar idag/imorgon) — den dyker upp här med pris " +
        "så fort den hämtas.";
  });

  async function searchKeyword() {
    var keyword = box.querySelector("#watchKeywordInput").value.trim();
    if (!keyword) { msg.textContent = "Skriv ett sökord först."; return; }
    msg.textContent = "🔎 Söker i färsk data från Tradera, Vinted och eBay…";
    var cards = await refreshData();
    var hits = keywordHits(cards, keyword);
    msg.textContent = hits.length
      ? "🔎 " + hits.length + " träffar på ”" + keyword + "”" +
        (lastGenerated ? " (data uppdaterad " +
          new Date(lastGenerated).toLocaleTimeString("sv-SE") + ")" : "") +
        " — närmast avslut först:"
      : "🔎 Inga träffar på ”" + keyword + "” i hämtad data just nu. " +
        "Bevaka sökordet så får du notis när nya träffar hämtas.";
    results.innerHTML = hits.slice(0, 20).map(function (c) {
      var url = /^https?:\/\//i.test(c.url || "") ? c.url : "#";
      return '<div class="scraper-item"><span>' + esc(c.source) + " · " +
        esc(c.title) + " · <strong>" + kr(c.currentPriceSek) + "</strong>" +
        (c.endDate ? " · " + timeLeft(c.endDate) : "") + "</span> " +
        '<a href="' + esc(url) + '">Till annonsen ↗</a></div>';
    }).join("") + (hits.length > 20
      ? '<div class="small">Visar 20 av ' + hits.length +
        " — skriv sökordet i listans sökfält för resten.</div>" : "");
  }
  box.querySelector("#watchKeywordSearch")
    .addEventListener("click", searchKeyword);
  box.querySelector("#watchKeywordInput")
    .addEventListener("keydown", function (e) {
      if (e.key === "Enter") searchKeyword();
    });

  box.querySelector("#watchKeywordBtn").addEventListener("click", function () {
    var keyword = box.querySelector("#watchKeywordInput").value.trim();
    if (!keyword) { msg.textContent = "Skriv ett sökord först."; return; }
    var favs = load(FAV_KEY, []);
    if (!favs.some(function (f) {
          return norm(f.keyword) === norm(keyword); })) {
      favs.push({keyword: keyword, addedAt: Date.now()});
      save(FAV_KEY, favs);
    }
    msg.textContent = "★ Bevakar sökordet ”" + keyword + "” — nya träffar " +
      "notiseras vid nästa serverhämtning och syns under ★ Favoriter.";
    searchKeyword();
  });

  // Tätare koll på bevakade länkar: var 60:e sekund, var 20:e när en
  // bevakad annons slutar inom 15 minuter. Datan själv uppdateras av
  // serverhämtningen (Tradera var 30:e minut) — kollen fångar nya
  // landningar direkt i stället för vid sidans 2-minuterspoll.
  function nextDelay() {
    var soon = watchedLinks().some(function (w) {
      var c = lastCards.find(function (x) {
        return String(x.id) === String(w.id) && x.source === "Tradera";
      });
      return c && c.endDate &&
        new Date(c.endDate).getTime() - Date.now() < 15 * 60 * 1000;
    });
    return soon ? 20000 : 60000;
  }
  (function loop() {
    setTimeout(async function () {
      if (!document.hidden && watchedLinks().length) await refreshData();
      loop();
    }, nextDelay());
  })();

  renderWatched();
  if (watchedLinks().length) refreshData();

  // För tester.
  window.PokeScraperTools = {parseTraderaLink: parseTraderaLink,
                             keywordHits: keywordHits};
})();
