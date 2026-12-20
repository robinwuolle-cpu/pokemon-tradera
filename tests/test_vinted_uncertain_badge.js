// Robin 2026-12-20: "Vinted har osäker matchning på de flesta
// 30th celebrations kort". Orsaken: Vinted-badgen visade osäker
// vid candidates>1 även när matchningen var exakt med verifierat
// Cardmarket-ID (30th-korten har 3-31 kandidater i expansionen,
// t.ex. Pikachu ex 150/128 candidates=4 verified-id). Tradera
// visar bara osäker vid confidence uncertain. Badgen ska följa
// samma regel som prisraden: osäker bara när kandidaterna inte
// lösts med verified-id/manual.
const fs = require("fs");
const assert = require("assert");
const vinted = fs.readFileSync("assets/vinted.js", "utf8");
const badge = vinted.split("\n").find(l => l.includes("osäker matchning — tryck för att rätta"));
assert(badge, "osäker-badge finns");
assert(badge.includes('cm.candidates>1&&cm.productMatch!=="verified-id"&&cm.productMatch!=="manual"'),
  "badge kräver olösta kandidater, inte bara candidates>1");
assert(!badge.includes('cm.confidence!=="exact"||cm.candidates>1)'),
  "gamla badge-villkoret borta");
const sw = fs.readFileSync("sw.js", "utf8");
assert(sw.includes("pokescalpergang-v156"), "SW v156");
const html = fs.readFileSync("vinted.html", "utf8");
assert(html.includes("assets/vinted.js?v=20261220classicambig"), "cache-bust vinted.js");
console.log("test_vinted_uncertain_badge OK");
assert(vinted.includes("cm.reason"), "osäkerhetsskäl visas på kortet");
