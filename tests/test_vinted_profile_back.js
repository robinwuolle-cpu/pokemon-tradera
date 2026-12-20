// Robin 2026-12-20: Vinted annonsprofil -> bakåt hamnade på
// "vald säljare · Vinted, 0 kvarvarande". Orsaken: säljarbilden
// bar data-seller="<bild-URL>" (fallback-bild), samma attribut
// som säljarknappens data-seller="<säljarkey>". Bildtryck i
// listan/profilen filtrerade därför på bildadressen, som ingen
// säljare matchar. Bilden heter nu data-seller-img och alla
// säljarklick är begränsade till button[data-seller].
const fs = require("fs");
const assert = require("assert");
const vinted = fs.readFileSync("assets/vinted.js", "utf8");
assert(vinted.includes('data-seller-img="${esc(sellerImg||"")}"'), "bilden data-seller-img");
assert(!vinted.includes('data-seller="${esc(sellerImg'), "bilden ej data-seller");
assert(vinted.includes("img.dataset.sellerImg"), "fallback läser sellerImg");
assert(!/img\.dataset\.seller(?![A-Za-z])/.test(vinted), "fallback läser ej seller");
assert(vinted.includes('querySelectorAll("button[data-seller]")'), "vinted binder bara knappen");
const profile = fs.readFileSync("assets/listing-profile.js", "utf8");
assert(profile.includes('clone.querySelectorAll("button[data-seller]")'), "profilen binder bara knappen");
assert(profile.includes('querySelectorAll("button[data-seller]")'), "profilen söker bara knappen");
assert(profile.includes("button[data-seller],"), "bildtryck öppnar profilen");
const app = fs.readFileSync("assets/app.js", "utf8");
assert(app.includes('querySelectorAll("button[data-seller]")'), "app binder bara knappen");
const sw = fs.readFileSync("sw.js", "utf8");
assert(sw.includes("pokescalpergang-v155"), "SW v155");
for (const f of ["index.html", "vinted.html", "mix.html"]) {
  const html = fs.readFileSync(f, "utf8");
  assert(html.includes("assets/listing-profile.js?v=20261220vintedbak"), f + " bust profil");
}
assert(fs.readFileSync("vinted.html", "utf8").includes("assets/vinted.js?v=20261220vintedbak"), "bust vinted");
console.log("test_vinted_profile_back OK");
