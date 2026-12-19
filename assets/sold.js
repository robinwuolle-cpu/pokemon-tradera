// Sålda-arkiv per kort (Robin 2026-12-19): alla sålda MED BUD sparas
// server-side i data/sold-YYYY-MM.json med faktiskt slutpris.
// Slutpriset verifieras (fetch.py: finalVerified/finalFlag) —
// flaggade (under sista bud, osäker matchning, graderat, kraftig
// avvikelse mot värde) visas med varning men räknas aldrig i
// snitt/median. Tabellen per kort: datum, slutpris, bud, säljare,
// mot värde + snitt/median/senaste. Månadsfiler laddas lat.
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const kr = n => n == null || !Number.isFinite(n) ? "–"
    : Math.round(n).toLocaleString("sv-SE") + " kr";
  const norm = s => (s || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  let index = null;
  const byId = new Map();
  const loadedMonths = new Set();
  let statsCache = null; // idProduct -> stats, byggs ur laddade månader
  let lineLoading = null;
  const get = url => fetch(url, {cache:"no-store"})
    .then(r => { if (!r.ok) throw new Error(url); return r.json(); });
  async function loadIndex(){
    if (index) return index;
    try { const d = await get("data/sold.json");
      if (d && Array.isArray(d.months)) index = d; } catch {}
    return index;
  }
  async function loadMonth(m){
    if (!m || loadedMonths.has(m.month)) return;
    const d = await get(m.file);
    for (const r of d.cards || []) {
      if (!r || r.id == null) continue;
      if (!((r.finalBidCount || r.bidCount) > 0)) continue; // bara med bud
      // Äldre minimala (bara slutpris, ingen titel/bild) döljs tills
      // berikningen från Tradera gett dem titel/bild (Robin 2026-12-19).
      if (r.finalPriceOnly || !r.title) continue;
      byId.set(String(r.id), {...r, source:"tradera",
        title: r.title || `Såld annons ${r.id}`,
        kind: r.kind || "uncertain"});
    }
    loadedMonths.add(m.month);
    statsCache = null;
    fillAvgPlaceholders();
  }
  async function ensureNewest(){
    await loadIndex();
    if (index?.months?.[0]) await loadMonth(index.months[0]).catch(()=>{});
    return index;
  }
  async function loadOlder(){
    await loadIndex();
    const next = (index?.months || []).find(m => !loadedMonths.has(m.month));
    if (next) await loadMonth(next).catch(()=>{});
    return next || null;
  }
  const hasOlder = () => (index?.months || [])
    .some(m => !loadedMonths.has(m.month));
  const records = () => [...byId.values()];
  // Samma verifiering som fetch.py (för poster utan flagga).
  function flagOf(r){
    if (r.finalFlag) return r.finalFlag;
    if (r.finalPriceSek == null) return null;
    if (r.finalPriceOnly) return "bara slutpris sparat — kortet okänt";
    const lastKnown = r.lastKnownBidSek ??
      (r.currentPriceSek !== r.finalPriceSek ? r.currentPriceSek : null);
    if (lastKnown != null && r.finalPriceSek < lastKnown)
      return "slutpris under sista kända bud — kontrollera";
    if (r.suspect) return "misstänkt felmatchning — kortet osäkert";
    if (r.kind && r.kind !== "ungraded")
      return r.kind + " — annan prisnivå än löst kort";
    const cm = r.cardmarket || {};
    if (cm.confidence !== "exact" || !cm.idProduct)
      return "osäker matchning — kortet osäkert";
    const v = r.normalPriceSek;
    if (v && v >= 100 && (r.finalPriceSek > 5*v || r.finalPriceSek < 0.05*v))
      return "avviker kraftigt mot värdet — kontrollera variant/skick";
    return null;
  }
  const isVerified = r => r.finalPriceSek != null &&
    (r.finalBidCount || r.bidCount) > 0 && !flagOf(r);
  // Rader för ett exakt kort: idProduct först, annars namn+nummer+set.
  function rowsFor(cand){
    if (!cand) return [];
    const qn = norm(cand.name), label = String(cand.label || cand.cardNumber || "");
    return records().filter(r => {
      const cm = r.cardmarket || {};
      if (cand.idProduct != null && cm.idProduct === cand.idProduct) return true;
      return qn && norm(cm.name) === qn &&
        String(cm.cardNumber || "") === label &&
        (!cand.setId || !cm.setId || cm.setId === cand.setId);
    }).sort((a,b) => String(b.endDate||"").localeCompare(String(a.endDate||"")));
  }
  function stats(rows){
    const ok = rows.filter(isVerified);
    if (!ok.length) return null;
    const prices = ok.map(r => r.finalPriceSek).sort((a,b)=>a-b);
    const avg = prices.reduce((s,v)=>s+v,0) / prices.length;
    const median = prices.length % 2
      ? prices[(prices.length-1)/2]
      : (prices[prices.length/2-1] + prices[prices.length/2]) / 2;
    return {count: ok.length, avg, median,
      min: prices[0], max: prices[prices.length-1],
      latest: ok[0].finalPriceSek, latestDate: ok[0].endDate};
  }
  const dateStr = iso => iso
    ? new Date(iso).toLocaleDateString("sv-SE", {timeZone:"Europe/Stockholm"})
    : "–";
  function tableHtml(rows, title){
    if (!rows.length)
      return `<div class="small">Inga sålda med bud i arkivet för ${esc(title)} än — fylls på när auktioner avslutas.</div>`;
    const st = stats(rows);
    const flagged = rows.filter(r => r.finalPriceSek != null && !isVerified(r));
    const pending = rows.filter(r => r.finalPriceSek == null);
    let html = `<div class="sold-per-card"><strong>🏁 Sålda med bud — ${esc(title)}</strong>`;
    if (st) html += `<div class="quick">` +
      `<div><span>Snittvärde (${st.count} sålda)</span><strong>${kr(st.avg)}</strong></div>` +
      `<div><span>Median</span><strong>${kr(st.median)}</strong></div>` +
      `<div><span>Senaste (${dateStr(st.latestDate)})</span><strong>${kr(st.latest)}</strong></div>` +
      `<div><span>Prisnivå lägst–högst</span><strong>${kr(st.min)}–${kr(st.max)}</strong></div></div>`;
    else html += `<div class="small">Inga verifierade slutpriser än — snitt räknas bara på verifierade.</div>`;
    if (flagged.length)
      html += `<div class="small">⚠️ ${flagged.length} slutpris flaggade och ej med i snittet (se tabellen).</div>`;
    if (pending.length)
      html += `<div class="small">⏳ ${pending.length} avslutade väntar på slutpris.</div>`;
    html += `<table class="sold-table"><thead><tr><th>Datum</th><th>Slutpris</th>` +
      `<th>Bud</th><th>Säljare</th><th>Mot värde</th></tr></thead><tbody>` +
      rows.slice(0, 20).map(r => {
        const flag = flagOf(r);
        const vs = r.finalPriceSek != null && r.normalPriceSek
          ? Math.round((r.finalPriceSek / r.normalPriceSek - 1) * 100) : null;
        return `<tr${flag ? ' class="sold-flagged"' : ""}>` +
          `<td>${dateStr(r.endDate)}</td>` +
          `<td><a href="${esc(String(r.url||"").replace(/^http:\/\/(www\.)?tradera\.com\//,"https://www.tradera.com/"))}">${r.finalPriceSek != null ? kr(r.finalPriceSek) : "väntar…"}</a>` +
          `${flag ? `<div class="small">⚠️ ${esc(flag)}</div>` : ""}</td>` +
          `<td>${r.finalBidCount ?? r.bidCount ?? "–"}</td>` +
          `<td>${esc(r.seller || "–")}</td>` +
          `<td>${vs == null ? "–" : (vs>0?"+":"") + vs + "%"}</td></tr>`;
      }).join("") + `</tbody></table>`;
    if (rows.length > 20)
      html += `<div class="small">Visar 20 senaste av ${rows.length} sålda för kortet.</div>`;
    return html + `</div>`;
  }
  // Sålda-snitt på annonskortet, likt Cardmarket/PriceCharting-
  // raderna (Robin 2026-12-19): "Sålda på Tradera: snitt X kr
  // (N sålda) · median · senaste · prisnivå". Bara exakt matchat
  // ograderat utan variantpåstående (reverse/1st/shadowless är
  // annan prisnivå än arkivets verifierade basposter), bara
  // verifierade slutpriser i snittet. Saknas sålda för kortet
  // visas ingen rad alls i stället för brus. Arkivet (senaste
  // månaden) laddas asynkront en gång och fyller platshållare,
  // så listan aldrig ritas om eller hoppar i scroll.
  const VARIANT_RE = /reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo|non[\s-]*holo(?:foil)?|icke[\s-]*holo|utan[\s-]*holo|1st edition|first edition|1:a upplagan|första upplagan|shadowless|stamped/i;
  function statsByProduct(){
    if (statsCache) return statsCache;
    const groups = new Map();
    for (const r of records()) {
      const id = (r.cardmarket || {}).idProduct;
      if (!Number.isInteger(id) || !isVerified(r)) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(r);
    }
    statsCache = new Map();
    for (const [id, rows] of groups) {
      rows.sort((a,b) => String(b.endDate||"")
        .localeCompare(String(a.endDate||"")));
      const st = stats(rows);
      if (st) statsCache.set(id, st);
    }
    return statsCache;
  }
  function avgLineHtml(idProduct){
    const st = statsByProduct().get(idProduct);
    if (!st) return "";
    if (st.count === 1)
      return `Sålda på Tradera: <strong>${kr(st.latest)}</strong> ` +
        `(1 såld ${dateStr(st.latestDate)})`;
    return `Sålda på Tradera: snitt <strong>${kr(st.avg)}</strong> ` +
      `(${st.count} sålda) · median ${kr(st.median)} · ` +
      `senaste ${kr(st.latest)} (${dateStr(st.latestDate)}) · ` +
      `prisnivå ${kr(st.min)}–${kr(st.max)}`;
  }
  function fillAvgPlaceholders(){
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-sold-avg]").forEach(el => {
      const html = avgLineHtml(Number(el.dataset.soldAvg));
      if (html) el.innerHTML = html; else el.remove();
    });
  }
  function eligibleForAvg(c){
    const cm = c && c.cardmarket;
    return !!cm && c.kind === "ungraded" && !c.suspect &&
      cm.confidence === "exact" && Number.isInteger(cm.idProduct) &&
      (cm.candidates === 1 || cm.productMatch === "verified-id" ||
        cm.productMatch === "manual") &&
      !VARIANT_RE.test(c.title || "");
  }
  // Verifierat sålda-snitt för kortet, eller null (arkivet inte
  // laddat än, variant/graderat/osäkert, eller inga sålda).
  function avgStats(c){
    if (!eligibleForAvg(c) || !loadedMonths.size) return null;
    return statsByProduct().get(c.cardmarket.idProduct) || null;
  }
  // Värde = snitt av tillgängliga källor (Robin 2026-12-19:
  // sålda-snittet räknas in): Cardmarket + PriceCharting +
  // sålda-snitt, lika vikt per källa. Bara exakt matchat
  // ograderat utan variantpåstående och med Cardmarket-pris;
  // osäkert Cardmarket-pris snittas aldrig. Finns bara
  // Cardmarket returneras null (värdet är då Cardmarket som
  // förut). Sålda-delen är bara verifierade slutpriser med bud.
  function blended(c){
    if (!eligibleForAvg(c) || c.priceUncertain ||
        (c.cardmarket && c.cardmarket.priceUncertain) ||
        !Number.isFinite(c.normalPriceSek) || c.normalPriceSek <= 0)
      return null;
    const pc = window.pcBlendedSek ? window.pcBlendedSek(c) : null;
    const st = avgStats(c);
    const soldSek = st ? Math.round(st.avg) : null;
    const parts = [c.normalPriceSek];
    if (pc) parts.push(pc.pcSek);
    if (soldSek > 0) parts.push(soldSek);
    if (parts.length < 2) return null;
    const names = ["CM", ...(pc ? ["PC"] : []),
      ...(soldSek > 0 ? ["sålda"] : [])];
    const detail = [`Cardmarket ${kr(c.normalPriceSek)}`,
      ...(pc ? [`PriceCharting ${kr(pc.pcSek)}`] : []),
      ...(soldSek > 0 ? [`Sålda ${kr(soldSek)} (${st.count} sålda)`] : [])]
      .join(" · ");
    return {value: Math.round(parts.reduce((s,v)=>s+v,0) / parts.length),
      cmSek: c.normalPriceSek, pcSek: pc ? pc.pcSek : null,
      soldSek: soldSek > 0 ? soldSek : null,
      soldCount: st ? st.count : 0,
      label: "snitt " + names.join("+"), detail: "snitt " + detail};
  }
  window.blendedValueSek = blended;
  function avgLine(c, show){
    const cm = c && c.cardmarket;
    if (!show || !eligibleForAvg(c))
      return "";
    if (loadedMonths.size) {
      const html = avgLineHtml(cm.idProduct);
      return html ? `<div class="small">${html}</div>` : "";
    }
    if (!lineLoading)
      lineLoading = ensureNewest().catch(() => null)
        .finally(() => { lineLoading = null; fillAvgPlaceholders(); });
    return `<div class="small" data-sold-avg="${cm.idProduct}"></div>`;
  }
  window.SoldArchive = {loadIndex, ensureNewest, loadOlder, hasOlder,
    records, rowsFor, stats, tableHtml, isVerified, flagOf, avgLine,
    avgStats, blended,
    get index(){ return index; },
    get loadedMonths(){ return loadedMonths; }};
})();
