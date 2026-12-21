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
  // Stor skillnad PC/CM (Robin 2026-12-20): båda priserna
  // skrivs ut bara när det ena är minst 1,5x det andra.
  const bigGap = (a,b) => a > 0 && b > 0 &&
    Math.max(a,b) / Math.min(a,b) >= 1.5;
  const norm = s => (s || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  let index = null;
  const byId = new Map();
  const loadedMonths = new Set();
  const monthIds = new Map();
  let marketRefresh = null, marketCheckedAt = 0, marketGeneration = null;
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
    applyMonth(m, d);
  }
  function applyMonth(m, d){
    const ids = new Set();
    for (const id of monthIds.get(m.month) || []) byId.delete(id);
    for (const r of d.cards || []) {
      if (!r || r.id == null) continue;
      if (!((r.finalBidCount || r.bidCount) > 0)) continue; // bara med bud
      // Äldre minimala (bara slutpris, ingen titel/bild) döljs tills
      // berikningen från Tradera gett dem titel/bild (Robin 2026-12-19).
      if (r.finalPriceOnly || !r.title) continue;
      ids.add(String(r.id));
      byId.set(String(r.id), {...r, source:"tradera",
        title: r.title || `Såld annons ${r.id}`,
        kind: r.kind || "uncertain"});
    }
    monthIds.set(m.month, ids);
    loadedMonths.add(m.month);
    statsCache = null;
    fillAvgPlaceholders();
  }
  async function ensureNewest(){
    await loadIndex();
    // Fler sålda i värdet (Robin 2026-12-20 "Alla 3"): ladda de
    // två senaste månaderna, inte bara den nyaste. Vid månadsskifte
    // föll annars nästan alla sålda ur snittet (CM+PC+sålda) tills
    // någon öppnade Avslutade och laddade äldre månad för hand.
    const months = (index?.months || []).slice(0, 2);
    await Promise.all(months.map(m => loadMonth(m).catch(()=>{})));
    return index;
  }
  // Marknadsrutan ska ha aktuellt arkiv även under en lång session.
  // Kontrollera index högst var femte minut, och hämta bara de
  // relevanta månadsfilerna när arkivet har en ny generation.
  function refreshMarket(){
    if (marketRefresh) return marketRefresh;
    if (marketCheckedAt && Date.now()-marketCheckedAt<300000) return Promise.resolve(index);
    marketCheckedAt=Date.now();
    marketRefresh=(async()=>{
      const next=await get("data/sold.json");
      if (!Array.isArray(next?.months) || !Number.isFinite(Date.parse(next.generatedAt))) return index;
      if (next.generatedAt===marketGeneration) return index;
      const date=new Date(next.generatedAt).toLocaleDateString("sv-SE",{timeZone:"Europe/Stockholm"});
      const lastMonth=date.slice(0,7);
      const firstMonth=new Date(Date.parse(date+"T00:00:00Z")-30*864e5).toISOString().slice(0,7);
      const relevant=next.months.filter(m=>m.month>=firstMonth && m.month<=lastMonth);
      if (next.generatedAt===index?.generatedAt && relevant.every(m=>loadedMonths.has(m.month))) {
        marketGeneration=next.generatedAt;
        return index;
      }
      const fresh=await Promise.all(relevant.map(async m=>{
        const d=await get(m.file);
        if (!Array.isArray(d?.cards)) throw new Error("Ogiltigt sålda-arkiv");
        return [m,d];
      }));
      for (const [m,d] of fresh) applyMonth(m,d);
      index=next; marketGeneration=next.generatedAt;
      return index;
    })().catch(()=>index).finally(()=>{marketRefresh=null;});
    return marketRefresh;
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
  // Flaggade sålda till adminpanelen (Robin 2026-12-21): admin
  // granskar manuellt och kan korrigera matchningen, godkänna
  // posten eller bekräfta flaggan. Beslutet sparas i samma
  // matchFlags-dokument som annonsflaggorna (adminCorrection /
  // status) — inga nya Firestore-regler behövs — och styr här:
  // korrigerad post flyttas till rätt korts tabell och räknas
  // där, godkänd post räknas trots mjuk flagga (osäker/
  // misstänkt/avviker/original-nytryck), bekräftad flagga hålls
  // utanför. Hårda fel räknas aldrig ens efter godkännande:
  // graderat/annan prisnivå, slutpris 0/under sista bud,
  // krympt budantal, bara slutpris sparat.
  const decisionOf = r =>
    window.PokeCorrections?.flagDoc?.("tradera", r.id) || null;
  function correctionOf(r){
    const d = decisionOf(r);
    if (d?.adminCorrection && d.status !== "accepted")
      return {...d.adminCorrection, _admin:true};
    const green = window.PokeCorrections?.greenEntry?.("tradera", r.id);
    return green ? {...green, _admin:false} : null;
  }
  // Posten med rättad identitet (admin/grön rättning) — det är
  // den identiteten tabell/snitt/graf ska räkna på.
  // Variant (1st Edition/shadowless/reverse/non-holo/stamped)
  // är egen prisnivå (Robin 2026-12-21): adminrättningen kodar
  // den i setName-suffixet ("Base Set · 1st Edition", inga nya
  // Firestore-fält), annars läses den ur rubriken. Variantposter
  // räknas aldrig i standardtryckets snitt/tabell och tvärtom.
  const VARIANT_SUFFIX = / · (1st Edition|Shadowless|Reverse Holo|Non-Holo|Stamped)$/;
  // Gradering (Robin 2026-12-21): bolag + nummer är egen
  // prisnivå/tabell — PSA 10, Beckett 9.5 och RAUK 7 räknas
  // aldrig i ograderats (eller varandras) snitt/tabell/graf.
  // Adminrättningen kodar den i setName-suffixet efter varianten
  // ("Neo Destiny · RAUK 7"), annars läses postens grade-fält/
  // rubrik. Bara adminrättad gradering gör en graderad post
  // verifierad — i sin egen tabell.
  const GRADE_SUFFIX =
    / · (PSA|CGC|Beckett|BGS|SGC|TAG|ACE|ARS|PCA|MNT|GMA|RAUK) (10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)$/i;
  function gradeOf(r, corr){
    const m = GRADE_SUFFIX.exec(corr?.setName || "");
    if (m) return window.PokeCorrections?.normalizeGradeLabel
      ? window.PokeCorrections.normalizeGradeLabel(m[1] + " " + m[2])
      : m[1] + " " + m[2];
    if (corr) return ""; // admin valde ograderat uttryckligen
    return window.PokeCorrections?.normalizeGradeLabel?.(r.grade) ||
      window.PokeCorrections?.gradeFromTitle?.(r.title)?.label || "";
  }
  function variantOf(r, corr){
    const setName = String(corr?.setName || "").replace(GRADE_SUFFIX, "");
    const m = VARIANT_SUFFIX.exec(setName);
    if (m) return m[1];
    return window.PokeCorrections?.variantFromTitle?.(r.title) || "";
  }
  function effective(r){
    const corr = correctionOf(r);
    const variant = variantOf(r, corr);
    const grade = gradeOf(r, corr);
    if (!corr || !Number.isInteger(corr.idProduct))
      return (variant || grade)
        ? {...r, cardmarket:{...(r.cardmarket || {}), variant, grade}} : r;
    return {...r, suspect:false, normalPriceSek:null,
      cardmarket:{...(r.cardmarket || {}), name:corr.name,
        setName:corr.setName, setId:corr.setId, variant, grade,
        cardNumber:corr.label, idProduct:corr.idProduct,
        confidence:"exact", candidates:1, productMatch:"manual"}};
  }
  function hardFlag(r){
    if (r.finalPriceSek == null) return null;
    if (!(r.finalPriceSek > 0)) return "slutpris saknas/är 0";
    if (r.finalPriceOnly) return "bara slutpris sparat — kortet okänt";
    const lastKnown = r.lastKnownBidSek ??
      (r.currentPriceSek !== r.finalPriceSek ? r.currentPriceSek : null);
    if (lastKnown != null && r.finalPriceSek < lastKnown)
      return "slutpris under sista kända bud — kontrollera";
    const knownBids = r.lastKnownBidCount ??
      (r.bidCount !== r.finalBidCount ? r.bidCount : null);
    if (r.finalBidCount != null && knownBids != null &&
        r.finalBidCount < knownBids)
      return "budantalet krympte — kontrollera";
    if (r.kind && r.kind !== "ungraded") {
      // Graderad post som admin korrigerat MED bolag+nummer
      // räknas — men bara i den graderingens tabell (rowsFor
      // matchar grade), aldrig i ograderats snitt.
      const corr = correctionOf(r);
      if (r.kind === "graded" && corr && gradeOf(r, corr)) return null;
      return r.kind + " — annan prisnivå än löst kort";
    }
    return null;
  }
  // Samma verifiering som fetch.py (för poster utan flagga).
  function rawFlagOf(r){
    if (r.finalFlag) return r.finalFlag;
    if (r.finalPriceSek == null) return null;
    if (r.finalPriceOnly) return "bara slutpris sparat — kortet okänt";
    // Original/nytryck separerade i statistiken (Robin
    // 2026-12-21): poster som matchats till fel tryck räknas
    // aldrig i det andra tryckets snitt/graf. Pikachu 14/30
    // är huvudsetets Pikachu-delset (036/128) ELLER Classic
    // Collection-nytrycket (014/30, original 58/102) — utan
    // orden classic collection går de inte att skilja åt.
    const cm0 = r.cardmarket || {};
    const title0 = r.title || "";
    const fracs0 = [...title0.matchAll(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/g)]
      .map(m => [Number(m[1]), Number(m[2])]);
    const classicWords = /classic collection/i.test(title0);
    if (cm0.setId === "30th-c" || cm0.setId === "cel25cc") {
      if (fracs0.length && fracs0.every(([, b]) => b === 128))
        return "huvudsetets nummer (/128) — inte nytrycket, räknas inte i nytryckets statistik";
      if (/\bpikachu\b/i.test(title0) &&
          fracs0.some(([a, b]) => a === 14 && b === 30) && !classicWords &&
          !fracs0.some(([a, b]) => a === 58 && b === 102))
        return "Pikachu 14/30 kan vara huvudsetets delset (036/128) eller Classic-nytrycket — räknas inte i nytryckets statistik";
    } else if (classicWords && cm0.setId) {
      return "rubriken säger Classic Collection-nytryck — räknas inte i originalets/huvudsetets statistik";
    }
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
  function flagOf(r){
    const d = decisionOf(r);
    if (d?.status === "accepted")
      return "bekräftad av admin — hålls utanför statistiken";
    // Korrigerad identitet eller godkänd post: mjuka flaggor
    // (osäker/misstänkt/avviker/original-nytryck) är avgjorda av
    // admin, bara hårda fel håller posten utanför.
    if (correctionOf(r) || d?.status === "rejected")
      return hardFlag(r);
    return rawFlagOf(r);
  }
  const isVerified = r => r.finalPriceSek != null &&
    (r.finalBidCount || r.bidCount) > 0 && !flagOf(r);
  // Skälskategori för adminfiltret.
  function flagCategory(reason){
    const t = String(reason || "");
    if (/nytryck|delset|huvudset|originalets/.test(t)) return "reprint";
    if (/avviker kraftigt/.test(t)) return "deviation";
    if (/annan prisnivå/.test(t)) return "graded";
    if (/slutpris|budantalet|bara slutpris/.test(t)) return "price";
    return "match";
  }
  // Alla flaggade sålda (ursprunglig flagga), nyast först, med
  // adminbeslutets status — adminpanelens granskningskö.
  function flaggedQueue(){
    return records()
      .filter(r => r.finalPriceSek != null &&
        (r.finalBidCount || r.bidCount) > 0 && rawFlagOf(r))
      .map(r => {
        const d = decisionOf(r), e = effective(r);
        return {record:r, effective:e, reason:rawFlagOf(r),
          category:flagCategory(rawFlagOf(r)),
          decision:d && ["accepted","corrected","rejected"].includes(d.status)
            ? d.status : null,
          reviewedByName:d?.reviewedByName || null,
          reviewedTs:d?.reviewedTs || null,
          adminCorrection:d?.adminCorrection || null,
          // Godkännande kan bara räkna in posten om den redan har
          // exakt identitet och inget hårt fel — annars korrigera.
          canApprove: !hardFlag(r) &&
            (r.cardmarket || {}).confidence === "exact" &&
            Number.isInteger((r.cardmarket || {}).idProduct)};
      })
      .sort((a,b) => String(b.record.endDate || "")
        .localeCompare(String(a.record.endDate || "")));
  }
  async function loadAll(){
    await loadIndex();
    await Promise.all((index?.months || [])
      .map(m => loadMonth(m).catch(() => {})));
    return index;
  }
  // Rader för ett exakt kort: idProduct först, annars namn+nummer+set.
  function rowsFor(cand){
    if (!cand) return [];
    const qn = norm(cand.name), label = String(cand.label || cand.cardNumber || "");
    return records().filter(r => {
      const cm = effective(r).cardmarket || {};
      if ((cm.variant || "") !== (cand.variant || "")) return false;
      const candGrade = window.PokeCorrections?.normalizeGradeLabel
        ? window.PokeCorrections.normalizeGradeLabel(cand.grade || "")
        : (cand.grade || "");
      if ((cm.grade || "") !== candGrade) return false;
      if (cand.idProduct != null && cm.idProduct === cand.idProduct &&
          (!cand.setId || !cm.setId || cm.setId === cand.setId)) return true;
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
  // Börsgraf över verifierade slutpriser (Robin 2026-12-20,
  // referens OMX-graf): ljus panel, rutnät, prisaxel till höger,
  // datum under, H/L-etiketter i grönt, Utv % första→senaste,
  // senaste pris som etikett vid linjens slut. Segment upp =
  // grön/teal, ner = orange, som börsgrafer. Bara verifierade
  // slutpriser med bud — flaggade/pending ritas aldrig in.
  function chartHtml(rows){
    const pts = rows.filter(isVerified)
      .map(r => ({t: Date.parse(r.endDate), p: r.finalPriceSek,
                  date: r.endDate, seller: r.seller}))
      .filter(x => Number.isFinite(x.t) && x.p > 0)
      .sort((a,b) => a.t - b.t);
    if (!pts.length) return "";
    const W = 640, H = 300, L = 8, R = 64, T = 34, B = 30;
    const iw = W - L - R, ih = H - T - B;
    const prices = pts.map(x => x.p);
    const hi = Math.max(...prices), lo = Math.min(...prices);
    let dMin = lo, dMax = hi;
    if (dMax === dMin) { dMax = hi * 1.1 + 1; dMin = Math.max(0, lo * 0.9 - 1); }
    else { const pad = (hi - lo) * 0.12; dMax = hi + pad; dMin = Math.max(0, lo - pad); }
    const t0 = pts[0].t, t1 = pts[pts.length-1].t;
    const x = t => t1 === t0 ? L + iw/2 : L + (t - t0) / (t1 - t0) * iw;
    const y = p => T + (dMax - p) / (dMax - dMin) * ih;
    const f = n => Math.round(n * 10) / 10;
    // Prisaxel: 4 jämna steg över domänen.
    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const v = dMin + (dMax - dMin) * i / 4, gy = y(v);
      grid += `<line x1="${L}" y1="${f(gy)}" x2="${L+iw}" y2="${f(gy)}" class="sc-grid"/>` +
        `<text x="${L+iw+8}" y="${f(gy+4)}" class="sc-axis">${Math.round(v).toLocaleString("sv-SE")}</text>`;
    }
    // Datumaxel: upp till 5 etiketter jämnt fördelade.
    const spanDays = (t1 - t0) / 864e5;
    const xLabel = t => new Date(t).toLocaleDateString("sv-SE",
      spanDays > 300 ? {month:"short", year:"numeric", timeZone:"Europe/Stockholm"}
        : {day:"numeric", month:"short", timeZone:"Europe/Stockholm"});
    let xlabels = "";
    const nLab = Math.min(5, pts.length);
    const seen = new Set();
    for (let i = 0; i < nLab; i++) {
      const idx = nLab === 1 ? 0 : Math.round(i * (pts.length-1) / (nLab-1));
      if (seen.has(idx)) continue; seen.add(idx);
      const anchor = idx === 0 ? "start" : idx === pts.length-1 ? "end" : "middle";
      xlabels += `<text x="${f(x(pts[idx].t))}" y="${H-8}" text-anchor="${anchor}" class="sc-axis">${esc(xLabel(pts[idx].t))}</text>`;
    }
    // Linjen segment för segment: upp grön, ner orange.
    let line = "";
    for (let i = 1; i < pts.length; i++) {
      const up = pts[i].p >= pts[i-1].p;
      line += `<line x1="${f(x(pts[i-1].t))}" y1="${f(y(pts[i-1].p))}" ` +
        `x2="${f(x(pts[i].t))}" y2="${f(y(pts[i].p))}" ` +
        `class="sc-line ${up ? "sc-up" : "sc-down"}"/>`;
    }
    const dots = pts.map(pt =>
      `<circle cx="${f(x(pt.t))}" cy="${f(y(pt.p))}" r="3.5" class="sc-dot">` +
      `<title>${esc(dateStr(pt.date))} · ${kr(pt.p)}${pt.seller ? " · " + esc(pt.seller) : ""}</title></circle>`).join("");
    const first = pts[0].p, last = pts[pts.length-1].p;
    const utv = pts.length > 1 && first > 0
      ? (last >= first ? "+" : "") +
        ((last/first - 1) * 100).toLocaleString("sv-SE",
          {minimumFractionDigits:1, maximumFractionDigits:1}) + "%"
      : "–";
    const lastY = Math.min(Math.max(y(last), T + 10), T + ih - 10);
    return `<div class="sold-chart"><div class="sc-head">` +
      `<span class="sc-dot-live"></span><strong>Prisutveckling — sålda</strong>` +
      `<span class="sc-utv ${last >= first ? "sc-pos" : "sc-neg"}">Utv. ${utv}</span></div>` +
      `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="Graf över ${pts.length} verifierade slutpriser, högsta ${kr(hi)}, lägsta ${kr(lo)}, senaste ${kr(last)}">` +
      grid +
      `<line x1="${L}" y1="${f(y(hi))}" x2="${L+iw}" y2="${f(y(hi))}" class="sc-hl"/>` +
      `<line x1="${L}" y1="${f(y(lo))}" x2="${L+iw}" y2="${f(y(lo))}" class="sc-hl"/>` +
      line + dots +
      `<g><rect x="${L}" y="${f(Math.max(T, y(hi)-11))}" width="${30 + String(hi).length*8}" height="22" class="sc-tag"/>` +
      `<text x="${L+6}" y="${f(Math.max(T, y(hi)-11)+15)}" class="sc-tag-text">H ${hi.toLocaleString("sv-SE")}</text></g>` +
      `<g><rect x="${L}" y="${f(Math.min(T+ih-22, y(lo)-11))}" width="${30 + String(lo).length*8}" height="22" class="sc-tag"/>` +
      `<text x="${L+6}" y="${f(Math.min(T+ih-22, y(lo)-11)+15)}" class="sc-tag-text">L ${lo.toLocaleString("sv-SE")}</text></g>` +
      `<g><rect x="${L+iw+2}" y="${f(lastY-11)}" width="60" height="22" rx="4" class="sc-last"/>` +
      `<text x="${L+iw+32}" y="${f(lastY+4)}" text-anchor="middle" class="sc-last-text">${last.toLocaleString("sv-SE")}</text></g>` +
      xlabels + `</svg></div>`;
  }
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
    html += chartHtml(rows);
    if (flagged.length)
      html += `<div class="small">⚠️ ${flagged.length} slutpris flaggade och ej med i snittet (se tabellen).</div>`;
    if (pending.length)
      html += `<div class="small">⏳ ${pending.length} avslutade väntar på slutpris.</div>`;
    html += `<table class="sold-table"><thead><tr><th>Datum</th><th>Slutpris</th>` +
      `<th>Bud</th><th>Säljare</th><th>Mot värde</th></tr></thead><tbody>` +
      rows.slice(0, 20).map(r => {
        const flag = flagOf(r);
        const eff = effective(r);
        const corr = correctionOf(r);
        const vs = r.finalPriceSek != null && eff.normalPriceSek
          ? Math.round((r.finalPriceSek / eff.normalPriceSek - 1) * 100) : null;
        return `<tr${flag ? ' class="sold-flagged"' : ""}>` +
          `<td>${dateStr(r.endDate)}</td>` +
          `<td><a href="${esc(String(r.url||"").replace(/^http:\/\/(www\.)?tradera\.com\//,"https://www.tradera.com/"))}">${r.finalPriceSek != null ? kr(r.finalPriceSek) : "väntar…"}</a>` +
          `${flag ? `<div class="small">⚠️ ${esc(flag)}</div>`
            : corr ? `<div class="small">✅ ${corr._admin ? "adminrättad" : "rättad"} till ${esc(corr.name)} ${esc(corr.label)}${corr.setName ? " · " + esc(corr.setName) : ""}</div>`
            : decisionOf(r)?.status === "rejected" ? `<div class="small">✅ godkänd av admin</div>` : ""}</td>` +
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
      const cmE = effective(r).cardmarket || {};
      if (cmE.variant || cmE.grade) continue; // variant/graderat = egen prisnivå
      const id = cmE.idProduct;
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
    // Japanskt kort: värde ur japanska källor (PriceCharting
    // japanskt, snittat med japanskt Cardmarket när produkten
    // är verifierad). Sålda-arkivet och engelska priset räknas
    // aldrig för japanskt tryck.
    if (window.pcIsJapanese && window.pcIsJapanese(c)) {
      if (c.kind !== "ungraded" || c.suspect || c.priceUncertain ||
          (c.cardmarket && c.cardmarket.priceUncertain))
        return null;
      const pc = window.pcBlendedSek ? window.pcBlendedSek(c) : null;
      if (!pc || !pc.japanese) return null;
      const parts = pc.cmSek ? [pc.cmSek, pc.pcSek] : [pc.pcSek];
      return {value: pc.value, cmSek: pc.cmSek, pcSek: pc.pcSek,
        soldSek: null, soldCount: 0, japanese: true,
        bigGap: !!(pc.cmSek && bigGap(pc.cmSek, pc.pcSek)),
        label: pc.cmSek ? "japanskt snitt CM+PC"
          : "PriceCharting japanskt",
        detail: pc.cmSek && bigGap(pc.cmSek, pc.pcSek)
          ? `⚠️ stor skillnad — japanskt snitt Cardmarket ` +
            `${kr(pc.cmSek)} · PriceCharting ${kr(pc.pcSek)}`
          : pc.cmSek ? "japanskt snitt CM+PC"
          : `PriceCharting japanskt ${kr(pc.pcSek)}`};
    }
    // Shadowless/1st edition: värdet är PriceChartings
    // variantpris ensamt (pcBlendedSek) — CM unlimited och
    // sålda-snittet räknas aldrig in (Robin 2026-12-20).
    if (window.pcPrintVariant && window.pcPrintVariant(c)) {
      if (c.kind !== "ungraded" || c.suspect || c.priceUncertain ||
          (c.cardmarket && c.cardmarket.priceUncertain))
        return null;
      const pc = window.pcBlendedSek ? window.pcBlendedSek(c) : null;
      if (!pc || !pc.variant) return null;
      return {value: pc.value, cmSek: null, pcSek: pc.pcSek,
        soldSek: null, soldCount: 0, variant: pc.variant,
        label: "PriceCharting " + pc.variant,
        detail: `PriceCharting ${pc.variant} ${kr(pc.pcSek)}`};
    }
    // Reverse holo snittas mot hämtade reverse-priset
    // (pcBlendedSek) + Cardmarkets holo-pris; sålda-snittet är
    // basproduktens och räknas inte för variant (avgStats ger
    // null då). Annan variant snittas aldrig.
    const variantOk = !VARIANT_RE.test(c.title || "") ||
      /reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo/i
        .test(c.title || "");
    const cm0 = c.cardmarket || {};
    const exactOk = c.kind === "ungraded" && !c.suspect &&
      cm0.confidence === "exact" && Number.isInteger(cm0.idProduct) &&
      (cm0.candidates === 1 || cm0.productMatch === "verified-id" ||
        cm0.productMatch === "manual");
    if (!exactOk || !variantOk || c.priceUncertain ||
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
    const gap = pc && bigGap(c.normalPriceSek, pc.pcSek);
    const detail = gap
      ? "⚠️ stor skillnad — snitt " +
        [`Cardmarket ${kr(c.normalPriceSek)}`,
         `PriceCharting ${kr(pc.pcSek)}`,
         ...(soldSek > 0
           ? [`Sålda ${kr(soldSek)} (${st.count} sålda)`] : [])]
        .join(" · ")
      : "snitt " + names.join("+") +
        (soldSek > 0 ? ` · ${st.count} sålda` : "");
    return {value: Math.round(parts.reduce((s,v)=>s+v,0) / parts.length),
      cmSek: c.normalPriceSek, pcSek: pc ? pc.pcSek : null,
      soldSek: soldSek > 0 ? soldSek : null,
      soldCount: st ? st.count : 0, bigGap: !!gap,
      label: "snitt " + names.join("+"), detail};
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
  // Traderas säljaktivitet (Robin 2026-12-20): börsgraf över
  // HELA sålda-arkivet — staplar = antal sålda per dag, linje =
  // försäljning i kr per dag. Till skillnad från per-kort-
  // snittet räknas alla sålda med bud och faktiskt slutpris,
  // även minimala/osäkert matchade: det är aktivitet, inte
  // prisjämförelse. Ärligt i panelen: arkivet börjar när
  // insamlingen startade och täcker bara Pokémon-annonser
  // appen följt, inte hela Tradera. Dagens stapel är pågående.
  let activityRows = null;   // [{day,count,sum,bids}] äldst först
  let activityLoading = null;
  const dayKey = iso => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return null;
    return new Date(t).toLocaleDateString("sv-SE",
      {timeZone:"Europe/Stockholm"});
  };
  function aggregateActivity(cards){
    const byDay = new Map();
    for (const r of cards || []) {
      if (!r || !(r.finalPriceSek > 0)) continue;
      if (!((r.finalBidCount || r.bidCount) > 0)) continue;
      const day = dayKey(r.endDate);
      if (!day) continue;
      const b = byDay.get(day) || {day, count:0, sum:0, bids:0};
      b.count++; b.sum += r.finalPriceSek;
      b.bids += r.finalBidCount || r.bidCount || 0;
      byDay.set(day, b);
    }
    const days = [...byDay.values()].sort((a,b) => a.day.localeCompare(b.day));
    if (!days.length) return days;
    // Fyll tomma dagar mellan första och sista med nollor, så
    // x-axeln är ärlig tid och inte bara dagar med försäljning.
    const filled = [];
    const t0 = Date.parse(days[0].day + "T12:00:00Z");
    const t1 = Date.parse(days[days.length-1].day + "T12:00:00Z");
    for (let t = t0; t <= t1; t += 864e5) {
      const day = new Date(t).toISOString().slice(0,10);
      filled.push(byDay.get(day) || {day, count:0, sum:0, bids:0});
    }
    // Lång historik: veckobuckets i stället för oläsliga staplar.
    if (filled.length <= 62) return filled.map(b => ({...b, weekly:false}));
    const weeks = [];
    for (let i = 0; i < filled.length; i += 7) {
      const chunk = filled.slice(i, i+7);
      weeks.push({day: chunk[0].day, weekly:true,
        count: chunk.reduce((s,b)=>s+b.count,0),
        sum: chunk.reduce((s,b)=>s+b.sum,0),
        bids: chunk.reduce((s,b)=>s+b.bids,0)});
    }
    return weeks;
  }
  async function loadActivity(){
    if (activityRows) return activityRows;
    if (activityLoading) return activityLoading;
    activityLoading = (async () => {
      await loadIndex();
      const months = (index?.months || []).slice(0, 12);
      const cards = [];
      for (const m of months) {
        try { const d = await get(m.file); cards.push(...(d.cards || [])); }
        catch {}
      }
      activityRows = aggregateActivity(cards);
      return activityRows;
    })().finally(() => { activityLoading = null; fillActivityPlaceholders(); });
    return activityLoading;
  }
  function activityChartHtml(buckets){
    if (!buckets || !buckets.length) return "";
    const today = dayKey(new Date().toISOString());
    const W = 640, H = 320, L = 52, R = 66, T = 34, B = 34;
    const iw = W - L - R, ih = H - T - B;
    const maxCount = Math.max(...buckets.map(b => b.count), 1);
    const maxSum = Math.max(...buckets.map(b => b.sum), 1);
    const slot = iw / buckets.length;
    const bw = Math.max(2, Math.min(42, slot * 0.62));
    const cx = i => L + slot * i + slot / 2;
    const yC = v => T + ih - v / maxCount * ih;
    const yS = v => T + ih - v / maxSum * ih;
    const f = n => Math.round(n * 10) / 10;
    const compact = n => n >= 1e6
      ? (n/1e6).toLocaleString("sv-SE",{maximumFractionDigits:1}) + " M"
      : n >= 1e3 ? Math.round(n/1e3).toLocaleString("sv-SE") + " tkr"
      : String(Math.round(n));
    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const gy = T + ih - ih * i / 4;
      grid += `<line x1="${L}" y1="${f(gy)}" x2="${L+iw}" y2="${f(gy)}" class="sc-grid"/>` +
        `<text x="${L-6}" y="${f(gy+4)}" text-anchor="end" class="sc-axis">${Math.round(maxCount*i/4).toLocaleString("sv-SE")}</text>` +
        `<text x="${L+iw+8}" y="${f(gy+4)}" class="sc-axis">${compact(maxSum*i/4)}</text>`;
    }
    const dayLabel = b => new Date(b.day + "T12:00:00Z")
      .toLocaleDateString("sv-SE", {day:"numeric", month:"short", timeZone:"UTC"});
    const bars = buckets.map((b,i) => {
      const ongoing = !b.weekly && b.day === today;
      return `<rect x="${f(cx(i)-bw/2)}" y="${f(yC(b.count))}" width="${f(bw)}" ` +
        `height="${f(Math.max(0, T+ih-yC(b.count)))}" ` +
        `class="sc-bar${ongoing ? " sc-bar-today" : ""}">` +
        `<title>${esc(dayLabel(b))}${b.weekly ? " (vecka)" : ongoing ? " (idag, pågår)" : ""}: ` +
        `${b.count.toLocaleString("sv-SE")} sålda · ${kr(b.sum)} · ` +
        `${b.bids.toLocaleString("sv-SE")} bud</title></rect>`;
    }).join("");
    let line = "";
    for (let i = 1; i < buckets.length; i++) {
      const up = buckets[i].sum >= buckets[i-1].sum;
      line += `<line x1="${f(cx(i-1))}" y1="${f(yS(buckets[i-1].sum))}" ` +
        `x2="${f(cx(i))}" y2="${f(yS(buckets[i].sum))}" ` +
        `class="sc-line ${up ? "sc-up" : "sc-down"}"/>`;
    }
    const dots = buckets.map((b,i) =>
      `<circle cx="${f(cx(i))}" cy="${f(yS(b.sum))}" r="3.5" class="sc-dot">` +
      `<title>${esc(dayLabel(b))}: ${kr(b.sum)} (${b.count.toLocaleString("sv-SE")} sålda)</title></circle>`).join("");
    const nLab = Math.min(6, buckets.length), seen = new Set();
    let xlabels = "";
    for (let i = 0; i < nLab; i++) {
      const idx = nLab === 1 ? 0 : Math.round(i*(buckets.length-1)/(nLab-1));
      if (seen.has(idx)) continue; seen.add(idx);
      const anchor = idx === 0 ? "start" : idx === buckets.length-1 ? "end" : "middle";
      xlabels += `<text x="${f(cx(idx))}" y="${H-10}" text-anchor="${anchor}" class="sc-axis">${esc(dayLabel(buckets[idx]))}</text>`;
    }
    const totalCount = buckets.reduce((s,b)=>s+b.count,0);
    const totalSum = buckets.reduce((s,b)=>s+b.sum,0);
    const fullDays = buckets.filter(b => b.weekly || b.day !== today);
    const perDay = fullDays.length
      ? fullDays.reduce((s,b)=>s+b.count,0) /
        fullDays.reduce((s,b)=>s+(b.weekly?7:1),0) : 0;
    const weekly = buckets[0].weekly;
    return `<div class="panel"><strong>📈 Traderas säljaktivitet — Pokémon</strong>` +
      `<div class="quick">` +
      `<div><span>Sålda totalt</span><strong>${totalCount.toLocaleString("sv-SE")} st</strong></div>` +
      `<div><span>Försäljning totalt</span><strong>${kr(totalSum)}</strong></div>` +
      `<div><span>Snitt sålda/dag</span><strong>${Math.round(perDay).toLocaleString("sv-SE")} st</strong></div>` +
      `<div><span>Snittpris</span><strong>${totalCount ? kr(totalSum/totalCount) : "–"}</strong></div></div>` +
      `<div class="sold-chart"><div class="sc-head">` +
      `<span class="sc-dot-live"></span><strong>Sålda &amp; försäljning per ${weekly ? "vecka" : "dag"}</strong>` +
      `<span class="sc-utv">${esc(dayLabel(buckets[0]))} – ${esc(dayLabel(buckets[buckets.length-1]))}</span></div>` +
      `<div class="sc-legend"><span class="sc-key sc-key-bar"></span>Antal sålda (vänster axel)` +
      `<span class="sc-key sc-key-line"></span>Försäljning kr (höger axel)</div>` +
      `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Börsgraf över Traderas säljaktivitet: ` +
      `${totalCount} sålda för totalt ${kr(totalSum)}">` +
      grid + bars + line + dots + xlabels + `</svg></div>` +
      `<div class="small">Bara sålda med bud och faktiskt slutpris ur sålda-arkivet ` +
      `(Pokémon-annonser appen följt — inte hela Tradera). Arkivet börjar ` +
      `${esc(dayLabel(buckets[0]))}; dagens stapel är pågående och växer under dagen. ` +
      `Tryck/håll på en stapel eller punkt för dagens siffror.</div></div>`;
  }
  function fillActivityPlaceholders(){
    if (typeof document === "undefined" || !activityRows) return;
    document.querySelectorAll("[data-sold-activity]").forEach(el => {
      el.outerHTML = activityChartHtml(activityRows);
    });
  }
  function activityPanel(){
    if (activityRows) return activityChartHtml(activityRows);
    loadActivity().catch(() => null);
    return `<div class="panel" data-sold-activity><strong>📈 Traderas säljaktivitet — Pokémon</strong>` +
      `<div class="small">Laddar sålda-arkivet…</div></div>`;
  }
  if (typeof document !== "undefined")
    document.addEventListener("poketradera-corrections", () => {
      statsCache = null; fillAvgPlaceholders();
    });
  window.SoldArchive = {loadIndex, ensureNewest, refreshMarket, loadOlder, hasOlder,
    loadAll, flaggedQueue, flagCategory, effective, decisionOf, rawFlagOf,
    records, rowsFor, stats, tableHtml, chartHtml, isVerified, flagOf, avgLine,
    gradeOf, variantOf,
    aggregateActivity, activityChartHtml, activityPanel, loadActivity,
    avgStats, blended,
    get index(){ return index; },
    get loadedMonths(){ return loadedMonths; }};
})();
