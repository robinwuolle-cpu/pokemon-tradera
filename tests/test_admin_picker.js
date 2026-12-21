// Adminväljaren (Robin 2026-12-21): Till annonsen i admin ska
// fungera, first edition som alternativ, rader
// "nummer · set · variant" i tryckbar väljare i stället för
// prompt. Varianten separeras i sålda-statistiken.
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (n, c) => { if (!c) { fails++; console.log("FAIL", n); } };
const C = require("../assets/corrections.js");

// Variant ur rubrik.
check("1st edition", C.variantFromTitle("Ponyta 60/102 1st Edition") === "1st Edition");
check("first edition", C.variantFromTitle("Ponyta first edition") === "1st Edition");
check("shadowless", C.variantFromTitle("Gyarados shadowless") === "Shadowless");
check("reverse", C.variantFromTitle("Ditto reverse holo") === "Reverse Holo");
check("standard", C.variantFromTitle("Ponyta 60/102 Base Set") === "");
check("chips", C.VARIANTS.includes("1st Edition") && C.VARIANTS[0] === "");

// Väljaren: dialog, chips, rader nummer · set · variant, ingen prompt.
const corr = read("assets/corrections.js");
check("dialogväljare", corr.includes('dlg.className = "admin-picker"'));
check("ingen prompt i väljaren", !/pickAdminCorrection[\s\S]*?prompt\(/.test(
  corr.slice(corr.indexOf("pickAdminCorrection"),
             corr.indexOf("function emitIfChanged"))));
check("radformat", corr.includes('esc(c.label)} · ${esc(c.setName)}'));
check("variant i setName", corr.includes('variant ? " · " + variant : ""'));

// Till annonsen i admin: ingen profil-intercept, inget _blank.
const lp = read("assets/listing-profile.js");
check("adminlänk orörd", lp.includes('.member-dialog, .admin-picker'));
const members = read("assets/members.js");
check("samma fönster sålda", members.includes('a.href = r.url;') &&
  !members.includes('a.href = r.url; a.target'));
check("samma fönster flaggor", !members.includes('a.href=f.url;a.target'));

// Variant separeras i sålda.
const sold = read("assets/sold.js");
check("variantOf", sold.includes("VARIANT_SUFFIX"));
check("rowsFor variant", sold.includes('(cm.variant || "") !== (cand.variant || "")'));
check("snitt bara standard", sold.includes("if (cmE.variant || cmE.grade) continue"));
check("profilvariant", read("assets/app.js").includes("data-sold-variant") &&
  read("assets/vinted.js").includes("data-sold-variant") &&
  lp.includes("card.dataset.soldVariant"));

// Gengar TG06 (Robin 2026-12-21): kom inte upp som alternativ.
// Orsak: manual_index byggs om först vid nästa hämtning, så det
// nyverifierade kortet saknades i väljaren; sökningen TG06/TG30
// matchade dessutom aldrig etiketten TG06/30.
check("TG-fraktion normaliseras",
  C.normKey("Gengar TG06/TG30") === C.normKey("Gengar TG06/30"));
const setdbFixture = {sets: [
  {id: "swsh11tg", name: "Lost Origin Trainer Gallery", official: 30,
   serie: "swsh", cards: [["TG06", "Gengar"], ["TG03", "Charizard"]]},
  {id: "swsh11", name: "Lost Origin", official: 196, serie: "swsh",
   cards: [["066", "Gengar"]]}]};
const merged = C.mergeVerifiedRows(
  [["swsh11tg|tg3", ["Charizard", "Lost Origin Trainer Gallery",
    "TG03/30", 670827, 26.4, 26.75, 0, null, null, false]]],
  setdbFixture);
const tg06 = merged.find(([k]) => k === "swsh11tg|tg6");
check("TG06 fylls på ur setdb med verifierat ID",
  !!tg06 && tg06[1][0] === "Gengar" && tg06[1][2] === "TG06/30" &&
  tg06[1][3] === 674226 && tg06[1][4] === null);
check("befintlig indexrad skrivs inte över",
  merged.filter(([k]) => k === "swsh11tg|tg3").length === 1 &&
  merged.find(([k]) => k === "swsh11tg|tg3")[1][4] === 26.4);
const cand = C.setCandidates(merged,
  {title: "Pokémon Gengar TG06/TG30 – Lost Origin Trainer Gallery 2022 – LP",
   matchName: "Gengar", matchLabel: "TG06"}, {});
check("Gengar TG06 överst i alternativen",
  cand.length > 0 && cand[0].key === "swsh11tg|tg6");
// VERIFIED_PRODUCTS i väljaren = CM_VERIFIED i fetch.py.
const fetchPy = read("scripts/fetch.py");
const block = fetchPy.slice(fetchPy.indexOf("CM_VERIFIED = {"),
  fetchPy.indexOf("\n}\n", fetchPy.indexOf("CM_VERIFIED = {")));
const pyPairs = [...block.matchAll(/\("([^"]+)",\s*"([^"]+)"\):\s*\((\d+),/g)]
  .map(m => [m[1] + "|" + m[2], Number(m[3])]);
check("verifierade ID i synk fetch.py/väljaren",
  pyPairs.length === Object.keys(C.VERIFIED_PRODUCTS).length &&
  pyPairs.every(([k, id]) => C.VERIFIED_PRODUCTS[k] === id));
check("väljaren läser setdb som reserv",
  corr.includes('fetch("data/setdb.json"') &&
  corr.includes("mergeVerifiedRows("));

// Graderingsalternativ (Robin 2026-12-21): bolag + nummer i
// väljaren, förvalt ur rubriken, kodat i setName-suffixet.
check("RAUK 7 ur rubrik",
  C.gradeFromTitle("Shining Tyranitar 113/105 RAUK 7")?.label === "RAUK 7");
check("Beckett decimalkomma",
  C.gradeFromTitle("Charizard Beckett 9,5")?.label === "Beckett 9.5");
check("BGS normaliseras till Beckett",
  C.gradeFromTitle("Charizard BGS 10")?.label === "Beckett 10");
check("PSA/CGC ur rubrik",
  C.gradeFromTitle("Pikachu PSA 10")?.label === "PSA 10" &&
  C.gradeFromTitle("Umbreon CGC 7")?.label === "CGC 7");
check("ograderat ger ingen gradering",
  C.gradeFromTitle("Gengar TG06/TG30 Lost Origin") === null);
check("bolag + nummer som chips",
  C.GRADING_COMPANIES.includes("PSA") &&
  C.GRADING_COMPANIES.includes("Beckett") &&
  C.GRADING_COMPANIES.includes("RAUK") &&
  C.GRADES.includes("10") && C.GRADES.includes("7") &&
  corr.includes("admin-picker-grading") &&
  corr.includes("admin-picker-grades") &&
  corr.includes('"Ograderat"'));
check("gradering i rättningens setName",
  corr.includes('grading ? " · " + grading : ""'));
check("sökning med gradering hittar kortet",
  corr.includes("gradeFromTitle(search.value)"));
check("profilen matchar graderad tabell",
  read("assets/app.js").includes("data-sold-grade") &&
  read("assets/vinted.js").includes("data-sold-grade") &&
  lp.includes("card.dataset.soldGrade"));

if (fails) { console.log(fails + " fel"); process.exit(1); }
console.log("test_admin_picker OK");
