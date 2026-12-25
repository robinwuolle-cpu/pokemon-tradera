// Kategorier för icke-singel-annonser (Robin 2026-12-19): bulk,
// boxar, booster/paket och tillbehör är inte singelkort och får
// inget uppskattat värde/maxbud. Servern (scripts/fetch.py) sätter
// category på nya annonser; den här klientkopian kategoriserar
// även äldre data direkt, så befintliga annonser får rätt badge
// och filter utan att vänta på nästa hämtning. Håll regexarna i
// synk med classify_category() i scripts/fetch.py.
(() => {
  "use strict";
  const LABEL = {
    bulk: "📦 Bulk/samling",
    box: "🎁 Box",
    booster: "✉️ Booster/paket",
    accessory: "🧰 Tillbehör",
    sealed: "Förseglat",
  };
  // Tillbehör först: "deck box" är en kortlåda, inte en boosterbox.
  // Kläder/merch är inte singelkort (Robin 2026-12-25: polsk
  // "Koszulka Pikachu ... Japan style" = t-shirt prissatt som
  // japansk promo). Vinted-suffixet "storlek:" = klädstorlek.
  const ACCESSORY_RE = /\b(sleeves?|toploaders?|top loaders?|deck ?box|playmat|spelmatt\w*|kortfickor|penny sleeves?|binder pages?|pärmblad|förvaringslåda|storage box|card case|akrylcase|display case|koszulk\S*|bluza|spodnie|sukienka|kurtka|czapka|t[ -]?shirt|shirt|hoodie|sweatshirt|tröja|byxor|jeans|jacka|keps|mössa|kläder|plush|gosedjur|funko|figur)\b|,\s*storlek\s*:/i;
  const BOX_RE = /\b(elite trainer box|etb|booster box|display box|booster display|booster bundle|display|collection box|premium collection|special collection|trainer box|gift box|box set|tin box|collector'?s? (box|tin)|mystery box|surprise box)\b/i;
  // "tin" ensamt: bara när det inte är ett promo-kort ur en tin
  // ("Pikachu tin promo 123" är ett singelkort).
  const TIN_RE = /\btin\b/i;
  const BOOSTER_RE = /\b(booster ?packs?|booster|blister( pack)?|sleeved booster|checklane|pack(s)? (med|of) \d+|kortpaket)\b/i;
  const BULK_RE = /\b(bulk|lot|samling|collection lot|mystery (?:pack|lot|bag)|grab bag|mix(?:ed)? (?:lot|pack|kort|cards)|pärm|parm|binder|komplett set|complete set|master set|set komplett|alla kort|paket med kort|(\d+)\s*(?:st|kort|cards|pcs))\b/i;
  const SEALED_RE = /\b(förseglat|förseglad|sealed|oöppnad\w*|unopened|inplastad\w*)\b/i;

  function categoryOfTitle(title) {
    const t = title || "";
    if (ACCESSORY_RE.test(t)) return "accessory";
    if (BOX_RE.test(t)) return "box";
    if (TIN_RE.test(t) && !/\bpromo\b/i.test(t)) return "box";
    // Boosterpaket, men inte "booster pack art"-singelkort med nummer.
    if (BOOSTER_RE.test(t) && !/\bbooster (pack )?art\b/i.test(t))
      return "booster";
    const m = BULK_RE.exec(t);
    if (m) {
      // "1 kort"/"1 st" är ett singelkort, inte bulk.
      if (!m[2] || Number(m[2]) >= 2) return "bulk";
    }
    // Flera olika kortnummer i rubriken = flera kort = bulk.
    const fracs = new Set((t.match(/\b\d{1,3}\/\d{1,3}\b/g) || []));
    if (fracs.size >= 2) return "bulk"; // par = bulk
    if (SEALED_RE.test(t)) return "sealed";
    return "single";
  }

  // Annonsens kategori: serverns fält vinner, annars härled ur
  // rubriken (äldre data). kind=lot utan kategori = bulk.
  function categoryOf(c) {
    if (!c) return "single";
    const derived = categoryOfTitle(c.title);
    // Härledd icke-singel vinner över serverns "single" så äldre
    // data (par m.m.) rättas direkt utan att vänta på hämtning.
    if (derived !== "single") return derived;
    if (c.category) return c.category;
    if (derived !== "single") return derived;
    return c.kind === "lot" ? "bulk" : c.kind === "sealed" ? "sealed" : "single";
  }
  const NON_SINGLE = ["bulk", "box", "booster", "accessory"];
  function isNonSingle(c) { return NON_SINGLE.includes(categoryOf(c)); }
  function label(c) { return LABEL[categoryOf(c)] || null; }

  window.PokeCategory = { LABEL, NON_SINGLE, categoryOfTitle, categoryOf,
    isNonSingle, label };
  if (typeof module !== "undefined" && module.exports)
    module.exports = window.PokeCategory;
})();
