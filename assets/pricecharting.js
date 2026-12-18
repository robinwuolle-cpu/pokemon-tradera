// Prislänkar bredvid annonsen: PriceCharting + Cardmarket.
// PriceCharting: direktlänk till produkten när kortet är säkert
// identifierat och setet känt (Robins Gengar 11/110 Legendary
// Collection ska gå direkt till produkten, inte till en sökning
// med 3 träffar), annars sökning på kortnamn + nummer.
// "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices" ska söka
// "Beautifly 219/217". Finish: reverse holo/non-holo är egna
// produkter på PriceCharting ([Reverse Holo]/[Non-Holo]) och tas
// med; vanlig "holo" tas inte med (holo är standardprodukten och
// ordet drar in reverse-träffar). Shadowless/1st edition och
// graderingsbolag+betyg tas med. Speglar pricecharting_query i
// scripts/fetch.py; klienten räknar om så befintlig data rättas
// direkt utan att vänta på nästa datahämtning. Verifierade
// direktlänkar (/game/...) räknas om här, lagrad länk ignoreras.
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
const PC_VARIANT_RE = /\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo|non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo|1st edition|first edition|1:a upplagan|första upplagan|shadowless|stamped|staff|prerelease|pre-release|gold\s*star|prism\s*star|poke\s*ball|pokeball|master\s*ball|masterball|cosmos|galaxy|cracked\s*ice|confetti|crosshatch|mirror\s*holo|winner|championship|classic\s*collection|30th)\b|[☆★✦✧⭐◇♢◆♦]/i;
// Direktlänk: /game/pokemon-<set>/<namn>[-variant]-<nummer>, t.ex.
// pokemon-legendary-collection/gengar-11, gengar-reverse-holo-11,
// pokemon-base-set/charizard-1st-edition-4, blaine's-charizard-2,
// reshiram-&-charizard-gx-20, mew-gold-star-101. PriceCharting
// redirectar slug-varianter (& bort/utskrivet, versaler), så
// generisk slug ur setnamnet räcker med undantagen nedan.
// Speglar pc_direct_url i scripts/fetch.py.
const PC_SET_SLUG = {
  "sv03.5": "scarlet-&-violet-151", // setdb heter bara "151"
  "ecard1": "expedition", // inte expedition-base-set
  "ex6": "fire-red-&-leaf-green", // setdb: FireRed & LeafGreen
  "hgss1": "heartgold-soulsilver", // setdb saknar &
  // Delset bor under huvudsetets konsol (TG01/GG/SV-nummer):
  "sma": "hidden-fates", "swsh4.5sv": "shining-fates",
  "swsh12.5gg": "crown-zenith", "swsh9tg": "brilliant-stars",
  "swsh10tg": "astral-radiance", "swsh11tg": "lost-origin",
  "swsh12tg": "silver-tempest",
};
// Set där direktlänk inte gissas: promos (SVP 085 heter
// pikachu-with-grey-felt-hat-85, SWSH-promot bor ibland under
// Celebrations), Classic Collection (tryckt nummer = originalets),
// McDonald's, trainer kits, jumbo/sample/energi m.m. -> sökning.
const PC_NO_DIRECT = new Set(["basep", "bwp", "dpp", "hgssp", "mep",
  "np", "smp", "svp", "swshp", "xyp", "wp", "bog", "cel25cc",
  "30th-c", "rc", "jumbo", "sp", "fut2020", "ru1", "xya", "mfb",
  "ex5.5", "exu", "mee", "sve", "2011bw", "2012bw", "2014xy",
  "2015xy", "2016xy", "2017sm", "2018sm", "2019sm", "2021swsh",
  "2022swsh", "2023sv", "2024sv"]);
const PC_FOREIGN_RE = /\b(japanese|japansk\w*|chinese|kinesisk\w*|korean|koreansk\w*|german|tysk\w*|deutsch|french|fransk\w*|fran[cç]ais|spanish|spansk\w*|italian|italiensk\w*|portuguese|portugisisk\w*|dutch|nederl[äa]ndsk\w*)\b|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+(?:JP|KR|KO|CN)\b|[぀-ヿ㐀-鿿가-힯]/i;
// Variantord utan verifierad slugform -> sökning i stället.
const PC_UNMAPPED_VARIANT_RE = /\b(stamped|staff|prerelease|pre-release|poke\s*ball|pokeball|master\s*ball|masterball|cosmos|galaxy|cracked\s*ice|confetti|crosshatch|mirror\s*holo|winner|championship|prize\s*pack|jumbo)\b/i;
function pcSlug(s) {
  return pcName(s).toLowerCase().replace(/\./g, "")
    .replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}
function pcDirectUrl(c, title, manual) {
  const cm = c && c.cardmarket;
  if (!cm || !cm.name || !cm.setId || !cm.cardNumber) return null;
  // Identiteten ska vara säker: manuell matchning, eller matchad
  // Cardmarket-produkt (idProduct). Osäkerhet om pris/finish
  // (1st edition m.m.) hindrar inte — varianten sätts i sluggen —
  // men misstänkt felmatchning, förseglat och lot gör det.
  if (!manual && !(Number.isInteger(cm.idProduct) && cm.idProduct > 0))
    return null;
  if (c.suspect || c.kind === "sealed" || c.kind === "lot") return null;
  const setId = String(cm.setId);
  if (PC_NO_DIRECT.has(setId) || setId.startsWith("tk-")) return null;
  if (PC_FOREIGN_RE.test(title) ||
      PC_UNMAPPED_VARIANT_RE.test(title)) return null;
  // Nytrycksord som pekar på annat set än det matchade.
  if (/\b(classic collection|celebrations|30th)\b/i.test(title) &&
      setId !== "cel25" && setId !== "30th") return null;
  const namePc = pcName(cm.name);
  if (!namePc || /[!?#+]/.test(namePc)) return null;
  // Delta Species utan Gold/Prism Star är egen produkt hos
  // PriceCharting ([Delta Species]) — slugformen overifierad.
  if (/[δΔ]/.test(cm.name) && !/(gold|prism) star/i.test(namePc))
    return null;
  // Rubriken påstår Gold/Prism Star men matchade namnet saknar det:
  // identiteten stämmer inte säkert.
  if (/\bgold\s*star\b|[☆★✦✧⭐]/i.test(title) &&
      !/gold star/i.test(namePc)) return null;
  if (/\bprism\s*star\b|[◇♢◆♦]/i.test(title) &&
      !/prism star/i.test(namePc)) return null;
  const numTok = String(cm.cardNumber).split("/")[0].trim();
  const nm = numTok.match(/^([A-Za-z]{1,3})?(\d{1,3})([a-z])?$/);
  if (!nm) return null;
  // Kodade nummer behåller nollor (TG01, SV49), rena nummer inte
  // (018 -> 18, 053 -> 53).
  const num = nm[1] ? (nm[1] + nm[2]).toLowerCase()
    : String(parseInt(nm[2], 10)) + (nm[3] || "");
  if (!manual) {
    // Rubrikens nummerfraktion ska vara samma kort som matchningen.
    const frac = title.match(/\b(\d{1,3})\/\d{1,3}\b/);
    if (frac && String(parseInt(frac[1], 10)) !== num) return null;
  }
  const variants = [];
  if (/\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo)\b/i.test(title))
    variants.push("reverse-holo");
  if (/\b(non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo)\b/i.test(title)) {
    // [Non-Holo] som egen produkt finns i moderna set; vintage
    // non-holo rare ÄR basprodukten (Muk #28 Fossil) -> sökning.
    if (!/^(bw|xy|sm|swsh|sv|me)\d/.test(setId) &&
        !["det1", "cel25", "g1"].includes(setId)) return null;
    variants.push("non-holo");
  }
  if (/\bshadowless\b/i.test(title)) variants.push("shadowless");
  if (/\b(1st edition|first edition|1:a upplagan|första upplagan)\b/i.test(title))
    variants.push("1st-edition");
  if (variants.length > 1) return null;
  const setSlug = PC_SET_SLUG[setId] || pcSlug(cm.setName || "");
  if (!setSlug) return null;
  return "https://www.pricecharting.com/game/pokemon-" + setSlug +
    "/" + pcSlug(cm.name) +
    (variants.length ? "-" + variants[0] : "") + "-" + num;
}
window.priceChartingUrl = function (c) {
  const cm0 = c && c.cardmarket;
  // Manuellt matchat kort: länken följer den manuella matchningen
  // (namn + manuellt kortnummer), inte rubrikens nummer eller en
  // lagrad direktlänk till det felmatchade kortet. Lagrad länk
  // används inte alls — klienten räknar alltid om, så befintlig
  // data får direktlänk/fallback direkt vid omladdning.
  const manual = !!(cm0 && (cm0.method === "manual" ||
    cm0.productMatch === "manual"));
  // Vinted-rubriker bär ett katalogsuffix (", varumärke: Pokémon,
  // skick: ..., 28.31 kr") som Tradera-rubriker saknar. Klipp det
  // så samma logik gäller båda sidorna — annars läckte suffixet in
  // i sökningen för kort utan nummerfraktion/matchning (279 av 600
  // live-annonser) och variantord i suffixet kunde styra filtret.
  const title = ((c && c.title) || "")
    .split(/,\s*(?:varumärke|skick|storlek):/i)[0];
  const direct = pcDirectUrl(c, title, manual);
  if (direct) return direct;
  const extra = [];
  if (/\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo)\b/i.test(title))
    extra.push("reverse holo");
  else if (/\b(non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo)\b/i.test(title))
    extra.push("non-holo");
  if (/\bshadowless\b/i.test(title)) extra.push("shadowless");
  if (/\b(1st edition|first edition)\b/i.test(title)) extra.push("1st edition");
  // Classic-nytryck bär originalets nummer: utan jubileumsordet
  // hittar sökningen originalet (Lugia 149/147 = Aquapolis).
  if (cm0 && cm0.setId === "30th-c") extra.push("30th");
  else if (cm0 && cm0.setId === "cel25cc") extra.push("Celebrations");
  const g = title.match(/\b(PSA|CGC|BGS|SGC|TAG|ACE)\s*(10|9\.5|9|8\.5|8|7|6|5|4|3|2|1)\b/i);
  if (g) extra.push(g[1].toUpperCase() + " " + g[2]);
  const cm = c && c.cardmarket;
  const frac = title.match(/\b\d{1,3}\/\d{1,3}\b/);
  let base = null;
  if (manual && cm.name && cm.cardNumber)
    // Classic-nytryck: PriceCharting numrerar produkten med
    // originalets tryckta nummer (Lugia #149 Pokemon 30th
    // Celebration), inte indexlabeln 029/30 — rubrikens fraktion
    // vinner, som i fetch.py. Annars manuella namnet+numret.
    base = pcName(cm.name) + " " +
      ((cm.setId === "30th-c" || cm.setId === "cel25cc") && frac
        ? frac[0] : cm.cardNumber);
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
// language=1 = Cardmarkets språkfilter för engelska kort, så
// engelska erbjudanden prioriteras på produkt- och söksidan.
function cmEnglish(url) {
  if (!url || url.includes("language=")) return url;
  return url + (url.includes("?") ? "&" : "?") + "language=1";
}
window.cardmarketEnglishUrl = cmEnglish;
window.cardmarketUrl = function (c) {
  const cm = c && c.cardmarket;
  if (cm && typeof cm.cardmarketUrl === "string" &&
      cm.cardmarketUrl.startsWith("https://www.cardmarket.com/"))
    return cmEnglish(cm.cardmarketUrl);
  if (cm && Number.isInteger(cm.idProduct) && cm.idProduct > 0)
    return cmEnglish(
      "https://www.cardmarket.com/en/Pokemon/Products?idProduct=" +
      cm.idProduct);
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
  return cmEnglish(
    "https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=" +
    encodeURIComponent(q || "Pokemon"));
};
