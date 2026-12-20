// Bildlös Vinted-annons (Robin 2026-12-20: Gyarados 8/110,
// Nidorino samma): platshållaren säger varför, manuell kopia
// uppdateras med foto när annonsen syns i datan igen.
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };
for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " platshållartext", (src.match(/Säljarfoto saknas/g) || []).length >= 2);
  check(f + " ingen naken joker", !src.includes('<div class="noimg">🃏</div>'));
  check(f + " manuell kopia uppdateras",
    src.includes("refreshManualSnapshots") &&
    src.includes('"sellerImage","sellerImageLarge","sellerImages"'));
}
check("style noimg-text", read("assets/style.css").includes(".noimg small"));
for (const f of ["index.html", "mix.html"])
  check(f + " bust", read(f).includes("assets/app.js?v=20261220aterstall") &&
        read(f).includes("assets/style.css?v=20261220vintedbild"));
for (const f of ["assets/app.js", "assets/vinted.js"])
  check(f + " märkt kopia får foto",
    read(f).includes("markedCards[cardKey(c)]") &&
    read(f).includes("triedSlides"));
check("vinted bust", read("vinted.html").includes("assets/vinted.js?v=20261220aterstall"));
check("SW v164", read("sw.js").includes("pokescalpergang-v164"));
console.log(fails ? fails + " FAIL" : "no-seller-photo OK");
process.exit(fails ? 1 : 0);
