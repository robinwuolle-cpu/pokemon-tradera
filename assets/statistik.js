// Statistik egen flik/sida (Robin 2026-12-20: "Statistik borde ha
// en egen flik/sida"). All statistik samlad här i stället för
// paneler överst i Avslutade: Traderas säljaktivitet (börsgraf),
// POKÉX marknadsläge, träffsäkerhet (slutpris mot värde/maxbud),
// dyraste och mest sålda kort ur sålda-arkivet samt arkivinfo.
// Flikar: Översikt + Sålda idag (Robin 2026-12-23).
// Avslutade behåller listan och tabellen per kort.
// Allt räknas ur sålda-arkivet (data/sold*.json) med lagrade
// värden vid avslut — oberoende av filter/skick på andra sidor.
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const kr = n => n == null || !Number.isFinite(n) ? "–"
    : Math.round(n).toLocaleString("sv-SE") + " kr";
  const pos = n => Number.isFinite(n) && n > 0;
  const maxBidOf = r => {
    const mb = typeof r.maxBidSek === "object" ? r.maxBidSek?.low : r.maxBidSek;
    return pos(mb) ? mb : null;
  };
  const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;

  // Träffsäkerhet ur arkivet: bara verifierade slutpriser med
  // lagrat värde och maxbud (samma urval som förut i Avslutade,
  // men värdet/maxbudet är de som gällde vid avslutet).
  function accuracy(records, isVerified) {
    const rows = [];
    for (const r of records || []) {
      const mb = maxBidOf(r);
      if (!isVerified(r) || !pos(r.normalPriceSek) || !mb) continue;
      rows.push({final: r.finalPriceSek, mb, value: r.normalPriceSek,
        title: r.title, url: safeUrl(r.url), end: r.endDate});
    }
    if (!rows.length) return null;
    const hits = rows.filter(r => r.final <= r.mb).length;
    const avg = f => Math.round(rows.reduce((s, r) => s + f(r), 0) / rows.length);
    const sorted = [...rows].sort((a, b) => a.final - b.final);
    return {rows, hits,
      hitPct: Math.round(hits / rows.length * 100),
      avgVsValue: avg(r => (r.final / r.value - 1) * 100),
      avgVsMax: avg(r => (r.final / r.mb - 1) * 100),
      median: sorted[Math.floor(sorted.length / 2)].final,
      totalFinal: rows.reduce((s, r) => s + r.final, 0),
      totalValue: rows.reduce((s, r) => s + r.value, 0),
      recent: [...rows].sort((a, b) =>
        new Date(b.end || 0) - new Date(a.end || 0)).slice(0, 10)};
  }
  function accuracyHtml(records, isVerified) {
    const a = accuracy(records, isVerified);
    if (!a) return `<div class="panel"><strong>📊 Träffsäkerhet</strong>` +
      `<div class="small">Inga avslutade med både verifierat slutpris, värde ` +
      `och maxbud än — statistik visas när arkivet fyllts.</div></div>`;
    const pct = n => (n > 0 ? "+" : "") + n + "%";
    return `<div class="panel"><strong>📊 Träffsäkerhet</strong>` +
      `<div class="quick">` +
      `<div><span>Med slutpris + maxbud</span><strong>${a.rows.length.toLocaleString("sv-SE")} st</strong></div>` +
      `<div><span>Slutpris under maxbud</span><strong>${a.hits.toLocaleString("sv-SE")} st (${a.hitPct}%)</strong></div>` +
      `<div><span>Snitt slutpris vs värde</span><strong>${pct(a.avgVsValue)}</strong></div>` +
      `<div><span>Snitt slutpris vs maxbud</span><strong>${pct(a.avgVsMax)}</strong></div>` +
      `<div><span>Median slutpris</span><strong>${kr(a.median)}</strong></div>` +
      `<div><span>Totalt slutpris / värde</span><strong>${kr(a.totalFinal)} / ${kr(a.totalValue)}</strong></div></div>` +
      `<div class="small">Bara exakt matchade sålda med verifierat slutpris ` +
      `räknas, mot värdet och maxbudet som gällde vid avslutet.</div>` +
      `<div class="small sold-history"><strong>Senaste sålda — slutpris mot värde:</strong><ul>` +
      a.recent.map(r => {
        const p = Math.round((r.final / r.value - 1) * 100);
        const title = r.url ? `<a href="${esc(r.url)}">${esc(r.title)}</a>` : esc(r.title);
        return `<li>${title} — slutpris <strong>${kr(r.final)}</strong> ` +
          `mot värde ${kr(r.value)} (${pct(p)}) · maxbud hade varit ${kr(r.mb)}</li>`;
      }).join("") + `</ul></div></div>`;
  }

  // Dyraste sålda + mest sålda kort (verifierade slutpriser).
  function topSold(records, isVerified) {
    const ok = (records || []).filter(isVerified);
    const dearest = [...ok].sort((a, b) => b.finalPriceSek - a.finalPriceSek)
      .slice(0, 10);
    const byCard = new Map();
    for (const r of ok) {
      const cm = r.cardmarket || {};
      if (!cm.idProduct || !cm.name) continue;
      const key = cm.idProduct;
      const g = byCard.get(key) || {name: cm.name,
        label: `${cm.name} ${cm.cardNumber || ""} · ${cm.setName || ""}`.trim(),
        // Djup-länk till tabellen per kort i Avslutade: sökfrågan
        // är namn + nummer + set, så rätt tryck öppnas.
        query: `${cm.name} ${cm.cardNumber || ""} ${cm.setName || ""}`.trim(),
        count: 0, sum: 0};
      g.count++; g.sum += r.finalPriceSek;
      byCard.set(key, g);
    }
    const most = [...byCard.values()]
      .sort((a, b) => b.count - a.count || b.sum - a.sum).slice(0, 10);
    return {dearest, most};
  }
  function topSoldHtml(records, isVerified) {
    const {dearest, most} = topSold(records, isVerified);
    if (!dearest.length && !most.length) return "";
    const date = iso => iso ? new Date(iso).toLocaleDateString("sv-SE",
      {timeZone: "Europe/Stockholm"}) : "–";
    let html = "";
    if (dearest.length)
      html += `<div class="panel"><strong>🏆 Dyraste sålda</strong>` +
        `<div class="small sold-history"><ul>` + dearest.map(r => {
          const url = safeUrl(r.url);
          const title = url ? `<a href="${esc(url)}">${esc(r.title)}</a>` : esc(r.title);
          return `<li>${title} — <strong>${kr(r.finalPriceSek)}</strong> ` +
            `(${date(r.endDate)}${r.seller ? ", " + esc(r.seller) : ""})</li>`;
        }).join("") + `</ul></div>` +
        `<div class="small">Verifierade slutpriser med bud ur sålda-arkivet.</div></div>`;
    if (most.length)
      html += `<div class="panel"><strong>🔁 Mest sålda kort</strong>` +
        `<div class="small sold-history"><ul>` + most.map(g =>
          `<li><a href="index.html#avslutade=${encodeURIComponent(g.query)}" ` +
          `title="Öppna tabellen för ${esc(g.label)}">📊 ${esc(g.label)}</a> — ` +
          `<strong>${g.count} sålda</strong> · ` +
          `snitt ${kr(g.sum / g.count)}</li>`).join("") + `</ul></div>` +
        `<div class="small">Exakt matchade kort, verifierade slutpriser. ` +
        `Tryck på ett kort så öppnas tabellen för det i Avslutade.</div></div>`;
    return html;
  }

  // Senaste 7 hela dagar mot 7 dagar före (aktivitetsraderna).
  function weekCompare(buckets, todayKey) {
    const full = (buckets || []).filter(b => !b.weekly && b.day !== todayKey);
    if (full.length < 14) return null;
    const sum = rows => ({count: rows.reduce((s, b) => s + b.count, 0),
      sum: rows.reduce((s, b) => s + b.sum, 0)});
    const last = sum(full.slice(-7)), prev = sum(full.slice(-14, -7));
    const pct = (a, b) => b > 0 ? Math.round((a / b - 1) * 100) : null;
    return {last, prev, countPct: pct(last.count, prev.count),
      sumPct: pct(last.sum, prev.sum)};
  }
  function weekHtml(buckets, todayKey) {
    const w = weekCompare(buckets, todayKey);
    if (!w) return "";
    const pct = n => n == null ? "–" : (n > 0 ? "+" : "") + n + "%";
    return `<div class="panel"><strong>🗓️ Senaste 7 dagarna</strong>` +
      `<div class="quick">` +
      `<div><span>Sålda 7 dagar</span><strong>${w.last.count.toLocaleString("sv-SE")} st</strong><small>${pct(w.countPct)} mot veckan före (${w.prev.count.toLocaleString("sv-SE")} st)</small></div>` +
      `<div><span>Försäljning 7 dagar</span><strong>${kr(w.last.sum)}</strong><small>${pct(w.sumPct)} mot veckan före (${kr(w.prev.sum)})</small></div>` +
      `<div><span>Snittpris 7 dagar</span><strong>${w.last.count ? kr(w.last.sum / w.last.count) : "–"}</strong><small>veckan före ${w.prev.count ? kr(w.prev.sum / w.prev.count) : "–"}</small></div>` +
      `</div><div class="small">Hela dagar ur sålda-arkivet; idag pågår och ` +
      `räknas inte in förrän dagen är slut.</div></div>`;
  }


  // Sålda idag (Robin 2026-12-23: "flik i statistik sålda
  // idag"). Svensk kalenderdag (Europe/Stockholm) ur endDate.
  // Bara verifierade slutpriser med bud räknas i summor/lista;
  // dagens avslutade som väntar på slutpris räknas separat och
  // visas ärligt, flaggade räknas aldrig.
  const dayKeyOf = iso => {
    const t = Date.parse(iso || "");
    return Number.isFinite(t) ? new Date(t).toLocaleDateString("sv-SE",
      {timeZone: "Europe/Stockholm"}) : null;
  };
  function soldToday(records, isVerified, todayKey) {
    const rows = [], pending = [];
    let flagged = 0;
    for (const r of records || []) {
      if (dayKeyOf(r.endDate) !== todayKey) continue;
      if (!((r.finalBidCount || r.bidCount) > 0)) continue;
      if (r.finalPriceSek == null) { pending.push(r); continue; }
      if (isVerified(r)) rows.push(r); else flagged++;
    }
    rows.sort((a, b) => Date.parse(b.endDate) - Date.parse(a.endDate));
    const prices = rows.map(r => r.finalPriceSek).sort((a, b) => a - b);
    const sum = prices.reduce((a, b) => a + b, 0);
    return {rows, pending: pending.length, flagged,
      count: rows.length, sum,
      avg: rows.length ? sum / rows.length : null,
      median: rows.length ? prices[Math.floor(prices.length / 2)] : null,
      highest: rows.length ? prices[prices.length - 1] : null,
      bids: rows.reduce((a, r) => a + (r.finalBidCount || r.bidCount || 0), 0)};
  }
  function soldTodayHtml(records, isVerified, todayKey, limit) {
    const d = soldToday(records, isVerified, todayKey);
    const lim = limit || 60;
    const time = iso => new Date(iso).toLocaleTimeString("sv-SE",
      {timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit"});
    let html = `<div class="panel"><strong>🛒 Sålda idag</strong>` +
      `<div class="quick">` +
      `<div><span>Sålda idag</span><strong>${d.count.toLocaleString("sv-SE")} st</strong></div>` +
      `<div><span>Försäljning idag</span><strong>${kr(d.sum)}</strong></div>` +
      `<div><span>Snittpris</span><strong>${kr(d.avg)}</strong></div>` +
      `<div><span>Median</span><strong>${kr(d.median)}</strong></div>` +
      `<div><span>Dyraste idag</span><strong>${kr(d.highest)}</strong></div>` +
      `<div><span>Bud totalt</span><strong>${d.bids.toLocaleString("sv-SE")}</strong></div></div>` +
      `<div class="small">Verifierade slutpriser med bud som avslutats idag ` +
      `(svensk tid) ur sålda-arkivet` +
      (d.pending ? ` · ${d.pending.toLocaleString("sv-SE")} avslutade idag väntar ännu på slutpris och räknas inte in` : "") +
      (d.flagged ? ` · ${d.flagged.toLocaleString("sv-SE")} flaggade räknas inte` : "") +
      `. Dagen pågår — siffrorna växer vid varje hämtning.</div>`;
    if (!d.rows.length)
      html += `<div class="small">Inga verifierade sålda idag än.</div>`;
    else {
      html += `<div class="small sold-history"><ul>` +
        d.rows.slice(0, lim).map(r => {
          const url = safeUrl(r.url);
          const title = url ? `<a href="${esc(url)}">${esc(r.title)}</a>` : esc(r.title);
          const vs = pos(r.normalPriceSek)
            ? ` · mot värde ${kr(r.normalPriceSek)} (${Math.round((r.finalPriceSek / r.normalPriceSek - 1) * 100) > 0 ? "+" : ""}${Math.round((r.finalPriceSek / r.normalPriceSek - 1) * 100)}%)` : "";
          return `<li>${time(r.endDate)} ${title} — <strong>${kr(r.finalPriceSek)}</strong>` +
            ` · ${r.finalBidCount ?? r.bidCount ?? "–"} bud` +
            (r.seller ? ` · ${esc(r.seller)}` : "") + vs + `</li>`;
        }).join("") + `</ul></div>`;
      if (d.rows.length > lim)
        html += `<button type="button" class="toolbtn" data-sold-today-more>` +
          `Visa fler (${(d.rows.length - lim).toLocaleString("sv-SE")} kvar)</button>`;
    }
    return html + `</div>`;
  }

  function archiveHtml(index, loadedCount) {
    if (!index) return `<div class="panel"><strong>🏁 Sålda-arkiv</strong>` +
      `<div class="small">Arkivet kunde inte laddas just nu.</div></div>`;
    return `<div class="panel"><strong>🏁 Sålda-arkiv</strong>` +
      `<div class="small">${(index.visible ?? index.total ?? 0).toLocaleString("sv-SE")} sålda med bud visas · ` +
      (index.minimal ? `${index.minimal.toLocaleString("sv-SE")} äldre utan titel/bild berikas från Tradera och visas när de är klara · ` : "") +
      `${(index.withFinalPrice ?? 0).toLocaleString("sv-SE")} med faktiskt slutpris` +
      (index.pending ? ` · ${index.pending.toLocaleString("sv-SE")} väntar på slutpris` : "") +
      ` · ${loadedCount.toLocaleString("sv-SE")} laddade här (alla månader). ` +
      `Sålda med slutpris rensas aldrig.</div>` +
      `<div class="small">📊 <strong>Tabell per kort:</strong> sök kortnamn + nummer ` +
      `i kortsöken överst (t.ex. Pikachu 6/12) eller gå till ` +
      `<a href="index.html#avslutade">Avslutade på Tradera-fliken</a>.</div></div>`;
  }

  const api = {accuracy, accuracyHtml, topSold, topSoldHtml,
    weekCompare, weekHtml, archiveHtml, soldToday, soldTodayHtml};
  if (typeof window !== "undefined") window.PokeStatistik = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  const main = document.getElementById("statistik");
  if (!main || !window.SoldArchive) return;
  const todayKey = new Date().toLocaleDateString("sv-SE",
    {timeZone: "Europe/Stockholm"});
  (async () => {
    main.innerHTML = `<div class="panel"><strong>📊 Statistik</strong>` +
      `<div class="small">Laddar sålda-arkivet…</div></div>`;
    const SA = window.SoldArchive;
    const index = await SA.loadIndex().catch(() => null);
    // Hela arkivet (alla månader) — statistik ska inte bero på
    // vilken månad som råkar vara laddad.
    while (SA.hasOlder()) await SA.loadOlder().catch(() => null);
    const records = SA.records();
    const buckets = await SA.loadActivity().catch(() => []);
    let soldLimit = 60;
    const todayCount = soldToday(records, SA.isVerified, todayKey).count;
    let html = `<div class="stat-tabs" role="tablist">` +
      `<button type="button" role="tab" data-stat-tab="oversikt">📊 Översikt</button>` +
      `<button type="button" role="tab" data-stat-tab="salda-idag">🛒 Sålda idag (${todayCount.toLocaleString("sv-SE")})</button></div>` +
      `<section data-stat-panel="oversikt">`;
    html += SA.activityPanel();
    html += weekHtml(buckets, todayKey);
    if (window.PokeX)
      html += window.PokeX.panel(records, index, SA.isVerified, SA.loadedMonths);
    html += accuracyHtml(records, SA.isVerified);
    html += topSoldHtml(records, SA.isVerified);
    html += archiveHtml(index, records.length);
    html += `</section><section data-stat-panel="salda-idag" hidden>` +
      soldTodayHtml(records, SA.isVerified, todayKey, soldLimit) + `</section>`;
    main.innerHTML = html;
    const showTab = name => {
      main.querySelectorAll("[data-stat-panel]").forEach(el =>
        el.hidden = el.dataset.statPanel !== name);
      main.querySelectorAll("[data-stat-tab]").forEach(el => {
        const on = el.dataset.statTab === name;
        el.classList.toggle("active", on);
        el.setAttribute("aria-selected", on ? "true" : "false");
      });
      if (location.hash !== "#" + name)
        history.replaceState(null, "", "#" + name);
    };
    main.addEventListener("click", e => {
      const tab = e.target.closest("[data-stat-tab]");
      if (tab) { showTab(tab.dataset.statTab); return; }
      if (e.target.closest("[data-sold-today-more]")) {
        soldLimit += 60;
        main.querySelector('[data-stat-panel="salda-idag"]').innerHTML =
          soldTodayHtml(records, SA.isVerified, todayKey, soldLimit);
      }
    });
    showTab(location.hash === "#salda-idag" ? "salda-idag" : "oversikt");
    window.dispatchEvent(new Event("poke-data-ready"));
  })().catch(() => {
    main.innerHTML = `<div class="panel"><strong>📊 Statistik</strong>` +
      `<div class="small">Statistiken kunde inte laddas just nu — ladda om sidan.</div></div>`;
    window.dispatchEvent(new Event("poke-data-ready"));
  });
})();
