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
check("variant i setName", corr.includes('setName + " · " + variant'));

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
check("snitt bara standard", sold.includes("if (cmE.variant) continue"));
check("profilvariant", read("assets/app.js").includes("data-sold-variant") &&
  read("assets/vinted.js").includes("data-sold-variant") &&
  lp.includes("card.dataset.soldVariant"));

if (fails) { console.log(fails + " fel"); process.exit(1); }
console.log("test_admin_picker OK");
