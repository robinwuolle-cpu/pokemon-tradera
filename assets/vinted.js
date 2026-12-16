(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const label = {ungraded:"Ograderat",graded:"Graderat",sealed:"Förseglat",lot:"Lot/samling"};
  const format = (n, currency="SEK") => typeof n === "number" && Number.isFinite(n)
    ? new Intl.NumberFormat("sv-SE", {style:"currency",currency,maximumFractionDigits:2}).format(n) : "–";
  const safeUrl = (value, hosts) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && hosts.includes(url.hostname) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  };
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const link = (url, hosts, text) => {
    const safe = safeUrl(url, hosts);
    if (!safe) return document.createTextNode(text);
    const a = make("a", "", text);
    a.href = safe; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
  };
  let cards = [], shown = 60;
  const isMatched = c => c.kind === "ungraded" && c.cardmarket?.confidence === "exact" && Number.isInteger(c.cardmarket.idProduct) && (c.cardmarket.candidates === 1 || c.cardmarket.productMatch === "verified-id") && !c.suspect && Number.isFinite(c.normalPriceSek);
  const hasBuyerTotal = c => Number.isFinite(c.buyerTotalPriceSek) && c.buyerTotalPriceSek >= c.currentPriceSek;
  const priceHost = ["www.pricecharting.com"];
  const vintedHosts = ["www.vinted.se","vinted.se"];
  const imageHosts = ["assets.tcgdex.net", "images.pokemontcg.io", "cardcorpus.com", "www.cardcorpus.com", "assets.cardcorpus.com", "cdn.cardcorpus.com", "img.cardcorpus.com", "raw.githubusercontent.com"];
  function image(c) {
    const first = safeUrl(c.cardImage, imageHosts);
    const fallback = safeUrl(c.cardImageFallback, imageHosts);
    const placeholder = () => make("div", "noimg", "🃏");
    if (!first && !fallback) return placeholder();
    const img = make("img","cardimg");
    img.loading = "lazy"; img.alt = c.cardmarket?.name || c.title;
    let usedFallback = !first;
    img.src = first || fallback;
    img.addEventListener("error", () => {
      if (!usedFallback && fallback && fallback !== img.src) {
        usedFallback = true; img.src = fallback;
      } else img.replaceWith(placeholder());
    });
    return img;
  }
  function card(c) {
    const el = make("article","card");
    el.append(image(c));
    if (c.cardImage) el.append(make("div","small imgcredit", c.cardImageStandard ? "Kortbild: standardtryck (unlimited)" : "Referensbild – se annonsen för faktiskt skick"));
    const body = make("div","body");
    const badges = make("div");
    badges.append(make("span","badge " + (label[c.kind] ? c.kind : ""), (label[c.kind] || "Osäkert") + (c.grade ? " · " + c.grade : "")), make("span","badge","Fast pris"));
    if (c.suspect) badges.append(make("span","badge suspect","⚠️ Misstänkt felmatchning"));
    const title = make("div","title");
    title.append(link(c.url, vintedHosts, c.title));
    body.append(badges,title);
    if (c.titleSource === "url") body.append(make("div","small","Rubrik från annonslänken – kontrollera kortnummer och variant på Vinted"));
    if (c.variantNote) body.append(make("div","small","⚠️ Variant enligt annons: " + c.variantNote));
    if (c.cardmarket) {
      const cm = c.cardmarket;
      body.append(make("div","small","Cardmarket: " + cm.name + (cm.setName ? " · " + cm.setName : "") +
        (cm.cardNumber ? " · " + cm.cardNumber : "") +
        (cm.finish ? " · " + cm.finish : "") +
        (cm.confidence !== "exact" || (cm.candidates > 1 && cm.productMatch !== "verified-id") ? " · Osäker matchning" : "") +
        (cm.reason ? " · " + cm.reason : "")));
    }
    body.append(make("div","small","🚚 Frakt: okänd – se annonsen"));
    if (hasBuyerTotal(c)) body.append(make("div","small","Annonspris: " + format(c.currentPriceSek) + " · Vinted-avgift: " + format(c.buyerProtectionSek)));
    if (isMatched(c) && Number.isFinite(c.maxTotalPriceExclShippingSek)) {
      const max = make("div","maxbid","💡 Maxpris inkl. Vinted-avgift för 35% avkastning: " + format(c.maxTotalPriceExclShippingSek));
      max.append(make("div","small","Exklusive frakt. Dra av fraktkostnaden. Före ev. försäljningsavgifter."));
      body.append(max);
    }
    const prices = make("div","prices"), now = make("div"), normal = make("div","normal");
    now.append(make("div","small",hasBuyerTotal(c) ? "Vinted inkl. avgift" : "Annonspris (avgift okänd)"),make("div","now",format(hasBuyerTotal(c) ? c.buyerTotalPriceSek : c.currentPriceSek)));
    if (c.currency === "EUR") now.append(make("div","small",format(hasBuyerTotal(c) ? c.catalogTotal : c.price,"EUR")));
    normal.append(make("div","small","Cardmarket"));
    const ref = make("div","",isMatched(c) ? format(c.normalPriceSek) : "–");
    if (hasBuyerTotal(c) && isMatched(c) && Number.isFinite(c.diffPct)) {
      ref.append(document.createTextNode(" "),make("span","diff " + (c.diffPct < 0 ? "good" : "bad"),(c.diffPct>0?"+":"") + c.diffPct + "%"));
    }
    normal.append(ref); prices.append(now,normal); body.append(prices);
    const links = make("div","links");
    links.append(link(c.url,vintedHosts,"Vinted ↗"),link(c.priceChartingUrl,priceHost,"PriceCharting ↗"));
    if (c.cardmarket?.cardmarketUrl) links.append(link(c.cardmarket.cardmarketUrl,["www.cardmarket.com"],"Cardmarket ↗"));
    body.append(links); el.append(body);
    return el;
  }
  function render() {
    const q = $("q").value.trim().toLocaleLowerCase("sv-SE"), kind = $("kind").value, only = $("onlyMatched").checked;
    const rows = cards.filter(c => (!q || c.title.toLocaleLowerCase("sv-SE").includes(q)) &&
      (!kind || c.kind===kind) && (!only || isMatched(c)));
    const sorts = {deal:(a,b)=>(isMatched(a) && hasBuyerTotal(a) ? a.diffPct ?? Infinity : Infinity)-(isMatched(b) && hasBuyerTotal(b) ? b.diffPct ?? Infinity : Infinity),
      priceAsc:(a,b)=>(hasBuyerTotal(a)?a.buyerTotalPriceSek:Infinity)-(hasBuyerTotal(b)?b.buyerTotalPriceSek:Infinity),
      priceDesc:(a,b)=>(hasBuyerTotal(b)?b.buyerTotalPriceSek:-Infinity)-(hasBuyerTotal(a)?a.buyerTotalPriceSek:-Infinity)};
    rows.sort(sorts[$("sort").value] || sorts.deal);
    const grid = $("grid");
    grid.replaceChildren();
    if (!rows.length) {
      grid.append(make("div","empty",cards.length ? "Inga kort matchar filtret." : "Inga Vinted-annonser har hämtats ännu."));
      return;
    }
    rows.slice(0,shown).forEach(c => grid.append(card(c)));
    if (rows.length > shown) {
      const more = make("div","empty","Visar " + shown + " av " + rows.length + " kort");
      more.append(document.createElement("br"));
      const button = make("button","","Visa fler"); button.id = "more"; button.type = "button";
      button.addEventListener("click", () => { shown += 60; render(); });
      more.append(button); grid.append(more);
    }
  }
  for (const id of ["q","kind","sort","onlyMatched"]) $(id).addEventListener("input",() => { shown=60; render(); });
  fetch("data/vinted.json",{cache:"no-store"}).then(r => {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }).then(d => {
    cards = Array.isArray(d.cards) ? d.cards.filter(c => c && typeof c.title === "string" && Number.isFinite(c.currentPriceSek) && safeUrl(c.url,vintedHosts)) : [];
    const updated = d.generatedAt ? new Date(d.generatedAt).toLocaleString("sv-SE") : "inte hämtad ännu";
    $("meta").textContent = cards.length + " annonser" + (d.pagesFetched ? " · " + d.pagesFetched + " sidor" : "") + " · senast hämtad: " + updated;
    if (d.status === "disabled") $("status").textContent = "Automatisk Vinted-hämtning är ännu inte aktiverad. Vinted-tillstånd krävs; du kan fortfarande söka direkt på Vinted.";
    else if (d.status === "paused") $("status").textContent = "Automatisk hämtning pausad. " + (d.message || "") + (d.pauseUntil ? " Tidigaste nästa försök: " + new Date(d.pauseUntil).toLocaleString("sv-SE") : " Kräver kontroll innan återstart.") + (cards.length ? " Visar tidigare hämtade annonser." : "");
    else if (d.status === "partial") $("status").textContent = (d.message || "Hämtningen avslutades före sidgränsen.") + (d.cardmarketAvailable === false ? " Cardmarket kunde inte hämtas." : "");
    else if (d.status === "error") $("status").textContent = "Senaste hämtningen misslyckades. " + (cards.length ? "Visar äldre data, inte livepriser. " : "") + (d.message || "");
    else if (d.cardmarketAvailable === false) $("status").textContent = "Cardmarket kunde inte hämtas – annonspriser visas utan jämförelse.";
    else if (d.source === "lokal HTML") $("status").textContent = "Annonser importerade från lokalt sparad HTML; tillgängligheten är inte liveverifierad.";
    else if (d.generatedAt && Date.now() - new Date(d.generatedAt).getTime() > 2*60*60*1000)
      $("status").textContent = "Annonserna är äldre än två timmar. Kontrollera aktuellt pris och tillgänglighet på Vinted.";
    if (d.status === "partial" && d.generatedAt && Date.now() - new Date(d.generatedAt).getTime() > 2*60*60*1000)
      $("status").textContent += " Annonserna är äldre än två timmar.";
    render();
  }).catch(() => {
    $("meta").textContent = "Vinted-data kunde inte laddas.";
    $("status").textContent = "Försök ladda om sidan eller öppna Vinted direkt.";
    render();
  });
})();
