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
window.priceChartingUrl = function (c) {
  const stored = c && c.priceChartingUrl;
  if (stored && stored.includes("/game/")) return stored;
  const title = (c && c.title) || "";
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
  if (cm && cm.name && (frac || cm.cardNumber))
    base = cm.name + " " + (frac ? frac[0] : cm.cardNumber);
  else {
    const m = title.match(/(.+?)\s+(\d{1,3}\/\d{1,3})\b/);
    if (m) {
      const words = m[1].replace(/\b(pokemon|pokémon|card|kort|tcg)\b/gi, " ")
        .replace(/[^\w\s.'-]/g, " ").split(/\s+/).filter(Boolean).slice(-4);
      base = words.concat(m[2]).join(" ");
    }
  }
  if (!base) return stored || "#";
  const q = [base].concat(extra).join(" ");
  return "https://www.pricecharting.com/search-products?q=" +
    encodeURIComponent(q).replace(/%20/g, "+") + "&type=prices";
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
