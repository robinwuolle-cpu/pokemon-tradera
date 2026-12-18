// Facebook Marketplace — testsida (Robin 2026-12-18).
// Marketplace har inget öppet API och annonserna kräver
// inloggning hos Facebook, så inget hämtas automatiskt och
// inget Facebook-lösenord efterfrågas. Testet består av
// sök-länkar till Marketplace + manuell prischeck: annonsens
// titel/pris klistras in och matchas mot samma Cardmarket-
// index (manual_index.json) och prisbas som resten av appen.
// Bara exakt namn+nummer ger pris; flera kandidater väljs
// med tryck, annars visas inget gissat värde. Testannonser
// sparas bara lokalt på enheten (localStorage).
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>\"']/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const kr = n => n == null || !Number.isFinite(n) ? "–"
    : Math.round(n).toLocaleString("sv-SE") + " kr";
  const norm = s => (s || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  const fbSearchUrl = q => "https://www.facebook.com/marketplace/search/?query=" +
    encodeURIComponent(q);

  // ---------- Snabbsökningar ----------
  const presets = ["Pokémon kort", "Pokémon Charizard", "Pokémon PSA",
    "Pokémon sealed", "Pokémon samling", "Pokémon 151"];
  document.getElementById("fbPresets").innerHTML = presets.map(p =>
    `<a class="chip" href="${esc(fbSearchUrl(p))}" target="_blank"
      rel="noopener noreferrer">${esc(p)} ↗</a>`).join("");
  document.getElementById("fbSearchForm").addEventListener("submit", e => {
    e.preventDefault();
    const q = document.getElementById("fbSearchInput").value.trim();
    if (q) window.open(fbSearchUrl(q), "_blank", "noopener");
  });

  // ---------- Prisindex ----------
  let cache = null;
  async function loadData() {
    if (cache) return cache;
    const get = url => fetch(url, {cache: "no-store"})
      .then(r => { if (!r.ok) throw new Error(url); return r.json(); })
      .catch(() => null);
    const [index, today] = await Promise.all([
      get("data/manual_index.json"), get("data/today.json")]);
    cache = {index, eurSek: (today && today.eurSek) || 11};
    return cache;
  }

  // Exakt matchning: kortnamnet som fras i titeln + tryckt
  // nummer (fraktion) måste stämma. 30th/Celebrations Classic
  // har egna regler i kortsöken — här gissas inget för dem,
  // kandidaterna visas och Robin väljer själv.
  function candidates(title) {
    if (!cache || !cache.index || !cache.index.cards) return [];
    const frac = title.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/);
    const tn = " " + norm(title) + " ";
    const out = [];
    for (const [key, e] of Object.entries(cache.index.cards)) {
      const [name, setName, label, idProduct, trendEur, avg30Eur,
             trendHoloEur, avg30HoloEur, cardImage] = e;
      if (!tn.includes(" " + norm(name) + " ")) continue;
      if (frac) {
        const [lid, den] = String(label || "").split("/");
        if (parseInt(lid, 10) !== parseInt(frac[1], 10)) continue;
        if (den != null && parseInt(den, 10) !== parseInt(frac[2], 10))
          continue;
      }
      out.push({key, setId: key.split("|")[0], name, setName, label,
        idProduct, trendEur, avg30Eur, trendHoloEur, avg30HoloEur,
        cardImage});
    }
    // Setnamn i titeln avgör; annars dyraste först så rätt
    // kort syns bland alternativen.
    const setHit = c => tn.includes(" " + norm(c.setName) + " ") ? 1 : 0;
    out.sort((a, b) => setHit(b) - setHit(a) ||
      (b.avg30Eur || b.trendEur || 0) - (a.avg30Eur || a.trendEur || 0));
    return out.slice(0, 12);
  }

  // Samma prisbas som korten: avg30 före trend, nära-noll
  // ignoreras som trasigt, >10× isär = osäkert pris.
  function valueSek(cand) {
    let trend = cand.trendEur, avg30 = cand.avg30Eur;
    if (trend != null && trend < 0.10 && avg30 >= 0.10) trend = null;
    if (avg30 != null && avg30 < 0.10 && trend >= 0.10) avg30 = null;
    if (trend != null && avg30 != null && trend > 0 && avg30 > 0 &&
        Math.max(trend, avg30) / Math.min(trend, avg30) > 10)
      return {sek: null, uncertain: true};
    const eur = avg30 != null ? avg30 : trend;
    return {sek: eur != null ? Math.round(eur * cache.eurSek) : null,
            uncertain: false};
  }

  // ---------- Sparade testannonser ----------
  const KEY = "pokemon-marketplace-test-v1";
  const load = () => { try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch { return []; } };
  const save = list => { try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {} };
  let items = load();   // {id,title,price,url,chosenKey}

  function validFbUrl(u) {
    try {
      const url = new URL(u);
      return url.protocol === "https:" &&
        /(^|\.)facebook\.com$/.test(url.hostname) ? url.href : null;
    } catch { return null; }
  }

  function render() {
    const el = document.getElementById("fbList");
    if (!items.length) {
      el.innerHTML = `<p class="chat-note">Inga testannonser ännu.
        Sök på Marketplace ovan, klistra in titel + pris så
        jämförs annonsen mot marknadspriset här.</p>`;
      return;
    }
    el.innerHTML = items.map(it => {
      const cands = candidates(it.title);
      const cand = cands.find(c => c.key === it.chosenKey) ||
        (cands.length === 1 ? cands[0] : null);
      let match = "";
      if (!cache || !cache.index)
        match = `<p class="chat-note">Prisindexet kunde inte hämtas.</p>`;
      else if (!cands.length)
        match = `<p class="chat-note">⚠️ Ingen exakt matchning på
          namn+nummer — inget värde visas. Lägg till kortnumret
          (t.ex. 4/102) i titeln.</p>`;
      else {
        if (cands.length > 1)
          match += `<div class="fbtest-chips">Flera kort matchar — välj rätt: ` +
            cands.map(c => `<button type="button" class="chip${
              cand && c.key === cand.key ? " active" : ""}"
              data-pick="${esc(it.id)}" data-key="${esc(c.key)}">${
              esc(c.name)} ${esc(c.label)} · ${esc(c.setName)}</button>`
            ).join("") + `</div>`;
        if (cand) {
          const v = valueSek(cand);
          const maxPrice = v.sek != null ? Math.round(v.sek / 1.35) : null;
          const pc = cache.index.pricecharting;
          const p = pc && pc.prices ? pc.prices[cand.key] : null;
          const cmCard = {title: `${cand.name} ${cand.label}`,
            cardmarket: {name: cand.name, setName: cand.setName,
              setId: cand.setId, cardNumber: cand.label,
              confidence: "exact", candidates: 1,
              idProduct: cand.idProduct, method: "manual",
              productMatch: "manual"}};
          const q = encodeURIComponent(`${cand.name} ${cand.label}`);
          const cmUrl = window.cardmarketUrl ? window.cardmarketUrl(cmCard)
            : "https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=" + q + "&language=1";
          const pcUrl = window.priceChartingUrl ? window.priceChartingUrl(cmCard)
            : "https://www.pricecharting.com/search-products?q=" + q + "&type=prices";
          let verdict = "";
          if (it.price != null && v.sek != null) {
            const diff = v.sek - it.price;
            verdict = `<div class="${it.price <= maxPrice ? "fbtest-good" : "fbtest-bad"}">
              ${it.price <= maxPrice ? "✅ Under maxpris (35 % profit)"
                : "❌ Över maxpris (35 % profit)"} ·
              potentiell vinst ${kr(diff)}</div>`;
          }
          match += `<div class="fbtest-match">
            ${cand.cardImage ? `<img class="fbtest-img" src="${esc(cand.cardImage)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
            <div>
              <strong>${esc(cand.name)} ${esc(cand.label)}</strong>
              <span class="chat-note">${esc(cand.setName)}</span>
              <div><a href="${esc(cmUrl)}">Cardmarket ↗</a>: ${v.uncertain
                ? "⚠️ osäkert pris (trend/30d avviker >10×)"
                : v.sek != null ? `värde <strong>${kr(v.sek)}</strong>`
                : "inget pris i prisguiden"}
                <span class="chat-note">trend ${cand.trendEur ?? "–"} € ·
                30d ${cand.avg30Eur ?? "–"} €</span></div>
              <div><a href="${esc(pcUrl)}">PriceCharting ↗</a>: ${p && p[0] != null
                ? `ograderad $${Number(p[0]).toFixed(2)}` +
                  (p[2] != null ? ` · PSA 10 $${Number(p[2]).toFixed(2)}` : "")
                : "inget hämtat pris ännu"}</div>
              ${maxPrice != null ? `<div>Maxpris 35 %: <strong>${kr(maxPrice)}</strong>
                <span class="chat-note">(exkl. frakt/avgifter)</span></div>` : ""}
              ${verdict}
            </div></div>`;
        }
      }
      const url = it.url ? validFbUrl(it.url) : null;
      return `<article class="fbtest-card">
        <div class="fbtest-head">
          <strong>${esc(it.title)}</strong>
          <button type="button" class="chip" data-del="${esc(it.id)}"
            aria-label="Ta bort testannonsen">✕</button>
        </div>
        <div>Annonspris: <strong>${it.price != null ? kr(it.price) : "–"}</strong>
          ${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">annonsen på Marketplace ↗</a>`
                : ` · <a href="${esc(fbSearchUrl(it.title))}" target="_blank" rel="noopener noreferrer">sök på Marketplace ↗</a>`}
        </div>
        ${match}
      </article>`;
    }).join("");
    el.querySelectorAll("[data-del]").forEach(b =>
      b.addEventListener("click", () => {
        items = items.filter(i => i.id !== b.dataset.del);
        save(items); render();
      }));
    el.querySelectorAll("[data-pick]").forEach(b =>
      b.addEventListener("click", () => {
        const it = items.find(i => i.id === b.dataset.pick);
        if (it) { it.chosenKey = b.dataset.key; save(items); render(); }
      }));
  }

  document.getElementById("fbAddForm").addEventListener("submit", async e => {
    e.preventDefault();
    const title = document.getElementById("fbTitle").value.trim();
    const priceRaw = document.getElementById("fbPrice").value;
    const urlRaw = document.getElementById("fbUrl").value.trim();
    const msg = document.getElementById("fbMsg");
    if (!title) return;
    if (urlRaw && !validFbUrl(urlRaw)) {
      msg.textContent = "Länken måste vara en facebook.com-länk — " +
        "annonsen sparades utan länk.";
    } else msg.textContent = "";
    items.unshift({id: String(Date.now()), title,
      price: priceRaw === "" ? null : Number(priceRaw),
      url: urlRaw ? validFbUrl(urlRaw) : null, chosenKey: null});
    save(items);
    document.getElementById("fbTitle").value = "";
    document.getElementById("fbPrice").value = "";
    document.getElementById("fbUrl").value = "";
    await loadData();
    render();
  });

  loadData().then(render);
  render();
})();
