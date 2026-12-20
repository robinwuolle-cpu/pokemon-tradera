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
  // Classic-nytryck bor under huvudsetets konsol, numrerade med
  // originalets tryckta nummer (Lugia #149 Pokemon 30th
  // Celebration) — verifierat mot konsolsidorna 2026-12-18.
  "30th-c": "30th-celebration", "cel25cc": "celebrations",
};
// Set där direktlänk inte gissas: promos (SVP 085 heter
// pikachu-with-grey-felt-hat-85, SWSH-promot bor ibland under
// Celebrations), McDonald's, trainer kits, jumbo/sample/energi
// m.m. -> sökning. Classic Collection direktlänkas via
// PC_CLASSIC nedan (tryckt nummer = originalets).
const PC_NO_DIRECT = new Set(["basep", "bwp", "dpp", "hgssp", "mep",
  "np", "smp", "svp", "swshp", "xyp", "wp", "bog", "rc", "jumbo",
  "sp", "fut2020", "ru1", "xya", "mfb",
  "ex5.5", "exu", "mee", "sve", "2011bw", "2012bw", "2014xy",
  "2015xy", "2016xy", "2017sm", "2018sm", "2019sm", "2021swsh",
  "2022swsh", "2023sv", "2024sv"]);

// Classic-nytryck (30th-c/cel25cc): PriceCharting numrerar
// produkten med originalets tryckta nummer under huvudsetets
// konsol, inte indexlabeln (Lugia 029/30 = Lugia #149 Pokemon
// 30th Celebration). "setId|lid" -> [tryckt nummer,
// PriceCharting-namn?], verifierad mot konsolsidorna
// pokemon-30th-celebration/pokemon-celebrations 2026-12-18
// (alla 30 + 25 kort; Claydol är [Holo]-produkten
// claydol-holo-15). Speglar PC_CLASSIC i scripts/fetch.py.
const PC_CLASSIC = {
  "30th-c|1": [4], "30th-c|2": [5], "30th-c|3": [11],
  "30th-c|4": [11], "30th-c|5": [18], "30th-c|6": [19],
  "30th-c|7": [25], "30th-c|8": [33], "30th-c|9": [41],
  "30th-c|10": [43], "30th-c|11": [47], "30th-c|12": [50],
  "30th-c|13": [57], "30th-c|14": [58], "30th-c|15": [69],
  "30th-c|16": [85], "30th-c|17": [89], "30th-c|18": [94],
  "30th-c|19": [99], "30th-c|20": [100], "30th-c|21": [101],
  "30th-c|22": [106, "Palkia LV.X"], "30th-c|23": [106],
  "30th-c|24": [106], "30th-c|25": [108], "30th-c|26": [114],
  "30th-c|27": [123], "30th-c|28": [138], "30th-c|29": [149],
  "30th-c|30": [203],
  "cel25cc|cc1": [2], "cel25cc|cc2": [4], "cel25cc|cc3": [15],
  "cel25cc|cc4": [73], "cel25cc|cc5": [8],
  "cel25cc|cc6": [15, "Here Comes Team Rocket"],
  "cel25cc|cc7": [15], "cel25cc|cc8": [24, "Pikachu Birthday"],
  "cel25cc|cc9": [20], "cel25cc|cc10": [66],
  "cel25cc|cc11": [9], "cel25cc|cc12": [86],
  "cel25cc|cc13": [88], "cel25cc|cc14": [93],
  "cel25cc|cc15": [17, "Umbreon"],
  "cel25cc|cc16": [15, "Claydol Holo"],
  "cel25cc|cc17": [109], "cel25cc|cc18": [145],
  "cel25cc|cc19": [107], "cel25cc|cc20": [113],
  "cel25cc|cc21": [114], "cel25cc|cc22": [54],
  "cel25cc|cc23": [97], "cel25cc|cc24": [76],
  "cel25cc|cc25": [60],
};
function pcClassic(cm) {
  if (!cm || !cm.setId || !cm.cardNumber) return null;
  const tok = String(cm.cardNumber).split("/")[0].trim().toLowerCase()
    .replace(/^([a-z]*)0+(\d+)$/, "$1$2");
  return PC_CLASSIC[cm.setId + "|" + tok] || null;
}
// Tryckt originalnummer för ett classic-nytryck, delad med
// manuell matchning (app.js/vinted.js) och kortsöken så att det
// räcker att skriva "203/193 30th" efter kortnumret (Robin
// 2026-12-18, Magikarp): nytrycket är 030/30 i indexet men bär
// 203/193 tryckt på kortet.
window.classicPrintedNum = (setId, lid) => {
  const tok = String(lid || "").trim().toLowerCase()
    .replace(/^([a-z]*)0+(\d+)$/, "$1$2");
  const hit = PC_CLASSIC[setId + "|" + tok];
  return hit ? hit[0] : null;
};
const PC_FOREIGN_RE = /\b(japanese|japansk\w*|chinese|kinesisk\w*|korean|koreansk\w*|german|tysk\w*|deutsch|french|fransk\w*|fran[cç]ais|spanish|spansk\w*|italian|italiensk\w*|portuguese|portugisisk\w*|dutch|nederl[äa]ndsk\w*)\b|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+(?:JP|KR|KO|CN)\b|[぀-ヿ㐀-鿿가-힯]/i;
// Japanska tryck (Robin 2026-12-20): egna priser från
// PriceChartings japanska konsoler (japanesePrices/
// japanesePromoPrices i manual_index, hämtade server-side) och
// Cardmarkets japanska produkter (language=7). Engelska priset
// används aldrig för japanskt kort.
const PC_JAPANESE_RE = /\b(japanese|japansk\w*|japan)\b|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+JP\b|[぀-ヿ]/i;
const PC_OTHER_FOREIGN_RE = /\b(chinese|kinesisk\w*|korean|koreansk\w*|german|tysk\w*|deutsch|french|fransk\w*|fran[cç]ais|spanish|spansk\w*|italian|italiensk\w*|portuguese|portugisisk\w*|dutch|nederl[äa]ndsk\w*)\b|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+(?:KR|KO|CN)\b|[가-힯]/i;
const PC_JP_PROMO_RE = /\b0*(\d{1,3})\s*\/\s*(XY-P|SM-P|BW-P|S-P|SV-P|M-P|DP-P|HGSS-P|L-P)\b|\b(XY-P|SM-P|BW-P|S-P|SV-P|M-P|DP-P|HGSS-P)\s*-?\s*0*(\d{1,3})\b/i;
function pcJapanesePromoCode(title) {
  const m = PC_JP_PROMO_RE.exec(title || "");
  if (!m) return null;
  return parseInt(m[1] || m[4], 10) + "/" +
    (m[2] || m[3]).toUpperCase();
}
function pcIsJapanese(c) {
  const cm = c && c.cardmarket;
  if (cm && cm.language === "ja") return true;
  const title = (c && c.title) || "";
  return (PC_JAPANESE_RE.test(title) ||
    !!pcJapanesePromoCode(title)) &&
    !PC_OTHER_FOREIGN_RE.test(title);
}
window.pcIsJapanese = pcIsJapanese;
function pcCompact(s) {
  return pcName(s).toLowerCase().replace(/[^a-z0-9]/g, "");
}
// Japanskt PriceCharting-entry för annonsen, eller null.
// Promo: kod + namn (123/XY-P Rayquaza EX), entydig kod, eller
// namn+nummer ur rubriken när koden saknas (Robins "Rayquaza EX
// 123, 2015, japanskt"). Set: setId|nummer med namndubbelkoll.
function pcJapaneseEntry(c) {
  if (!pcSection || !pcIsJapanese(c)) return null;
  const cm = c.cardmarket || {};
  const title = c.title || "";
  const variant = pcVariantLabel(c);
  const slug = variant && PC_VARIANT_SLUGS[variant];
  const code = pcJapanesePromoCode(title) ||
    (cm.setId === "jp-promo" ? cm.cardNumber : null);
  const promo = pcSection.japanesePromoPrices || {};
  if (code) {
    const name = pcCompact(cm.name || "");
    let entry = name ? promo[code + "|" + name] : null;
    if (!entry) {
      const hits = Object.keys(promo)
        .filter(k => k.startsWith(code + "|"));
      if (hits.length === 1) entry = promo[hits[0]];
      else if (name) {
        const named = hits.filter(k =>
          k.split("|")[1] === name ||
          name.startsWith(k.split("|")[1]));
        if (named.length === 1) entry = promo[named[0]];
      }
    }
    return entry ? {entry, promo: true, code} : null;
  }
  if (cm.setId && cm.cardNumber && cm.setId !== "jp-promo") {
    const key = pcCardKey(c);
    let entry = null;
    if (variant && slug && pcSection.japaneseVariantPrices)
      entry = pcSection.japaneseVariantPrices[key + "|" + slug];
    if (!entry && !variant && pcSection.japanesePrices)
      entry = pcSection.japanesePrices[key];
    if (entry && cm.name && entry.name &&
        pcCompact(entry.name) !== pcCompact(cm.name))
      return null; // namnet stämmer inte — fel kort, inget pris
    if (entry) return {entry, promo: false, code: null};
  }
  // Rubrik utan kod/set: namn + nummer mot promo-indexet,
  // bara när träffen är entydig.
  const nm = /\b0*(\d{1,3})\b/.exec(
    title.replace(/\b(19|20)\d{2}\b/g, " "));
  if (nm) {
    const tcompact = pcCompact(title);
    const hits = Object.entries(promo).filter(([k, v]) => {
      const num = parseInt(k.split("/")[0], 10);
      const base = pcCompact(String(v.name || "")
        .replace(/\s*\[[^\]]+\]\s*$/, ""));
      return num === parseInt(nm[1], 10) && base &&
        tcompact.includes(base);
    });
    if (hits.length === 1)
      return {entry: hits[0][1], promo: true,
              code: hits[0][0].split("|")[0]};
  }
  return null;
}
window.pcJapaneseEntry = pcJapaneseEntry;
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
  const classic = pcClassic(cm);
  // Nytrycksord som pekar på annat set än det matchade.
  if (/\b(classic collection|celebrations|30th)\b/i.test(title) &&
      !["cel25", "30th", "30th-c", "cel25cc"].includes(setId))
    return null;
  if (setId === "30th-c" && /\bcelebrations\b/i.test(title))
    return null;
  if (setId === "cel25cc" && /\b30th\b/i.test(title)) return null;
  // PriceCharting-namnet ur kartan vinner (Palkia LV.X,
  // Pikachu Birthday, Umbreon utan Gold Star m.fl.).
  const namePc = pcName(classic && classic[1] ? classic[1] : cm.name);
  if (!namePc || /[!?#+]/.test(namePc)) return null;
  // Delta Species utan Gold/Prism Star är egen produkt hos
  // PriceCharting ([Delta Species]) — slugformen overifierad.
  if (/[δΔ]/.test(cm.name) && !/(gold|prism) star/i.test(namePc))
    return null;
  // Rubriken påstår Gold/Prism Star men matchade namnet saknar det:
  // identiteten stämmer inte säkert.
  if (!(classic && classic[1])) {
    if (/\bgold\s*star\b|[☆★✦✧⭐]/i.test(title) &&
        !/gold star/i.test(namePc)) return null;
    if (/\bprism\s*star\b|[◇♢◆♦]/i.test(title) &&
        !/prism star/i.test(namePc)) return null;
  }
  const numTok = String(cm.cardNumber).split("/")[0].trim();
  const nm = numTok.match(/^([A-Za-z]{1,3})?(\d{1,3})([a-z])?$/);
  if (!nm) return null;
  // Kodade nummer behåller nollor (TG01, SV49), rena nummer inte
  // (018 -> 18, 053 -> 53).
  const labelNum = String(parseInt(nm[2], 10));
  const num = classic ? String(classic[0])
    : nm[1] ? (nm[1] + nm[2]).toLowerCase()
    : labelNum + (nm[3] || "");
  if (!manual) {
    // Rubrikens fraktion ska vara samma kort: tryckta numret
    // eller indexlabeln för classic-nytryck.
    const frac = title.match(/\b(\d{1,3})\/\d{1,3}\b/);
    if (frac && ![num, labelNum].includes(
        String(parseInt(frac[1], 10)))) return null;
  }
  const variants = [];
  if (classic && /\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo|non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo|shadowless|1st edition|first edition|1:a upplagan|första upplagan)\b/i.test(title))
    return null; // classic-nytryck är holo; variant = originalet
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
    "/" + pcSlug(namePc) +
    (variants.length ? "-" + variants[0] : "") + "-" + num;
}
window.priceChartingUrl = function (c) {
  const cm0 = c && c.cardmarket;
  if (pcIsJapanese(c)) {
    const hit = pcJapaneseEntry(c);
    if (hit && hit.entry.path)
      return "https://www.pricecharting.com" + hit.entry.path;
    const code = pcJapanesePromoCode((c && c.title) || "") ||
      (cm0 && cm0.setId === "jp-promo" ? cm0.cardNumber : null);
    const name = pcName((cm0 && cm0.name) || "");
    const q = [name, code || (cm0 && cm0.cardNumber) || "",
      "Japanese"].filter(Boolean).join(" ") || "Japanese Pokemon";
    return "https://www.pricecharting.com/search-products?q=" +
      encodeURIComponent(q).replace(/%20/g, "+") + "&type=prices";
  }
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
  const classic = pcClassic(cm);
  if (classic && cm.name)
    // Tryckta numret + jubileumsordet (extra ovan), aldrig
    // indexlabeln 029/30 som PriceCharting inte känner.
    base = pcName(classic[1] || cm.name) + " " + classic[0];
  else if (manual && cm.name && cm.cardNumber)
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
function cmJapanese(url) {
  if (!url) return url;
  if (/language=\d+/.test(url))
    return url.replace(/language=\d+/, "language=7");
  return url + (url.includes("?") ? "&" : "?") + "language=7";
}
window.cardmarketJapaneseUrl = cmJapanese;
window.cardmarketUrl = function (c) {
  const cm = c && c.cardmarket;
  if (pcIsJapanese(c)) {
    // Japanskt kort: japansk produkt med language=7 när den är
    // verifierad, annars sökning på namn+kod/nummer med
    // language=7 — aldrig engelska produkten/erbjudandena.
    if (cm && cm.language === "ja" &&
        Number.isInteger(cm.idProduct) && cm.idProduct > 0)
      return cmJapanese(
        "https://www.cardmarket.com/en/Pokemon/Products?idProduct=" +
        cm.idProduct);
    const code = pcJapanesePromoCode((c && c.title) || "") ||
      (cm && cm.cardNumber) || "";
    const q = [cm && cm.name, code].filter(Boolean).join(" ") ||
      ((c && c.title) || "Pokemon").slice(0, 80);
    return cmJapanese(
      "https://www.cardmarket.com/en/Pokemon/Products/Search" +
      "?searchString=" + encodeURIComponent(q));
  }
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

// PriceCharting-pris utskrivet på annonskortet, likt sökfunktionen
// (Robin 2026-12-19): ograderad $ (≈kr) · Grade 9 · PSA 10 ·
// hämtat datum. Priserna bor i manual_index pricecharting-sektion
// (hämtade server-side i rotation, bara en del av seten ännu), så
// raden visas bara när pris faktiskt finns för det exakt matchade
// kortet — annars ingen rad alls i stället för brus på varje kort.
// Sektionen laddas asynkront en gång per session (sessionStorage
// mellan sidorna) och fyller platshållarna i DOM:en, så listan
// aldrig ritas om eller hoppar i scroll när priserna landar.
let pcSection = null, pcLoading = null;
function pcEsc(s) {
  return String(s ?? "").replace(/[&<>"]/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
}
function pcLidKey(lid) {
  const l = String(lid || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const m = /^([a-z]*)0*(\d+)$/.exec(l);
  return m ? m[1] + m[2] : l;
}
function pcCardKey(c) {
  const cm = c && c.cardmarket;
  if (!cm || !cm.setId || !cm.cardNumber) return null;
  const lid = String(cm.cardNumber).split("/")[0];
  return lid ? cm.setId + "|" + pcLidKey(lid) : null;
}
function pcVariantLabel(c) {
  const t = (c && c.title) || "";
  if (/reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo/i.test(t))
    return "Reverse Holo";
  if (/non[\s-]*holo(?:foil)?|icke[\s-]*holo|utan[\s-]*holo/i.test(t))
    return "Non-Holo";
  if (/1st edition|first edition|1:a upplagan|första upplagan/i.test(t))
    return "1st Edition";
  if (/shadowless/i.test(t)) return "Shadowless";
  if (/stamped/i.test(t)) return "Stamped";
  return null;
}
const PC_VARIANT_SLUGS = {"Reverse Holo": "reverse-holo",
  "Non-Holo": "non-holo", "1st Edition": "1st-edition",
  "Shadowless": "shadowless", "Stamped": "stamped"};
function pcVariantPrice(key, variant) {
  const slug = variant && PC_VARIANT_SLUGS[variant];
  const vp = pcSection && pcSection.variantPrices;
  const p = slug && vp ? vp[key + "|" + slug] : null;
  return p && p[0] != null ? p : null;
}
function pcLineHtml(key, url, variant) {
  const pc = pcSection;
  const base = pc && pc.prices ? pc.prices[key] : null;
  // Variantpriser hämtas separat (variantPrices, Robin
  // 2026-12-20): reverse holo i rubriken/sökningen ska visa
  // reverse-priset, aldrig baspriset som om det vore variantens.
  const vp = pcVariantPrice(key, variant);
  const p = vp || base;
  if (!p || p[0] == null) return "";
  const usd = n => n == null ? null
    : "$" + n.toLocaleString("en-US",
        {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const link = `<a href="${pcEsc(url)}" target="_blank" ` +
    `rel="noopener">PriceCharting ↗</a>: `;
  if (variant && !vp) {
    if (!base || base[0] == null) return "";
    return link + `inget hämtat ${pcEsc(variant)}-pris ännu ` +
      `(basprodukt ograderad ${usd(base[0])})`;
  }
  const sek = pc.usdSek
    ? ` (≈${Math.round(p[0] * pc.usdSek).toLocaleString("sv-SE")} kr)`
    : "";
  const grades = [p[1] != null ? `Grade 9 ${usd(p[1])}` : null,
    p[2] != null ? `PSA 10 ${usd(p[2])}` : null]
    .filter(Boolean).join(" · ");
  return link + (variant ? `${pcEsc(variant)} ` : "") +
    `ograderad <strong>${usd(p[0])}</strong>${sek}` +
    (grades ? ` · ${grades}` : "") +
    ` · hämtat ${pcEsc(p[3] || "")}` +
    (pc.usdSek ? ` · 1 $ = ${pc.usdSek} kr` : "");
}
function pcJapaneseLineHtml(c) {
  const hit = pcJapaneseEntry(c);
  if (!hit || !hit.entry.p || hit.entry.p[0] == null) return "";
  const e = hit.entry;
  const usd = n => n == null ? null
    : "$" + n.toLocaleString("en-US",
        {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const url = e.path ? "https://www.pricecharting.com" + e.path
    : window.priceChartingUrl(c);
  const sek = pcSection.usdSek
    ? ` (≈${Math.round(e.p[0] * pcSection.usdSek)
        .toLocaleString("sv-SE")} kr)` : "";
  const grades = [e.g && e.g["8"] != null
      ? `Grade 8 ${usd(e.g["8"])}` : null,
    e.p[1] != null ? `Grade 9 ${usd(e.p[1])}` : null,
    e.p[2] != null ? `PSA 10 ${usd(e.p[2])}` : null]
    .filter(Boolean).join(" · ");
  return `<a href="${pcEsc(url)}" target="_blank" ` +
    `rel="noopener">PriceCharting japanskt ↗</a>: ` +
    `ograderad <strong>${usd(e.p[0])}</strong>${sek}` +
    (grades ? ` · ${grades}` : "") +
    ` · hämtat ${pcEsc(e.d || "")}` +
    (pcSection.usdSek ? ` · 1 $ = ${pcSection.usdSek} kr` : "");
}
function pcFillPlaceholders() {
  document.querySelectorAll("[data-pc-key]").forEach(el => {
    const html = pcLineHtml(el.dataset.pcKey, el.dataset.pcUrl || "",
      el.dataset.pcVariant || null);
    if (html) el.innerHTML = html; else el.remove();
  });
  document.querySelectorAll("[data-pc-ja]").forEach(el => {
    let html = "";
    try {
      html = pcJapaneseLineHtml(
        JSON.parse(decodeURIComponent(el.dataset.pcJa)));
    } catch {}
    if (html) el.innerHTML = html; else el.remove();
  });
}
function pcLoadSection() {
  if (pcSection || pcLoading) return;
  try {
    const cached = sessionStorage.getItem("poketradera-pc-section-v3");
    if (cached) { pcSection = JSON.parse(cached); pcFillPlaceholders(); return; }
  } catch {}
  pcLoading = fetch("data/manual_index.json", {cache: "no-store"})
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(idx => {
      pcSection = (idx && idx.pricecharting) || {prices: {}};
      try {
        sessionStorage.setItem("poketradera-pc-section-v3",
          JSON.stringify(pcSection));
      } catch {}
      pcFillPlaceholders();
    })
    .catch(() => { pcSection = {prices: {}}; pcFillPlaceholders(); });
}
// Snittvärde Cardmarket+PriceCharting (Robin 2026-12-19, valde
// snitt i stället för varning): när båda priserna finns för ett
// exakt matchat ograderat kort räknas värde/maxbud på snittet av
// Cardmarket-priset och PriceChartings ograderade pris i SEK.
// Reverse holo snittas bara mot det hämtade reverse-priset
// (variantPrices) och Cardmarkets holo-pris (normalPriceSek för
// reverse-annonser) — aldrig mot baspriset. Saknas PC-pris
// (setet inte roterat in) eller är det annan variant/graderat/
// osäkert används Cardmarket som förut — aldrig ett gissat snitt.
window.pcSetSection = function (sec) {
  if (!sec || !sec.prices) return;
  pcSection = sec;
  try {
    sessionStorage.setItem("poketradera-pc-section-v3", JSON.stringify(sec));
  } catch {}
  pcFillPlaceholders();
};
window.pcBlendedSek = function (c) {
  const cm = c && c.cardmarket;
  if (pcIsJapanese(c)) {
    // Japanskt ograderat: japanskt PriceCharting-pris, snittat
    // med japanskt Cardmarket-pris när produkten är verifierad
    // (language=ja + normalPriceSek ur japanska produkten).
    // Engelska priset i äldre data ignoreras alltid.
    if (!pcSection || c.kind !== "ungraded" || c.suspect ||
        c.priceUncertain || (cm && cm.priceUncertain) ||
        !pcSection.usdSek) return null;
    const hit = pcJapaneseEntry(c);
    if (!hit || !hit.entry.p || hit.entry.p[0] == null) return null;
    const pcSek = Math.round(hit.entry.p[0] * pcSection.usdSek);
    if (!(pcSek > 0)) return null;
    const cmSek = cm && cm.language === "ja" &&
      Number.isFinite(c.normalPriceSek) && c.normalPriceSek > 0
      ? c.normalPriceSek : null;
    return {value: cmSek ? Math.round((cmSek + pcSek) / 2) : pcSek,
            cmSek, pcSek, japanese: true};
  }
  if (!pcSection || !cm || c.kind !== "ungraded" || c.suspect ||
      c.priceUncertain || cm.priceUncertain ||
      cm.confidence !== "exact" || !Number.isInteger(cm.idProduct) ||
      !(cm.candidates === 1 || cm.productMatch === "verified-id" ||
        cm.productMatch === "manual") ||
      !Number.isFinite(c.normalPriceSek) || c.normalPriceSek <= 0)
    return null;
  const variant = pcVariantLabel(c);
  if (variant && variant !== "Reverse Holo") return null;
  const key = pcCardKey(c);
  const price = variant ? pcVariantPrice(key, variant)
    : key && pcSection.prices ? pcSection.prices[key] : null;
  if (!price || price[0] == null || !pcSection.usdSek) return null;
  const pcSek = Math.round(price[0] * pcSection.usdSek);
  if (!(pcSek > 0)) return null;
  return {value: Math.round((c.normalPriceSek + pcSek) / 2),
          cmSek: c.normalPriceSek, pcSek};
};
// Graderat värde (Robin 2026-12-20: "Graderat värde saknas
// också"): exakt matchat graderat kort får värde från
// PriceChartings hämtade pris för betyget — 10 -> PSA 10-priset,
// 9 -> Grade 9-priset. Andra betyg (9.5, 8, okänt) gissas aldrig
// fram ur de två priserna; då returneras null och kortet säger
// ärligt att hämtat pris för betyget saknas. Variant i rubriken
// kräver variantens egna priser (variantPrices), basproduktens
// graderade pris visas aldrig som variantens.
window.pcGradedSek = function (c) {
  const cm = c && c.cardmarket;
  if (pcIsJapanese(c)) {
    // Graderat japanskt: betygstabellen från japanska produkten
    // (Grade 7/8/9/9.5/PSA 10) — Robins CGC 8 Rayquaza EX
    // 123/XY-P får Grade 8-priset, aldrig gissat ur Grade 9.
    if (!pcSection || c.kind !== "graded" || c.suspect ||
        !pcSection.usdSek) return null;
    const gradeText = String(c.grade || "") + " " + (c.title || "");
    const gm = /\b(PSA|CGC|BGS|BECKETT|SGC|TAG|ACE|ARS|PCA|MNT|GMA|RAUK)\s*(?:gem\s*mint\s*)?(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)\b/i
      .exec(gradeText) ||
      /\bgrade\s*(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)\b/i
        .exec(gradeText);
    if (!gm) return null;
    const company = gm.length > 2 ? gm[1].toUpperCase() : null;
    const grade = gm.length > 2 ? gm[2] : gm[1];
    const hit = pcJapaneseEntry(c);
    if (!hit) return null;
    const e = hit.entry;
    const usd = grade === "10" ? (e.p && e.p[2])
      : grade === "9" ? (e.p && e.p[1])
      : e.g ? e.g[grade] : null;
    if (usd == null) return null;
    const value = Math.round(usd * pcSection.usdSek);
    if (!(value > 0)) return null;
    const pcLabel = grade === "10" ? "PSA 10" : "Grade " + grade;
    return {value, usd, date: e.d || "",
      gradeLabel: company ? `${company} ${grade}` : `Grade ${grade}`,
      pcLabel, japanese: true,
      detail: `PriceCharting japanskt ${pcLabel} $${usd.toLocaleString(
        "en-US", {minimumFractionDigits: 2,
                  maximumFractionDigits: 2})}`};
  }
  if (!pcSection || !cm || c.kind !== "graded" || c.suspect ||
      cm.confidence !== "exact" || !Number.isInteger(cm.idProduct) ||
      !(cm.candidates === 1 || cm.productMatch === "verified-id" ||
        cm.productMatch === "manual") || !pcSection.usdSek)
    return null;
  const gradeText = String(c.grade || "") + " " + (c.title || "");
  const gm = /\b(PSA|CGC|BGS|BECKETT|SGC|TAG|ACE|ARS|PCA|MNT|GMA|RAUK)\s*(?:gem\s*mint\s*)?(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)\b/i
    .exec(gradeText) ||
    /\bgrade\s*(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)\b/i.exec(gradeText);
  if (!gm) return null;
  const company = gm.length > 2 ? gm[1].toUpperCase() : null;
  const grade = gm.length > 2 ? gm[2] : gm[1];
  const idx = grade === "10" ? 2 : grade === "9" ? 1 : null;
  if (idx == null) return null;
  const variant = pcVariantLabel(c);
  const key = pcCardKey(c);
  const slug = variant && PC_VARIANT_SLUGS[variant];
  const price = variant
    ? (slug && pcSection.variantPrices
        ? pcSection.variantPrices[key + "|" + slug] : null)
    : key && pcSection.prices ? pcSection.prices[key] : null;
  if (!price || price[idx] == null) return null;
  const value = Math.round(price[idx] * pcSection.usdSek);
  if (!(value > 0)) return null;
  const pcLabel = idx === 2 ? "PSA 10" : "Grade 9";
  return {value, usd: price[idx], date: price[3] || "",
    gradeLabel: company ? `${company} ${grade}` : `Grade ${grade}`,
    pcLabel,
    detail: `PriceCharting ${pcLabel} $${price[idx].toLocaleString(
      "en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}` +
      (variant ? ` (${variant})` : "")};
};
// show = exakt matchning (verifierad jämförelse eller graderat
// exakt); osäker/felaktig matchning får aldrig ett pris som ser
// exakt ut. Returnerar färdig rad, platshållare medan priserna
// laddas, eller "" när inget hämtat pris finns.
window.pcPriceLine = function (c, show) {
  if (!show) return "";
  if (pcIsJapanese(c)) {
    if (pcSection) {
      const html = pcJapaneseLineHtml(c);
      return html ? `<div class="small">${html}</div>` : "";
    }
    pcLoadSection();
    const slim = {title: c.title, kind: c.kind, grade: c.grade,
      cardmarket: c.cardmarket};
    return `<div class="small" data-pc-ja="${pcEsc(
      encodeURIComponent(JSON.stringify(slim)))}"></div>`;
  }
  const key = pcCardKey(c);
  if (!key) return "";
  const url = window.priceChartingUrl ? window.priceChartingUrl(c) : "";
  const variant = pcVariantLabel(c);
  if (pcSection) {
    const html = pcLineHtml(key, url, variant);
    return html ? `<div class="small">${html}</div>` : "";
  }
  pcLoadSection();
  return `<div class="small" data-pc-key="${pcEsc(key)}" ` +
    `data-pc-url="${pcEsc(url)}"` +
    (variant ? ` data-pc-variant="${pcEsc(variant)}"` : "") + `></div>`;
};
