const $ = id => document.getElementById(id);
const kr = n => n == null ? "–" : n.toLocaleString("sv-SE") + " kr";
const KIND = {graded:"Graderat", ungraded:"Ograderat", sealed:"Förseglat", lot:"Lot/samling", uncertain:"Osäkert"};
const METHOD = {"promo-code":"promo", number:"nummer/set", promo:"promo", "set+number":"set+nummer", "set+name":"set+namn", name:"namn"};
let cards = [];
const PAGE = 60;
let shown = PAGE;

function timeLeft(end){
  const ms = new Date(end) - Date.now();
  if (ms <= 0) return "avslutad";
  const m = Math.floor(ms/60000), h = Math.floor(m/60);
  return h ? `${h} h ${m%60} min kvar` : `${m} min kvar`;
}
function esc(s){const d=document.createElement("div");d.textContent=s??"";return d.innerHTML.replace(/"/g,"&quot;")}
// Kortbild först (TCGdex), sedan samma kort hos pokemontcg.io om TCGdex
// bildserver ligger nere (503 vid kontroll 2026-12-16), sist Tradera-
// thumbnail. Säljarens foto finns alltid via Tradera-länken.
function altCardImage(src){
  const m = /^https:\/\/assets\.tcgdex\.net\/en\/[^/]+\/([^/]+)\/([^/]+)\/high\.webp$/.exec(src || "");
  if (!m) return null;
  let set = decodeURIComponent(m[1]), num = decodeURIComponent(m[2]);
  // Set där TCGdex-id inte motsvarar pokemontcg.io-id: gissa inte,
  // då är Traderas thumbnail ärligare än ett möjligt felkort.
  if (/^(20|30|tk-|jumbo|fut|mee$|mfb$|sp$|wp$|xya$|cel25cc$|rc$|sv10\.5)/.test(set)) return null;
  const special = {"swsh10.5":"pgo", "swsh4.5sv":"swsh45sv"};
  set = special[set] || set.replace(/\.5/g, "pt5").replace(/^(sv|me)0(\d)/, "$1$2");
  if (/^\d+$/.test(num)) num = String(parseInt(num, 10));
  return `https://images.pokemontcg.io/${set}/${num}_hires.png`;
}
function imgFallback(img){
  if (!img.dataset.triedAlt) {
    img.dataset.triedAlt = "1";
    const alt = altCardImage(img.dataset.card || img.src);
    if (alt) { img.src = alt; return; }
  }
  const thumb = img.dataset.thumb;
  if (thumb && !img.dataset.triedThumb) {
    img.dataset.triedThumb = "1"; img.src = thumb;
    img.classList.remove("cardimg"); img.classList.add("thumb"); return;
  }
  img.outerHTML = `<div class="noimg">🃏</div>`;
}

function render(){
  const q = $("q").value.toLowerCase(), kind = $("kind").value,
        only = $("onlyMatched").checked, sort = $("sort").value;
  let list = cards.filter(c =>
    (!q || c.title.toLowerCase().includes(q)) &&
    (!kind || c.kind === kind) &&
    (!only || (c.normalPriceSek != null && !c.suspect)));
  const by = {
    deal:(a,b)=>(a.diffPct??1e9)-(b.diffPct??1e9),
    end:(a,b)=>new Date(a.endDate)-new Date(b.endDate),
    priceAsc:(a,b)=>(a.currentPriceSek??1e12)-(b.currentPriceSek??1e12),
    priceDesc:(a,b)=>(b.currentPriceSek??-1)-(a.currentPriceSek??-1),
  };
  list.sort(by[sort]);
  const total = list.length;
  list = list.slice(0, shown);
  $("grid").innerHTML = total ? list.map(c => {
    const cm = c.cardmarket;
    // Jämförelsepris/% bara vid exakt matchning, ograderat och ej flaggat.
    // Osäker/flaggad/förseglad/graderad: inget pris som ser exakt ut.
    const showPrice = cm && cm.confidence==="exact" && c.kind==="ungraded" && !c.suspect;
    const diff = (!showPrice || c.diffPct == null) ? "" :
      `<span class="diff ${c.diffPct<0?"good":"bad"}">${c.diffPct>0?"+":""}${c.diffPct}%</span>`;
    const reason = cm && cm.method ? ` · matchad via ${METHOD[cm.method]||cm.method}${cm.cardNumber?` ${esc(cm.cardNumber)}`:""}` : "";
    const cmLine = cm ? `<div class="small">Cardmarket: ${esc(cm.name)}` +
      (cm.setName?` · ${esc(cm.setName)}`:"") + reason +
      (cm.confidence==="exact" && cm.trendEur!=null?` · trend ${cm.trendEur} €`:"") +
      (cm.confidence==="exact" && cm.avg30Eur!=null?` · 30d ${cm.avg30Eur} €`:"") +
      (cm.confidence==="uncertain"?` · ⚠️ osäker matchning (${cm.candidates} varianter) — inget jämförelsepris`:"") +
      (c.suspect?` · ⚠️ misstänkt felmatchning (${esc(c.suspect)})`:"") +
      (c.traderaSuggestion?.suggested?` · Tradera-median sålt: ${kr(c.traderaSuggestion.suggested)}`:"") +
      `</div>` : "";
    // Frakt alltid synlig; okänd visas ärligt, aldrig gissad.
    const shipLine = `<div class="small">🚚 Frakt: ` +
      (c.shippingSek != null ? (c.shippingSek === 0 ? "gratis" : kr(c.shippingSek))
        : c.pickupOnly ? "bara avhämtning" : "okänd — se annonsen") + `</div>`;
    // Maxbud bara vid exakt matchning + känd frakt (räknas i fetch.py).
    const mb = c.maxBidSek;
    const maxBidLine = mb ? `<div class="maxbid">💡 Maxbud för 30–35% profit: ` +
        `<strong>${kr(mb.low)}–${kr(mb.high)}</strong>` +
        (c.currentPriceSek != null && c.currentPriceSek > mb.high
          ? ` <span class="diff bad">budet redan över</span>` : "") +
        `<div class="small">marknadspris/1,30–1,35 minus frakt, före ev. försäljningsavgifter</div></div>`
      : (showPrice && c.shippingSek != null
        ? `<div class="small">💡 Inget maxbud: frakten äter 30% marginal</div>` : "");
    const img = c.cardImage || c.thumbnail;
    return `<article class="card">
      ${img?`<img loading="lazy" class="${c.cardImage?"cardimg":"thumb"}" src="${esc(img)}" data-card="${esc(c.cardImage||"")}" data-thumb="${esc(c.thumbnail||"")}" onerror="imgFallback(this)" alt="${esc(cm?cm.name:c.title)}">`:`<div class="noimg">🃏</div>`}
      ${c.cardImage?`<div class="small imgcredit">Kortbild · <a href="${esc(c.url)}" target="_blank" rel="noopener">säljarens foto på Tradera ↗</a></div>`:""}
      <div class="body">
        <div><span class="badge ${c.kind}">${KIND[c.kind]||c.kind}${c.grade?" · "+esc(c.grade):""}</span>
        <span class="badge" data-end="${esc(c.endDate)}">⏳ ${timeLeft(c.endDate)}</span>${c.suspect?'<span class="badge suspect">⚠️ misstänkt felmatchning</span>':""}</div>
        <div class="title"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a></div>
        ${cmLine}
        ${shipLine}
        ${maxBidLine}
        <div class="prices">
          <div><div class="small">Nuvarande bud${c.bidCount!=null?` (${c.bidCount} bud)`:""}</div>
          <div class="now">${kr(c.currentPriceSek)}</div></div>
          <div class="normal"><div class="small">Brukar säljas för</div>
          <div>${showPrice?kr(c.normalPriceSek):"–"} ${diff}</div></div>
        </div>
        <div class="links"><a href="${esc(c.url)}" target="_blank" rel="noopener">Tradera ↗</a>
        <a href="${esc(c.priceChartingUrl)}" target="_blank" rel="noopener">PriceCharting ↗</a></div>
      </div></article>`;
  }).join("") + (total > list.length
    ? `<div class="empty">Visar ${list.length} av ${total} kort<br><button id="more" type="button">Visa fler</button></div>` : "")
    : `<div class="empty">Inga kort matchar filtret.</div>`;
  const more = $("more");
  if (more) more.addEventListener("click", () => { shown += PAGE; render(); });
}

fetch("data/today.json", {cache:"no-store"}).then(r=>{ if(!r.ok) throw new Error(r.status); return r.json(); }).then(d=>{
  cards = d.cards || [];
  $("meta").textContent =
    `${d.count} auktioner slutar ${d.date} · uppdaterad ${new Date(d.generatedAt).toLocaleString("sv-SE")}` +
    ` · källa: ${d.source} · 1 € = ${Number(d.eurSek).toFixed(2)} kr (${d.eurSekSource})`;
  render();
  // Uppdatera bara tidsbadgarna — full omritning varje minut laddade om
  // alla bilder och frös mobilen med 2000+ kort.
  setInterval(() => document.querySelectorAll("[data-end]").forEach(el =>
    el.textContent = "⏳ " + timeLeft(el.dataset.end)), 60000);
}).catch(e=>{ $("meta").textContent = "Kunde inte ladda data/today.json (" + e.message + ") — ladda om sidan."; });
for (const id of ["q","kind","sort","onlyMatched"])
  $(id).addEventListener("input", () => { shown = PAGE; render(); });
