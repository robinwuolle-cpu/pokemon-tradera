const $ = id => document.getElementById(id);
const kr = n => n == null ? "–" : n.toLocaleString("sv-SE") + " kr";
const KIND = {graded:"Graderat", ungraded:"Ograderat", lot:"Lot/samling", uncertain:"Osäkert"};
let cards = [];

function timeLeft(end){
  const ms = new Date(end) - Date.now();
  if (ms <= 0) return "avslutad";
  const m = Math.floor(ms/60000), h = Math.floor(m/60);
  return h ? `${h} h ${m%60} min kvar` : `${m} min kvar`;
}
function esc(s){const d=document.createElement("div");d.textContent=s??"";return d.innerHTML}

function render(){
  const q = $("q").value.toLowerCase(), kind = $("kind").value,
        only = $("onlyMatched").checked, sort = $("sort").value;
  let list = cards.filter(c =>
    (!q || c.title.toLowerCase().includes(q)) &&
    (!kind || c.kind === kind) &&
    (!only || c.normalPriceSek != null));
  const by = {
    deal:(a,b)=>(a.diffPct??1e9)-(b.diffPct??1e9),
    end:(a,b)=>new Date(a.endDate)-new Date(b.endDate),
    priceAsc:(a,b)=>(a.currentPriceSek??1e12)-(b.currentPriceSek??1e12),
    priceDesc:(a,b)=>(b.currentPriceSek??-1)-(a.currentPriceSek??-1),
  };
  list.sort(by[sort]);
  $("grid").innerHTML = list.length ? list.map(c => {
    const cm = c.cardmarket;
    const diff = c.diffPct == null ? "" :
      `<span class="diff ${c.diffPct<0?"good":"bad"}">${c.diffPct>0?"+":""}${c.diffPct}%</span>`;
    const cmLine = cm ? `<div class="small">Cardmarket: ${esc(cm.name)}` +
      (cm.setName?` · ${esc(cm.setName)}${cm.cardNumber?` ${esc(cm.cardNumber)}`:""}`:"") +
      (cm.trendEur!=null?` · trend ${cm.trendEur} €`:"") +
      (cm.avg30Eur!=null?` · 30d ${cm.avg30Eur} €`:"") +
      (cm.confidence==="uncertain"?` · ⚠️ osäker matchning (${cm.candidates} varianter)`:"") +
      `</div>` : "";
    return `<article class="card">
      ${c.thumbnail?`<img loading="lazy" src="${esc(c.thumbnail)}" alt="">`:`<div class="noimg">🃏</div>`}
      <div class="body">
        <div><span class="badge ${c.kind}">${KIND[c.kind]||c.kind}${c.grade?" · "+esc(c.grade):""}</span>
        <span class="badge">⏳ ${timeLeft(c.endDate)}</span></div>
        <div class="title"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a></div>
        ${cmLine}
        <div class="prices">
          <div><div class="small">Nuvarande bud${c.bidCount!=null?` (${c.bidCount} bud)`:""}</div>
          <div class="now">${kr(c.currentPriceSek)}</div></div>
          <div class="normal"><div class="small">Brukar säljas för</div>
          <div>${kr(c.normalPriceSek)} ${diff}</div></div>
        </div>
        <div class="links"><a href="${esc(c.url)}" target="_blank" rel="noopener">Tradera ↗</a>
        <a href="${esc(c.priceChartingUrl)}" target="_blank" rel="noopener">PriceCharting ↗</a></div>
      </div></article>`;
  }).join("") : `<div class="empty">Inga kort matchar filtret.</div>`;
}

fetch("data/today.json", {cache:"no-store"}).then(r=>r.json()).then(d=>{
  cards = d.cards || [];
  $("meta").textContent =
    `${d.count} auktioner slutar ${d.date} · uppdaterad ${new Date(d.generatedAt).toLocaleString("sv-SE")}` +
    ` · källa: ${d.source} · 1 € = ${Number(d.eurSek).toFixed(2)} kr (${d.eurSekSource})`;
  render();
  setInterval(render, 60000);
}).catch(()=>{ $("meta").textContent = "Kunde inte ladda data/today.json — har hämtningen körts?"; });
for (const id of ["q","kind","sort","onlyMatched"])
  $(id).addEventListener("input", render);
