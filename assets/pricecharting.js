// Prislänkar bredvid annonsen: PriceCharting + Cardmarket.
// PriceCharting: sök på kortnamn + nummer, inte hela rubriken.
// "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices" ska söka
// "Beautifly 219/217". Finish: reverse holo/non-holo är egna
// produkter på PriceCharting ([Reverse Holo]/[Non-Holo]) och tas
// med; vanlig "holo" tas inte med (holo är standardprodukten och
// ordet drar in reverse-träffar). Shadowless/1st edition och
// graderingsbolag+betyg tas med. Speglar pricecharting_query i
// scripts/fetch.py; klienten räknar om så befintlig data rättas
// direkt utan att vänta på nästa datahämtning. Verifierade
// direktlänkar (/game/...) behålls som de är.
//
// Symboler i kortnamnet översätts till PriceChartings format och
// skickas aldrig råa (speglar pc_name i scripts/fetch.py): Robins
// "Mew Gold Star 101/101 Dragon Frontiers" sökte "Mew ☆ Δ 101/101"
// eftersom Cardmarket-namnet är "Mew ☆ Δ", men produkten heter
// "Mew [Gold Star] #101" — alltså ☆/★ -> "Gold Star". Delta
// (δ/Δ) utelämnas, PriceChartings namn har det inte ("Nidoran M
// #57"). Syskon: ◇/♢ -> "Prism Star", ♂/♀ -> M/F, α/β/γ/Ω skrivs
// ut, é -> e, ’ -> ', — -> mellanslag, []()/kolon bort (Unown [A]
// -> "Unown A", Type: Null -> "Type Null"); & ' . - ! ? # +
// behålls, övrig icke-ASCII tas bort.
function pcName(name) {
  let s = name || "";
  const gold = /\bgold\s*star\b/i.test(s) ? " " : " Gold Star ";
  const prism = /\bprism\s*star\b/i.test(s) ? " " : " Prism Star ";
  s = s.replace(/[☆★✦✧⭐]/g, gold)
    .replace(/[◇♢◆♦]/g, prism)
    .replace(/♂/g, " M ").replace(/♀/g, " F ")
    .replace(/[δΔ]/g, " ")
    .replace(/α/g, " Alpha ").replace(/β/g, " Beta ")
    .replace(/γ/g, " Gamma ").replace(/[Ωω]/g, " Omega ")
    .replace(/λ/g, " Lambda ")
    .replace(/’/g, "'").replace(/[—–]/g, " ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x00-\x7f]/g, " ")
    .replace(/[\[\](){}:;"“”]/g, " ")
    .replace(/\b(Gold Star|Prism Star)(?:\s+\1\b)+/gi, "$1");
  return s.replace(/\s+/g, " ").trim();
}
// Sökfiltret exclude-variants=true döljer ALLA variantprodukter
// ([1st Edition], [Reverse Holo], [Gold Star] m.fl.), så det
// sätts bara när varken rubriken eller sökfrågan (identifierat
// namn, t.ex. Gold Star ur ☆) påstår en variant. Robin vill
// slippa 1st edition/reverse-alternativen när rubriken inte
// säger det. Vanlig "holo" blockerar inte (basprodukt), inte
// heller "unlimited". Speglar pc_exclude_variants i fetch.py.
const PC_VARIANT_RE = /\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo|non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo|1st edition|first edition|1:a upplagan|första upplagan|shadowless|stamped|staff|prerelease|pre-release|gold\s*star|prism\s*star|poke\s*ball|pokeball|master\s*ball|masterball|cosmos|galaxy|cracked\s*ice|confetti|crosshatch|mirror\s*holo|winner|championship)\b|[☆★✦✧⭐◇♢◆♦]/i;
window.priceChartingUrl = function (c) {
  const stored = c && c.priceChartingUrl;
  const cm0 = c && c.cardmarket;
  // Manuellt matchat kort: länken följer den manuella matchningen
  // (namn + manuellt kortnummer), inte rubrikens nummer eller en
  // lagrad direktlänk till det felmatchade kortet.
  const manual = !!(cm0 && (cm0.method === "manual" ||
    cm0.productMatch === "manual"));
  if (!manual && stored && stored.includes("/game/")) return stored;
  // Vinted-rubriker bär ett katalogsuffix (", varumärke: Pokémon,
  // skick: ..., 28.31 kr") som Tradera-rubriker saknar. Klipp det
  // så samma logik gäller båda sidorna — annars läckte suffixet in
  // i sökningen för kort utan nummerfraktion/matchning (279 av 600
  // live-annonser) och variantord i suffixet kunde styra filtret.
  const title = ((c && c.title) || "")
    .split(/,\s*(?:varumärke|skick|storlek):/i)[0];
  const extra = [];
  if (/\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo)\b/i.test(title))
    extra.push("reverse holo");
  else if (/\b(non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo)\b/i.test(title))
    extra.push("non-holo");
  if (/\bshadowless\b/i.test(title)) extra.push("shadowless");
  if (/\b(1st edition|first edition)\b/i.test(title)) extra.push("1st edition");
  const g = title.match(/\b(PSA|CGC|BGS|SGC|TAG|ACE)\s*(10|9\.5|9|8\.5|8|7|6|5|4|3|2|1)\b/i);
  if (g) extra.push(g[1].toUpperCase() + " " + g[2]);
  const cm = c && c.cardmarket;
  const frac = title.match(/\b\d{1,3}\/\d{1,3}\b/);
  let base = null;
  if (manual && cm.name && cm.cardNumber)
    base = pcName(cm.name) + " " + cm.cardNumber;
  else if (cm && cm.name && (frac || cm.cardNumber))
    base = pcName(cm.name) + " " + (frac ? frac[0] : cm.cardNumber);
  else {
    const m = title.match(/(.+?)\s+\(?(\d{1,3}\/\d{1,3})\)?\b/);
    if (m) {
      const words = pcName(m[1].replace(/\b(pokemon|pokémon|card|kort|tcg)\b/gi, " "))
        .split(/\s+/).filter(Boolean).slice(-4);
      base = words.concat(m[2]).join(" ");
    }
  }
  if (!base) {
    // Ingen nummerfraktion/matchning: sök på den rensade rubriken
    // (speglar fetch.py) i stället för lagrad länk, som för Vinted
    // kan bära katalogsuffixet. Variantorden står kvar i rubriken.
    base = pcName(title
      .replace(/\b(pokemon|pokémon)\s+(prices|card|kort|tcg)\b/gi, " ")
      .replace(/\bholo(?:foil)?\b/gi, " ")).slice(0, 80).trim();
    if (!base) base = "Pokemon";
    const q0 = base;
    return "https://www.pricecharting.com/search-products?q=" +
      encodeURIComponent(q0).replace(/%20/g, "+") + "&type=prices" +
      (PC_VARIANT_RE.test(title + " " + q0) ? "" : "&exclude-variants=true");
  }
  // Säger rubriken Gold Star/Prism Star (ord eller ☆/◇) fast
  // namnet saknar det ska varianten med; ingen dubblett annars.
  if (!manual && /\bgold\s*star\b|[☆★✦✧⭐]/i.test(title) &&
      !/gold star/i.test(base)) extra.push("Gold Star");
  if (!manual && /\bprism\s*star\b|[◇♢◆♦]/i.test(title) &&
      !/prism star/i.test(base)) extra.push("Prism Star");
  const q = [base].concat(extra).join(" ");
  return "https://www.pricecharting.com/search-products?q=" +
    encodeURIComponent(q).replace(/%20/g, "+") + "&type=prices" +
    (PC_VARIANT_RE.test(title + " " + q) ? "" : "&exclude-variants=true");
};

// Cardmarket-länk bredvid PriceCharting: matchad produkt direkt
// (verifierad cardmarketUrl, annars idProduct-redirecten
// /en/Pokemon/Products?idProduct=N), annars sökning på namn+nummer
// (/en/Pokemon/Products/Search?searchString=...). Räknas i klienten
// så befintlig data får länken direkt; fetch.py sätter samma
// cardmarketUrl i ny data vid exakt produktmatchning.
window.cardmarketUrl = function (c) {
  const cm = c && c.cardmarket;
  if (cm && typeof cm.cardmarketUrl === "string" &&
      cm.cardmarketUrl.startsWith("https://www.cardmarket.com/"))
    return cm.cardmarketUrl;
  if (cm && Number.isInteger(cm.idProduct) && cm.idProduct > 0)
    return "https://www.cardmarket.com/en/Pokemon/Products?idProduct=" +
      cm.idProduct;
  const title = (c && c.title) || "";
  const frac = title.match(/\b\d{1,3}\/\d{1,3}\b/);
  let q = null;
  if (cm && cm.name) {
    const num = frac ? frac[0] : cm.cardNumber;
    q = cm.name + (num ? " " + num : cm.setName ? " " + cm.setName : "");
  } else {
    const m = title.match(/(.+?)\s+(\d{1,3}\/\d{1,3})\b/);
    if (m) {
      const words = m[1].replace(/\b(pokemon|pokémon|card|kort|tcg)\b/gi, " ")
        .replace(/[^\w\s.'-]/g, " ").split(/\s+/).filter(Boolean).slice(-4);
      q = words.concat(m[2]).join(" ");
    } else {
      q = title.replace(/\b(pokemon|pokémon)\s+(prices|card|kort|tcg)\b/gi, " ")
        .replace(/\s+/g, " ").trim().slice(0, 80);
    }
  }
  return "https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=" +
    encodeURIComponent(q || "Pokemon");
};
