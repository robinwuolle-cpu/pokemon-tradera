// Sök en Pokémon i alla källor (Robin 2026-12-18): t.ex.
// "Pikachu 6/12" visar träffar från Tradera (dagens avslut),
// Vinted (katalogen), Cardmarket (dagens prisguide via
// manual_index — samma prisbas som korten) och PriceCharting
// (Ungraded/Grade 9/PSA 10 i USD, hämtade server-side i
// workflowen till manual_index pricecharting-sektion — Robin har
// PriceChartings tillstånd; direktlänk till produkten när setet
// är känt, annars sökning). Finns flera kandidater
// (Pikachu 6/12 finns i tre McDonald's-set) väljs rätt med ett
// tryck. Data hämtas först vid första sökningen och cachas i
// minnet; annonserna är samma data som sidorna visar, så bud/
// priser är lika färska som listorna (åldersvarningen gäller).
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const kr = n => n == null || !Number.isFinite(n) ? "–"
    : Math.round(n).toLocaleString("sv-SE") + " kr";
  const norm = s => (s || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  const lidKey = lid => {
    const l = norm(lid).replace(/ /g, "");
    const m = /^([a-z]*)0*(\d+)$/.exec(l);
    return m ? m[1] + m[2] : l;
  };

  // ---------- UI ----------
  const header = document.querySelector("header");
  if (!header) return;
  const box = document.createElement("section");
  box.className = "poke-search";
  box.innerHTML = `
    <div id="pokeSearchResults" class="poke-search-results" hidden></div>`;
  header.after(box);
  // Sökfältet underst i menyraden på startsidan, under knapparna
  // Tradera/Vinted/Mix/💬/☰ (Robin 2026-12-18) — inte i
  // menypanelen. Resultatet visas under rubriken som förut.
  const form = document.createElement("form");
  form.id = "pokeSearchForm";
  form.className = "poke-search-form";
  form.innerHTML = `
      <input id="pokeSearchInput" type="search" autocomplete="off"
        placeholder="🔍 Sök Pokémon i alla källor, t.ex. Pikachu 6/12"
        aria-label="Sök Pokémon i Tradera, Vinted, Cardmarket och PriceCharting">
      <button type="submit">Sök</button>`;
  const navBar = document.querySelector(".market-tabs");
  if (navBar) navBar.appendChild(form); else box.prepend(form);
  const input = form.querySelector("#pokeSearchInput");
  const resultsEl = box.querySelector("#pokeSearchResults");

  let cache = null, cacheAt = 0;   // {today, vinted, index, eurSek}
  async function loadData() {
    if (cache && Date.now() - cacheAt < 5 * 60 * 1000) return cache;
    const get = url => fetch(url, {cache: "no-store"})
      .then(r => { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); })
      .catch(() => null);
    const [today, vinted, index] = await Promise.all([
      get("data/today.json"), get("data/vinted.json"),
      get("data/manual_index.json"),
      // Sålda-arkivet före render: värdet är snitt CM+PC+sålda.
      window.SoldArchive ? window.SoldArchive.ensureNewest()
        .catch(() => null) : null]);
    cacheAt = Date.now();
    cache = {today, vinted, index,
      pc: (index && index.pricecharting) || null,
      eurSek: (today && today.eurSek) || (vinted && vinted.eurSek) || 11};
    return cache;
  }

  // ---------- Tolka sökfrågan ----------
  // En hel annonsrubrik ska fungera: "Greninja ex 214/167 Holo
  // Twilight Masquerade Pokemon" filtreras till namn+nummer, och
  // varianten (holo/reverse holo/non-holo/1st edition/shadowless)
  // plockas ut för bättre träffar (annonsfilter, holo-pris,
  // PriceCharting-variant). Kvarvarande ord (t.ex. setnamnet)
  // används som dubbelkoll i candidates().
  const VARIANTS = [
    [/reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo/i,
      "reverse holo", "Reverse Holo"],
    [/non[\s-]*holo(?:foil)?|icke[\s-]*holo|utan[\s-]*holo/i,
      "non-holo", "Non-Holo"],
    [/1st edition|first edition|1:a upplagan|första upplagan/i,
      "1st edition", "1st Edition"],
    [/shadowless/i, "shadowless", "Shadowless"],
    [/stamped/i, "stamped", "Stamped"],
    [/\bholo(?:foil)?\b/i, "holo", "Holo"]];
  function parseQuery(q) {
    // Japansk promo (Robin 2026-12-19): 076/SM-P — numret före
    // koden, annan numrering än engelska SM76. Koden är
    // identiteten; engelska indexet får aldrig svara för den.
    const jp = q.match(/\b0*(\d{1,3})\s*\/\s*(SM|XY|BW|SV|S)\s*[-–—]?\s*P\b/i);
    const japanesePromo = jp
      ? `${String(+jp[1]).padStart(3, "0")}/${jp[2].toUpperCase()}-P` : null;
    const frac = !japanesePromo && q.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/);
    const promo = !frac && !japanesePromo &&
      q.match(/\b(SVP|SWSH|SM|XY|BW|DP|HGSS|MEP|SV|ME)\s*-?\s*(\d{1,3})\b/i);
    let variant = null, variantLabel = null;
    for (const [re, v, label] of VARIANTS)
      if (re.test(q)) { variant = v; variantLabel = label; break; }
    // Classic Collection-nytryck (Robin 2026-12-18): tryckt nummer
    // är originalets och Pikachu-30-ikonen skiljer nytrycket från
    // originalet — "Lugia 149/147 Holo 30th" är 30th Classic
    // Collection 029/30, inte Aquapolis-originalet. Bara 30th med
    // huvudsetets nämnare (138/128) är huvudsetet.
    const qn0 = norm(q);
    const anniv30 = /\b(30th|30 (arsjubileum|ars|ar|anniversary))\b/.test(qn0);
    // "30th Celebration" är paraplynamnet (PriceCharting/Cardmarket)
    // för huvudsetet + Classic-nytrycken: "Lugia 149/147 30th
    // celebration" ska ge alternativ att välja mellan (nytrycket
    // 029/30 med tryckt 149/147, huvudsetets Lugia 121/128 och
    // Aquapolis-originalet), inte ett enda tyst val — och utan
    // nummer ska 30th-korten komma först, inte dyra original
    // (Robin 2026-12-18). Syskonet "celebrations" likaså.
    const celeb30 = /\b30th\s+celebration\b/.test(qn0);
    const celebrations25 = !celeb30 && /\bcelebrations\b/.test(qn0);
    const classicPhrase = qn0.includes("classic collection");
    let classic = null;
    if (classicPhrase && anniv30) classic = "30th-c";
    else if (classicPhrase && qn0.includes("celebrations")) classic = "cel25cc";
    else if (classicPhrase) classic = "classic";
    else if (anniv30 && frac && parseInt(frac[2], 10) !== 128)
      classic = "30th-c";
    let name = q
      .replace(/\b30th\s+celebration\b|\b30th\s+classic\s+collection\b|\bcelebrations\s+classic\s+collection\b|\bclassic\s+collection\b|\bcelebrations?\b|\b30th\b|\b30[-\s]?(årsjubileum|års|år|anniversary)\b/gi, " ")
      .replace(/\b\d{1,3}\s*\/\s*\d{1,3}\b/, " ")
      .replace(/reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo|non[\s-]*holo(?:foil)?|icke[\s-]*holo|utan[\s-]*holo|1st edition|first edition|1:a upplagan|första upplagan|shadowless|stamped|\bholo(?:foil)?\b/gi, " ")
      .replace(/\b(pokemon|pokémon|card|kort|tcg|trading|rare|ultra|secret|illustration|full art|alt art|near mint|mint|nm|english|engelsk\w*|japanese|japansk\w*)\b/gi, " ");
    if (promo) name = name.replace(promo[0], " ");
    if (jp) name = name.replace(jp[0], " ");
    name = name.replace(/\bpromo\b/gi, " ").replace(/\s+/g, " ").trim();
    // Ren söksträng för externa sök-länkar: namn + nummer + variant
    // i stället för hela rubriken.
    const clean = [name,
      japanesePromo ? japanesePromo + " Japanese promo"
        : frac ? `${frac[1]}/${frac[2]}` : promo ? promo[0].toUpperCase() : null,
      celeb30 ? "30th celebration" : celebrations25 ? "celebrations" : null,
      variant].filter(Boolean).join(" ");
    return {name, num: frac ? frac[1] : promo ? promo[2] : null,
      denom: frac ? frac[2] : null,
      promo: promo ? promo[1].toUpperCase() : null,
      japanesePromo,
      japanese: !!japanesePromo ||
        /\b(japanese|japansk\w*)\b/i.test(q),
      variant, variantLabel, classic, celeb30, celebrations25,
      clean, raw: q.trim()};
  }

  // Kandidater ur Cardmarket-indexet: namn + nummer (och nämnare
  // när den angavs — Pikachu 6/12 ska inte ge 6/15 eller 6/10).
  function candidates(index, parsed) {
    if (!index || !index.cards) return [];
    // Japansk promo finns inte i engelska indexet (076/SM-P är
    // inte SM76): inga engelska kandidater, ärligt besked +
    // annonser/länkar på koden i stället för fel pris.
    if (parsed.japanesePromo) return [];
    const qn = norm(parsed.name);
    const out = [];
    // Paraplynamn ("30th celebration"/"celebrations") omfattar
    // huvudset + Classic-nytryck: båda ger alternativ. Ensamt
    // "classic collection" behåller classic-beteendet nedan.
    const scope = parsed.celeb30 ? ["30th", "30th-c"]
      : (parsed.celebrations25 && !parsed.classic)
        ? ["cel25", "cel25cc"] : null;
    // Angivet set vinner över nämnaren (Robin 2026-12-20):
    // "Charizard 4/102 Base Set 2" är Base Set 2 (tryckt 4/130),
    // utan setangivelse är 4/102 Base Set. Bara längsta setnamnet
    // i frågan räknas, annars kapas "Base Set 2" av "Base Set".
    const statedNames = [...new Set(Object.values(index.cards)
      .map(e => norm(e[1])))]
      .filter(sn => sn.length >= 5 && (" " + qn + " ").includes(" " + sn + " "));
    const longestStated = statedNames.length
      ? Math.max(...statedNames.map(sn => sn.length)) : 0;
    const statedSet = new Set(statedNames
      .filter(sn => sn.length === longestStated));
    for (const [key, e] of Object.entries(index.cards)) {
      const [name, setName, label, idProduct, trendEur, avg30Eur,
             trendHoloEur, avg30HoloEur, cardImage] = e;
      const lid = String(label || "").split("/")[0];
      const den = String(label || "").split("/")[1];
      const setId = key.split("|")[0];
      let original = false;
      if (scope) {
        if (scope.includes(setId) && !qn && parsed.num != null &&
            window.classicPrintedNum) {
          // "203/193 30th celebration" utan namn: nytrycket via
          // tryckta numret, huvudsetet via labelnumret — inte
          // hela seten som alternativ.
          const printed = window.classicPrintedNum(setId, lid);
          if (printed !== parseInt(parsed.num, 10) &&
              lidKey(lid) !== lidKey(parsed.num)) continue;
        }
        if (!scope.includes(setId)) {
          // Originaltrycket med exakt den tryckta fraktionen tas
          // med som sista alternativ (Aquapolis 149/147 bredvid
          // nytrycket), aldrig som tyst förstaval.
          if (!(parsed.num != null && parsed.denom != null &&
                lidKey(lid) === lidKey(parsed.num) && den != null &&
                parseInt(den, 10) === parseInt(parsed.denom, 10)))
            continue;
          original = true;
        }
      } else if (parsed.classic) {
        // Nytryck: fraktionen är originalets nummer, så bara
        // classic-setets kort med namnet räknas (029/30, inte
        // 149/147). Ensamt "classic collection" = båda seten,
        // Charizard ger då två kandidater att välja mellan.
        // Utan namn räcker fraktionen + 30th: "203/193 30th" är
        // Magikarp 030/30 via tryckta numret (Robin 2026-12-18);
        // indexlabeln 30/30 fungerar också.
        const targets = parsed.classic === "classic"
          ? ["30th-c", "cel25cc"] : [parsed.classic];
        if (!targets.includes(setId)) continue;
        if (parsed.num != null && parsed.denom != null &&
            window.classicPrintedNum) {
          const printed = window.classicPrintedNum(setId, lid);
          const labelHit = lidKey(lid) === lidKey(parsed.num) &&
            den != null && parseInt(den, 10) === parseInt(parsed.denom, 10);
          if (!labelHit && printed !== parseInt(parsed.num, 10)) continue;
        }
      } else {
        if (parsed.num != null && lidKey(lid) !== lidKey(parsed.num)) continue;
        if (parsed.denom != null && den != null &&
            parseInt(den, 10) !== parseInt(parsed.denom, 10) &&
            !statedSet.has(norm(setName))) continue;
      }
      const nn = norm(name);
      let score = 0;
      if (qn) {
        // Hela rubriker innehåller mer än namnet (setnamn m.m.):
        // kortnamnet som fras i frågan räknas också, och står
        // setnamnet med är det en dubbelkoll som avgör valet.
        const padded = " " + qn + " ";
        if (nn === qn) score = 3;
        else if (padded.includes(" " + nn + " ")) score = 2;
        else if (nn.startsWith(qn + " ") || nn.endsWith(" " + qn)) score = 1;
        else if (nn.includes(qn)) score = 0.5;
        else continue;
      }
      // I paraplyomfånget räcker inte delsträng (Mew ska inte ge
      // Mewtwo som alternativ); exakt/fras/prefix-suffix krävs.
      if (scope && qn && score < 1) continue;
      const sn = norm(setName);
      const setMatch = statedSet.has(sn) ? 1 : 0;
      out.push({key, setId: key.split("|")[0], name, setName, label,
        idProduct, trendEur, avg30Eur, trendHoloEur, avg30HoloEur,
        cardImage, cardImageStandard: !!e[9], score, setMatch, original});
    }
    if (scope) {
      const isClassic = c => ["30th-c", "cel25cc"].includes(c.setId);
      const labelNum = c => parseInt(c.label, 10) || 999;
      // Exakt label i omfånget vinner ensam (Lugia 121/128,
      // Pikachu ex 149/128, Lugia 29/30): fraktionen ÄR kortet.
      const exact = out.filter(c => !c.original &&
        parsed.num != null && parsed.denom != null &&
        lidKey(String(c.label).split("/")[0]) === lidKey(parsed.num) &&
        String(c.label).split("/")[1] != null &&
        parseInt(String(c.label).split("/")[1], 10) ===
          parseInt(parsed.denom, 10));
      if (exact.length)
        return exact.sort((a, b) => b.score - a.score ||
          labelNum(a) - labelNum(b)).slice(0, 12);
      // Tryckt originalfraktion (149/147): nytrycket först, sedan
      // huvudsetets namne, originalet sist. Utan nummer: namnträff
      // och lägst label först, så Classic-Pikachu 014/30 syns
      // bland huvudsetets många Pikachu i stället för att kapas.
      return out.sort((a, b) =>
        (a.original - b.original) ||
        (parsed.num != null ? isClassic(b) - isClassic(a) : 0) ||
        b.score - a.score || labelNum(a) - labelNum(b) ||
        (b.avg30Eur || 0) - (a.avg30Eur || 0)).slice(0, 12);
    }
    // Angav rubriken setet behålls bara kandidater ur det setet.
    const inSet = out.filter(c => c.setMatch);
    return (inSet.length ? inSet : out)
      .sort((a, b) => b.setMatch - a.setMatch || b.score - a.score ||
        (b.avg30Eur || 0) - (a.avg30Eur || 0)).slice(0, 12);
  }

  // Samma prisbas som korten: avg30 före trend, nära-noll trasigt,
  // >10x isär = osäkert pris utan värde.
  function priceBasisEur(trend, avg30) {
    const vals = [trend, avg30].filter(v => typeof v === "number" && v > 0);
    if (!vals.length) return {eur: null, uncertain: false};
    if (vals.length === 2) {
      const lo = Math.min(...vals), hi = Math.max(...vals);
      if (lo < 0.10 && hi >= 0.10) return {eur: hi, uncertain: false};
      if (hi / lo > 10) return {eur: null, uncertain: true};
    }
    return {eur: (typeof avg30 === "number" && avg30 > 0) ? avg30 : trend,
      uncertain: false};
  }

  // Annonser som är samma kort. Flera nivåer, för rubriker är
  // sällan kompletta (Robin 2026-12-18: Pikachu 6/12 gav 0 träffar
  // trots annonser i datan):
  // 1) samma idProduct (även osäker variantmatchning i datan),
  // 2) datans identifiering = samma namn+nummer+set,
  // 3) rubrik med namn + nummerfraktion (6/12, 06/012, #6/12),
  // 4) rubrik med namn + setnamn utan nummer (t.ex. "Pikachu
  //    McDonald's Collection 2016") när namnet är unikt i setet
  //    och rubriken inte anger ett annat nummer.
  // Finns inga exakta visas närmaste annonser med samma namn
  // separat (nearHits) i stället för bara "(0)" — datan är bara
  // dagens Tradera-avslut + Vinted-katalogen, inte hela sajterna.
  function nameInTitle(title, qn) {
    if (!qn) return false;
    const t = " " + norm(title) + " ";
    if (!t.includes(" " + qn + " ")) return false;
    // "Pikachu ex …" är inte Pikachu: suffix som gör det till ett
    // annat kort avvisas när sökta namnet saknar suffixet.
    const after = t.split(" " + qn + " ")[1] || "";
    if (!/(^| )(ex|gx|v|vmax|vstar)$/.test(qn) &&
        /^(ex|gx|v|vmax|vstar) /.test(after)) return false;
    return true;
  }
  function titleFracs(title) {
    return [...String(title || "").matchAll(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/g)]
      .map(m => [parseInt(m[1], 10), parseInt(m[2], 10)]);
  }
  function listingHits(cards, cand, parsed, allCands) {
    const qn = norm(cand ? cand.name : parsed.name);
    const setN = cand ? norm(cand.setName) : "";
    const nameUniqueInSet = cand && !(allCands || []).some(c =>
      c !== cand && norm(c.name) === qn && norm(c.setName) === setN);
    const hits = (cards || []).filter(c => {
      // Japansk promo: rubriken med promo-koden (076/SM-P,
      // 76/SM-P, SM-P 076) är träffen, namnet får gärna stämma
      // men koden ensam räcker — den är entydig.
      if (parsed.japanesePromo) {
        const t = norm(c.title).replace(/ /g, "");
        const [numPart, setPart] = parsed.japanesePromo.split("/");
        const code = norm(parsed.japanesePromo).replace(/ /g, "");
        const bare = code.replace(/^0+/, "");
        const reversed = norm(setPart + numPart).replace(/ /g, "");
        const reversedBare = norm(setPart + String(+numPart)).replace(/ /g, "");
        return t.includes(code) || t.includes(bare) ||
          t.includes(reversed) || t.includes(reversedBare);
      }
      const cm = c.cardmarket || {};
      if (cand && cm.idProduct != null && cm.idProduct === cand.idProduct)
        return true;
      if (cand && cm.name && norm(cm.name) === qn && cm.cardNumber) {
        const [lid, den] = String(cm.cardNumber).split("/");
        if (lidKey(lid) === lidKey(cand.label.split("/")[0]) &&
            (den == null || cand.label.split("/")[1] == null ||
             parseInt(den, 10) === parseInt(cand.label.split("/")[1], 10)) &&
            (!cm.setId || cm.setId === cand.setId)) return true;
      }
      if (!nameInTitle(c.title, qn)) return false;
      const fracs = titleFracs(c.title);
      if (parsed.num != null && parsed.denom != null &&
          fracs.some(([n, d]) => n === parseInt(parsed.num, 10) &&
            d === parseInt(parsed.denom, 10))) return true;
      if (cand && setN && nameUniqueInSet &&
          (" " + norm(c.title) + " ").includes(" " + setN + " ") &&
          !fracs.length) return true;
      return parsed.num == null && !cand;
    });
    // Variant angiven i sökningen (holo/reverse/1st edition …):
    // annonser som säger samma variant är bättre träffar — finns
    // sådana visas bara de, annars alla (varianten kan vara
    // underförstådd i rubriken, t.ex. holo på en secret rare).
    if (parsed.variant) {
      const vre = {
        "reverse holo": /reverse|omvänd/i,
        "non-holo": /non[\s-]*holo|icke[\s-]*holo|utan[\s-]*holo/i,
        "1st edition": /1st edition|first edition|1:a upplagan/i,
        "shadowless": /shadowless/i,
        "stamped": /stamped/i,
        "holo": /\bholo/i}[parsed.variant];
      const vh = hits.filter(c => vre.test(c.title || "") &&
        // "holo" ska inte räkna reverse/non-holo-annonser som holo.
        (parsed.variant !== "holo" ||
          !/reverse|non[\s-]*holo/i.test(c.title || "")));
      if (vh.length) return vh.slice(0, 20);
    }
    return hits.slice(0, 20);
  }
  // Närmaste annonser med samma namn när exakta saknas, så det
  // syns att sökningen fungerar och vad som faktiskt finns ute
  // (t.ex. Pikachu 4/12 McDonald's i stället för 6/12).
  function nearHits(cards, cand, parsed) {
    const qn = norm(cand ? cand.name : parsed.name);
    if (!qn) return [];
    const setWords = cand ? norm(cand.setName).split(" ")
      .filter(w => w.length > 3 && !/^(collection|promo|promos)$/.test(w)) : [];
    return (cards || [])
      .filter(c => nameInTitle(c.title, qn))
      .map(c => {
        const t = " " + norm(c.title) + " ";
        const cm = c.cardmarket || {};
        let score = 0;
        if (cm.name && norm(cm.name) === qn) score += 2;
        for (const w of setWords) if (t.includes(" " + w + " ")) score += 2;
        if (cand && cm.setId === cand.setId) score += 3;
        return {c, score};
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5).map(x => x.c);
  }

  // Kortbild med reservkedja: TCGdex saknar bild för vissa set
  // (t.ex. McDonald's — URL:en ger 404 och bilden försvann tyst).
  // Då provas samma kort hos pokemontcg.io, sedan annonsens
  // thumbnail/säljarfoto, sist en platshållare i samma storlek.
  function altCardImage(cand) {
    const m = /^https:\/\/assets\.tcgdex\.net\/en\/[^/]+\/([^/]+)\/([^/]+)\/high\.webp$/
      .exec(cand.cardImage || "");
    if (!m || cand.cardImageStandard) return null;
    let set = decodeURIComponent(m[1]), num = decodeURIComponent(m[2]);
    const mc = /^20(\d\d)/.exec(set);
    if (mc) set = "mcd" + mc[1];
    else if (/^(30|tk-|jumbo|fut|mee$|mfb$|sp$|wp$|xya$|cel25cc$|rc$|sv10\.5)/.test(set))
      return null;
    else {
      const special = {"swsh10.5": "pgo", "swsh4.5sv": "swsh45sv"};
      set = special[set] || set.replace(/\.5/g, "pt5")
        .replace(/^(sv|me)0(\d)/, "$1$2");
    }
    if (/^\d+$/.test(num)) num = String(parseInt(num, 10));
    return `https://images.pokemontcg.io/${set}/${num}_hires.png`;
  }
  function cardImgHtml(cand, hits) {
    const srcs = [cand.cardImage, altCardImage(cand),
      ...hits.map(c => c.thumbnail || c.sellerImage)]
      .filter((v, i, a) => v && a.indexOf(v) === i);
    if (!srcs.length)
      return `<div class="poke-search-noimg" aria-hidden="true">🃏</div>`;
    return `<img class="poke-search-img" src="${esc(srcs[0])}"
      data-srcs="${esc(JSON.stringify(srcs.slice(1)))}"
      alt="${esc(cand.name)} ${esc(cand.label)}" loading="lazy">`;
  }

  function listingRow(c, source) {
    const price = source === "vinted"
      ? (c.buyerTotalPriceSek ?? c.currentPriceSek) : c.currentPriceSek;
    const end = c.endDate
      ? " · slutar " + new Date(c.endDate).toLocaleTimeString("sv-SE",
          {hour: "2-digit", minute: "2-digit"}) : "";
    const bids = c.bidCount != null ? ` · ${c.bidCount} bud` : "";
    const ship = c.shippingSek != null ? ` · frakt ${kr(c.shippingSek)}`
      : source === "vinted" ? " · frakt okänd" : "";
    const thumb = c.thumbnail || c.sellerImage || c.cardImage;
    // Vinted-säljaren länkas till garderoben filtrerad på Pokémon.
    let sellerUrl = null;
    if (source === "vinted" && c.sellerUrl) {
      try {
        const u = new URL(c.sellerUrl);
        if (u.protocol === "https:" &&
            ["www.vinted.se", "vinted.se"].includes(u.hostname) &&
            /^\/member\/\d+(?:-[^/]+)?\/?$/.test(u.pathname)) {
          u.search = "?search_text=Pok%C3%A9mon";
          sellerUrl = u.href;
        }
      } catch {}
    }
    return `<li>${thumb ? `<img class="poke-search-thumb" src="${esc(thumb)}"
      alt="" loading="lazy" onerror="this.remove()">` : ""}
      <span><a href="${esc(/^https?:\/\//i.test(c.url||"") ? c.url : "#")}">${esc(c.title)}</a>
      <span class="poke-search-meta">${source === "vinted" ? "pris" : "bud"}
      <strong>${kr(price)}</strong>${bids}${end}${ship}${
      c.seller ? (sellerUrl
        ? ` · <a href="${esc(sellerUrl)}">${esc(c.seller)} — alla Pokémonkort ↗</a>`
        : ` · ${esc(c.seller)}`) : ""}</span></span></li>`;
  }

  // PriceCharting-pris ur manual_index pricecharting-sektion
  // ([ungradedUsd, grade9Usd, psa10Usd, hämtdatum]), hämtat
  // server-side i workflowen. Saknas det (setet inte roterat in
  // ännu eller promo utan konsol) sägs det ärligt — ordet
  // PriceCharting är länken till produkten/sökningen.
  function pcLine(cand, parsed) {
    const pc = cache.pc;
    if (parsed && parsed.japanese && !parsed.japanesePromo) {
      const e = pc && pc.japanesePrices
        ? pc.japanesePrices[cand.key] : null;
      if (!e || !e.p || e.p[0] == null)
        return "inget hämtat japanskt pris ännu för det här kortet " +
          `<span class="poke-search-meta">(japanska konsolen ` +
          `hämtas när japansk annons väntar)</span>`;
      const usd = n => n == null ? null
        : "$" + n.toLocaleString("en-US",
            {minimumFractionDigits: 2, maximumFractionDigits: 2});
      const sek = pc.usdSek ? ` (≈${kr(e.p[0] * pc.usdSek)})` : "";
      const grades = [e.p[1] != null ? `Grade 9 ${usd(e.p[1])}` : null,
        e.p[2] != null ? `PSA 10 ${usd(e.p[2])}` : null]
        .filter(Boolean).join(" · ");
      return `japanskt ograderad <strong>${usd(e.p[0])}</strong>${sek}` +
        (grades ? ` · ${grades}` : "") +
        ` <span class="poke-search-meta">hämtat ${esc(e.d || "")}` +
        (pc.usdSek ? ` · 1 $ = ${pc.usdSek} kr` : "") + `</span>`;
    }
    const base = pc && pc.prices ? pc.prices[cand.key] : null;
    // Variant i sökningen (reverse holo m.fl., Robin 2026-12-20:
    // "Ditto 63/113 Reverse Holo"): variantpriset hämtas separat
    // till variantPrices och visas — baspriset visas aldrig som
    // variantens. Saknas variantpriset ännu sägs det ärligt.
    const slug = parsed && parsed.variant && parsed.variant !== "holo"
      ? parsed.variant.replace(/ /g, "-") : null;
    const vp = slug && pc && pc.variantPrices
      ? pc.variantPrices[cand.key + "|" + slug] : null;
    const p = (vp && vp[0] != null) ? vp : base;
    if (!p || p[0] == null)
      return `inget hämtat ${slug ? esc(parsed.variantLabel) + "-" : ""}pris ännu för det här kortet ` +
        `<span class="poke-search-meta">(seten hämtas i rotation ` +
        `i workflowen)</span>`;
    if (slug && !(vp && vp[0] != null))
      return `inget hämtat ${esc(parsed.variantLabel)}-pris ännu ` +
        `<span class="poke-search-meta">(basprodukt ograderad ` +
        `$${p[0].toLocaleString("en-US",
          {minimumFractionDigits: 2, maximumFractionDigits: 2})})</span>`;
    const usd = n => n == null ? null
      : "$" + n.toLocaleString("en-US",
          {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const sek = pc.usdSek ? ` (≈${kr(p[0] * pc.usdSek)})` : "";
    const grades = [p[1] != null ? `Grade 9 ${usd(p[1])}` : null,
      p[2] != null ? `PSA 10 ${usd(p[2])}` : null]
      .filter(Boolean).join(" · ");
    return `${slug ? esc(parsed.variantLabel) + " " : ""}ograderad <strong>${usd(p[0])}</strong>${sek}` +
      (grades ? ` · ${grades}` : "") +
      ` <span class="poke-search-meta">hämtat ${esc(p[3] || "")}` +
      (pc.usdSek ? ` · 1 $ = ${pc.usdSek} kr` : "") + `</span>`;
  }

  // Ramfärg efter Pokémonens element (Robin 2026-12-18):
  // Charizard röd (eld), Venusaur grön (gräs), Pikachu gul (el).
  // Kortets typ hämtas från TCGdex (samma källa som kortbilderna,
  // CORS-öppen) så även tera-/specialtryck får rätt färg; en liten
  // artkarta ger färg direkt för vanliga Pokémon medan hämtningen
  // pågår eller om den fallerar. Okänt = guld som förut.
  const TYPE_COLORS = {Fire: "#e3350d", Grass: "#3fa34d",
    Lightning: "#f8d030", Water: "#2a75bb", Psychic: "#a040a0",
    Fighting: "#c03028", Darkness: "#5a4a6a", Metal: "#a8a8c0",
    Dragon: "#7038f8", Colorless: "#c8c8b8", Fairy: "#ee99ac"};
  const TYPE_SV = {Fire: "🔥 Eld", Grass: "🌿 Gräs",
    Lightning: "⚡ El", Water: "💧 Vatten", Psychic: "🔮 Psykisk",
    Fighting: "🥊 Kamp", Darkness: "🌑 Mörker", Metal: "⚙️ Metall",
    Dragon: "🐉 Drake", Colorless: "⭐ Färglös", Fairy: "🧚 Fe"};
  const SPECIES_TYPE = {pikachu:"Lightning",raichu:"Lightning",
    charizard:"Fire",charmeleon:"Fire",charmander:"Fire",
    venusaur:"Grass",ivysaur:"Grass",bulbasaur:"Grass",
    blastoise:"Water",wartortle:"Water",squirtle:"Water",
    gengar:"Psychic",alakazam:"Psychic",mewtwo:"Psychic",mew:"Psychic",
    eevee:"Colorless",snorlax:"Colorless",dragonite:"Dragon",
    gyarados:"Water",lapras:"Water",arcanine:"Fire",ninetales:"Fire",
    jolteon:"Lightning",flareon:"Fire",vaporeon:"Water",
    espeon:"Psychic",umbreon:"Darkness",leafeon:"Grass",
    glaceon:"Water",sylveon:"Fairy",lucario:"Fighting",
    garchomp:"Dragon",rayquaza:"Dragon",lugia:"Psychic",
    hooh:"Fire",celebi:"Grass",greninja:"Water",sceptile:"Grass",
    blaziken:"Fire",swampert:"Water",gardevoir:"Psychic",
    tyranitar:"Darkness",salamence:"Dragon",metagross:"Metal",
    absol:"Darkness",zoroark:"Darkness",mimikyu:"Psychic",
    rowlet:"Grass",litten:"Fire",popplio:"Water",grookey:"Grass",
    scorbunny:"Fire",sobble:"Water",sprigatito:"Grass",
    fuecoco:"Fire",quaxly:"Water",magikarp:"Water",ditto:"Colorless",
    porygon:"Colorless",aerodactyl:"Fighting",kabutops:"Water",
    omastar:"Water",articuno:"Water",zapdos:"Lightning",
    moltres:"Fire",dratini:"Dragon",dragonair:"Dragon",
    bulbasaur:"Grass",oddish:"Grass",bellsprout:"Grass",
    vulpix:"Fire",growlithe:"Fire",ponyta:"Fire",magnemite:"Lightning",
    voltorb:"Lightning",electabuzz:"Lightning",magmar:"Fire",
    jynx:"Psychic",tauros:"Colorless",onix:"Fighting",
    machamp:"Fighting",golem:"Fighting",rhydon:"Fighting",
    kangaskhan:"Colorless",scyther:"Grass",pinsir:"Grass",
    heracross:"Grass",skarmory:"Metal",steelix:"Metal",
    scizor:"Metal",haxorus:"Dragon",hydreigon:"Dragon",
    goodra:"Dragon",dragapult:"Dragon",toxtricity:"Lightning",
    corviknight:"Metal",alcremie:"Fairy",hatterene:"Psychic"};
  const typeCache = {};
  let renderToken = 0;
  function guessType(name) {
    const words = norm(name).split(" ")
      .filter(w => !["mega","dark","light","shining","radiant","hisuian",
        "galarian","alolan","paldean","ex","gx","v","vmax","vstar","m"].includes(w));
    for (const w of words) if (SPECIES_TYPE[w]) return SPECIES_TYPE[w];
    return null;
  }
  function applyTypeColor(cand, token) {
    const set = type => {
      if (token !== renderToken || !type || !TYPE_COLORS[type]) return;
      resultsEl.style.setProperty("--poke-type", TYPE_COLORS[type]);
      form.style.setProperty("--poke-type", TYPE_COLORS[type]);
      resultsEl.dataset.type = type;
      const badge = resultsEl.querySelector(".poke-search-type");
      if (badge) badge.textContent = " · " + (TYPE_SV[type] || type);
    };
    if (!cand) return;
    set(guessType(cand.name));
    if (cand.key in typeCache) { set(typeCache[cand.key]); return; }
    const [setId, lid] = cand.key.split("|");
    fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(setId)}-${encodeURIComponent(lid)}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        const type = d && d.types && d.types[0] || null;
        typeCache[cand.key] = type;
        set(type);
      }).catch(() => {});
  }

  let current = null;   // {parsed, cands, chosen}
  function render() {
    const token = ++renderToken;
    const {parsed, cands, chosen} = current;
    const cand = cands[chosen] || null;
    const todayCards = cache.today ? cache.today.cards : [];
    const vintedCards = cache.vinted ? cache.vinted.cards : [];
    const tHits = listingHits(todayCards, cand, parsed, cands);
    const vHits = listingHits(vintedCards, cand, parsed, cands);
    const tNear = tHits.length ? [] : nearHits(todayCards, cand, parsed);
    const vNear = vHits.length ? [] : nearHits(vintedCards, cand, parsed);
    // Externa sök-länkar: identifierat kort ger exakt
    // namn+nummer+variant (t.ex. "Greninja ex 214/167 holo"),
    // annars den rensade söksträngen.
    const candClassic = cand &&
      ["30th-c", "cel25cc"].includes(cand.setId);
    const q = encodeURIComponent(cand
      ? (candClassic && parsed.num != null && parsed.denom != null
          // Nytryck säljs under originalets tryckta nummer + 30th.
          ? `${cand.name} ${parsed.num}/${parsed.denom} ${
              cand.setId === "cel25cc" ? "Celebrations" : "30th"}`
          : `${cand.name} ${cand.label}`) +
        (parsed.variant ? " " + parsed.variant : "")
      : parsed.clean || parsed.raw);
    let html = `<div class="poke-search-head">
      <strong>🔍 ${esc(parsed.raw)}</strong>
      <button type="button" id="pokeSearchClose" aria-label="Stäng sökresultatet">✕</button></div>`;
    if (cands.length > 1)
      html += `<div class="poke-search-cands">Flera kort matchar — välj rätt: ` +
        cands.map((c, i) => `<button type="button" class="chip${
          i === chosen ? " active" : ""}" data-cand="${i}">${esc(c.name)}
          ${esc(c.label)} · ${esc(c.setName)}</button>`).join("") + `</div>`;
    if (cand) {
      // Holo/reverse i sökningen: Cardmarkets holo-pris när det
      // finns (samma regel som manuella matchningar i listorna).
      const useHolo = (parsed.variant === "holo" ||
        parsed.variant === "reverse holo") &&
        (cand.trendHoloEur || cand.avg30HoloEur);
      const trendEur = useHolo ? cand.trendHoloEur : cand.trendEur;
      const avg30Eur = useHolo ? cand.avg30HoloEur : cand.avg30Eur;
      const basis = priceBasisEur(trendEur, avg30Eur);
      const cmSek = basis.eur ? Math.round(basis.eur * cache.eurSek) : null;
      // Snitt CM+PC+sålda även i söken (Robin 2026-12-19): samma
      // värde som annonskorten, lika vikt per källa. Reverse
      // holo snittas mot hämtade reverse-priset (variantPrices)
      // + Cardmarkets holo-pris; annan variant (non-holo/1st/
      // shadowless/stamped) får inget snitt, och osäkert
      // Cardmarket-pris snittas aldrig. Sålda-delen är bara
      // verifierade slutpriser med bud ur arkivet (basprodukten,
      // räknas inte för variant).
      const pcP = parsed.variant === "reverse holo"
        ? (cache.pc && cache.pc.variantPrices
            ? cache.pc.variantPrices[cand.key + "|reverse-holo"] : null)
        : cache.pc && cache.pc.prices ? cache.pc.prices[cand.key] : null;
      const pcSek = pcP && pcP[0] != null && cache.pc.usdSek &&
        (!parsed.variant || parsed.variant === "holo" ||
         parsed.variant === "reverse holo")
        ? Math.round(pcP[0] * cache.pc.usdSek) : null;
      const soldSt = window.SoldArchive && cand.idProduct != null &&
        (!parsed.variant || parsed.variant === "holo")
        ? window.SoldArchive.avgStats({kind: "ungraded",
            title: `${cand.name} ${cand.label}`,
            cardmarket: {confidence: "exact", candidates: 1,
              idProduct: cand.idProduct}}) : null;
      const soldSek = soldSt ? Math.round(soldSt.avg) : null;
      const blendParts = cmSek != null && !basis.uncertain
        ? [cmSek, ...(pcSek != null ? [pcSek] : []),
           ...(soldSek > 0 ? [soldSek] : [])] : [];
      const blendSek = blendParts.length > 1
        ? Math.round(blendParts.reduce((a,b)=>a+b,0) / blendParts.length)
        : null;
      // Båda priserna bara vid stor skillnad (>=1,5x, Robin
      // 2026-12-20), annars bara snittetiketten.
      const bigGap = pcSek != null && cmSek > 0 && pcSek > 0 &&
        Math.max(cmSek, pcSek) / Math.min(cmSek, pcSek) >= 1.5;
      const blendLabel = blendSek != null
        ? (bigGap ? "⚠️ stor skillnad — " : "") +
          "snitt " + ["CM", ...(pcSek != null ? ["PC"] : []),
            ...(soldSek > 0 ? ["sålda"] : [])].join("+") +
          (bigGap
            ? ` · Cardmarket ${kr(cmSek)} · PriceCharting ${kr(pcSek)}` +
              (soldSek > 0
                ? ` · Sålda ${kr(soldSek)} (${soldSt.count} sålda)` : "")
            : soldSek > 0 ? ` · ${soldSt.count} sålda` : "")
        : null;
      let valueSek = blendSek ?? cmSek;
      let japaneseValue = false;
      if (parsed.japanese && !parsed.japanesePromo) {
        // Japansk sökning: värdet är japanska PriceCharting-
        // priset — engelska Cardmarket/PC/sålda visas aldrig.
        const e = cache.pc && cache.pc.japanesePrices
          ? cache.pc.japanesePrices[cand.key] : null;
        valueSek = e && e.p && e.p[0] != null && cache.pc.usdSek
          ? Math.round(e.p[0] * cache.pc.usdSek) : null;
        japaneseValue = true;
      }
      const cmCard = {title: `${cand.name} ${
          candClassic && parsed.num != null && parsed.denom != null
            ? `${parsed.num}/${parsed.denom} ${
                cand.setId === "cel25cc" ? "Celebrations" : "30th"}`
            : cand.label}` +
          (parsed.variantLabel ? ` ${parsed.variantLabel}` : ""),
        cardmarket: {name: cand.name, setName: cand.setName,
          setId: cand.setId, cardNumber: cand.label,
          confidence: "exact", candidates: 1,
          idProduct: parsed.japanese ? null : cand.idProduct,
          method: "manual",
          productMatch: "manual",
          ...(parsed.japanese ? {language: "ja"} : {})}};
      const pcUrl = window.priceChartingUrl ? window.priceChartingUrl(cmCard)
        : "https://www.pricecharting.com/search-products?q=" + q + "&type=prices";
      const cmUrl = window.cardmarketUrl ? window.cardmarketUrl(cmCard)
        : "https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=" + q + "&language=1";
      html += `<div class="poke-search-card">
        ${cardImgHtml(cand, [...tHits, ...vHits])}
        <div>
          <div class="poke-search-title">${esc(cand.name)} ${esc(cand.label)}
            <span class="poke-search-meta">${esc(cand.setName)}${
            parsed.variantLabel ? ` · ${esc(parsed.variantLabel)}` : ""}<span class="poke-search-type"></span></span></div>
          <div><a class="poke-search-source" href="${esc(cmUrl)}">Cardmarket${japaneseValue ? " japanskt" : ""} ↗</a>: ${japaneseValue
            ? valueSek != null
              ? `japanskt värde <strong>${kr(valueSek)}</strong> (PriceCharting japanskt)`
              : "inget hämtat japanskt pris ännu — engelska priset visas inte för japanskt kort"
            : basis.uncertain
            ? "⚠️ osäkert pris (trend/30d avviker >10×)"
            : valueSek != null
              ? `värde <strong>${kr(valueSek)}</strong>${blendLabel
                  ? ` (${blendLabel})`
                  : useHolo ? " (holo-pris)" : ""}`
              : "inget pris i prisguiden"}
            ${japaneseValue ? `<span class="poke-search-meta">japanska erbjudanden (language=7) via länken</span>`
              : `<span class="poke-search-meta">trend ${trendEur ?? "–"} € ·
            30d ${avg30Eur ?? "–"} € · 1 € = ${cache.eurSek} kr</span>`}</div>
          <div><a class="poke-search-source" href="${esc(pcUrl)}">PriceCharting ↗</a>: ${pcLine(cand, parsed)}</div>
        </div></div>`;
    } else if (parsed.japanesePromo) {
      // Japanskt promo-pris ur PriceChartings japanska konsol
      // (hämtat server-side); engelska priset visas aldrig.
      const code = parsed.japanesePromo.replace(/^0+(\d)/, "$1");
      const promoPrices = (cache.pc && cache.pc.japanesePromoPrices) || {};
      const nameKey = norm(parsed.name || "").replace(/[^a-z0-9]/g, "");
      let entry = nameKey ? promoPrices[code + "|" + nameKey] : null;
      if (!entry) {
        const hits = Object.keys(promoPrices)
          .filter(k => k.startsWith(code + "|"));
        if (hits.length === 1) entry = promoPrices[hits[0]];
      }
      const usd = n => n == null ? null
        : "$" + n.toLocaleString("en-US",
            {minimumFractionDigits: 2, maximumFractionDigits: 2});
      const sek = entry && entry.p && entry.p[0] != null &&
          cache.pc && cache.pc.usdSek
        ? Math.round(entry.p[0] * cache.pc.usdSek) : null;
      const pcPromoUrl = entry && entry.path
        ? "https://www.pricecharting.com" + entry.path
        : `https://www.pricecharting.com/search-products?q=${q}&type=prices`;
      html += `<p class="chat-note">🇯🇵 Japansk promo <strong>${esc(parsed.japanesePromo)}</strong>${parsed.name ? ` · ${esc(parsed.name)}` : ""} —` +
        (sek != null
          ? ` japanskt värde <strong>${kr(sek)}</strong> ` +
            `(PriceCharting japanskt ograderad ${usd(entry.p[0])}` +
            (entry.p[1] != null ? ` · Grade 9 ${usd(entry.p[1])}` : "") +
            (entry.p[2] != null ? ` · PSA 10 ${usd(entry.p[2])}` : "") +
            ` · hämtat ${esc(entry.d || "")}).`
          : ` inget hämtat japanskt pris ännu (hämtas vid nästa ` +
            `uppdatering); engelska priset visas inte, det vore fel kort.`) +
        ` Annonser med promo-koden nedan; ` +
        `<a href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}&language=7">Cardmarket japanskt ↗</a>` +
        ` eller <a href="${esc(pcPromoUrl)}">PriceCharting japanskt ↗</a>.</p>`;
    } else {
      html += `<p class="chat-note">Inget kort i Cardmarket-indexet matchade
        namn+nummer. Annonser nedan matchar rubriken; prova annars
        <a href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}&language=1">Cardmarket-sökning ↗</a>
        eller <a href="https://www.pricecharting.com/search-products?q=${q}&type=prices">PriceCharting-sökning ↗</a>.</p>`;
    }
    const section = (hits, near, source, emptyNote) =>
      hits.length ? `<ul class="poke-search-list">` +
          hits.map(c => listingRow(c, source)).join("") + `</ul>`
        : `<p class="chat-note">${emptyNote}</p>` +
          (near.length ? `<p class="chat-note">Närmaste annonser med
            samma namn:</p><ul class="poke-search-list">` +
            near.map(c => listingRow(c, source)).join("") + `</ul>` : "");
    if (cand)
      html += `<h3>🏁 Sålda med bud — slutpriser</h3><div id="pokeSoldTable">` +
        `<p class="chat-note">Laddar sålda-arkivet…</p></div>`;
    html += `<h3><a class="poke-search-source" href="https://www.tradera.com/search?q=${q}">Tradera ↗</a> — dagens avslut (${tHits.length})</h3>` +
      section(tHits, tNear, "tradera",
        `Inga exakta annonser bland dagens avslut (${todayCards.length}
         auktioner som slutar idag). Hela Tradera nås via länken ovan.`);
    html += `<h3><a class="poke-search-source" href="https://www.vinted.se/catalog?search_text=${q}">Vinted ↗</a> — katalogen (${vHits.length})</h3>` +
      section(vHits, vNear, "vinted",
        `Inga exakta annonser i katalogen (${vintedCards.length}
         annonser). Hela Vinted nås via länken ovan.`);
    resultsEl.innerHTML = html;
    resultsEl.hidden = false;
    resultsEl.style.removeProperty("--poke-type");
    form.style.removeProperty("--poke-type");
    delete resultsEl.dataset.type;
    applyTypeColor(cand, token);
    resultsEl.querySelector("#pokeSearchClose").addEventListener("click", () => {
      resultsEl.hidden = true;
    });
    const mainImg = resultsEl.querySelector(".poke-search-img");
    if (mainImg) mainImg.addEventListener("error", () => {
      let rest = [];
      try { rest = JSON.parse(mainImg.dataset.srcs || "[]"); } catch {}
      if (rest.length) {
        mainImg.dataset.srcs = JSON.stringify(rest.slice(1));
        mainImg.src = rest[0];
      } else {
        const ph = document.createElement("div");
        ph.className = "poke-search-noimg"; ph.textContent = "🃏";
        mainImg.replaceWith(ph);
      }
    });
    if (cand && window.SoldArchive) {
      const title = `${cand.name} ${cand.label} · ${cand.setName}`;
      window.SoldArchive.ensureNewest().then(async () => {
        // Äldre månad också, så tabellen har historik bakåt.
        if (window.SoldArchive.hasOlder())
          await window.SoldArchive.loadOlder().catch(()=>{});
        if (token !== renderToken) return;
        const el = resultsEl.querySelector("#pokeSoldTable");
        if (el) el.innerHTML = window.SoldArchive.tableHtml(
          window.SoldArchive.rowsFor(cand), title);
      }).catch(() => {});
    }
    resultsEl.querySelectorAll("[data-cand]").forEach(b =>
      b.addEventListener("click", () => {
        current.chosen = Number(b.dataset.cand);
        render();
      }));
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) return;
    resultsEl.hidden = false;
    resultsEl.innerHTML = `<p class="chat-note">Söker i Tradera, Vinted,
      Cardmarket och PriceCharting…</p>`;
    await loadData();
    const parsed = parseQuery(raw);
    current = {parsed, cands: candidates(cache.index, parsed), chosen: 0};
    render();
    resultsEl.scrollIntoView({behavior: "smooth", block: "start"});
  });
})();
