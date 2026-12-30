// Scraper-verktyg (Robin 2026-12-30): bevaka Tradera-länk, egen
// sökordshämtning på begäran, tätare koll nära avslut. Utan server
// läser verktyget appens datafiler färskt — nyckeln aldrig i klienten.
const fs = require("fs");
const assert = require("assert");
const js = fs.readFileSync("assets/scraper-tools.js", "utf8");
assert(js.includes("pokemon-watched-links-v1"), "länkbevakning sparas");
assert(js.includes("pokemon-tradera-favorites-v1"),
       "sökord läggs som favoritsökord för notiser");
assert(js.includes('cache: "no-store"'), "färsk data utan cache");
assert(js.includes("data/today.json") && js.includes("data/vinted.json") &&
       js.includes("data/ebay.json"), "söker alla tre källorna");
assert(!/appKey|AppKey|X-App/.test(js), "ingen nyckel i klienten");
for (const page of ["index.html", "mix.html", "ebay.html", "vinted.html"]) {
  const html = fs.readFileSync(page, "utf8");
  assert(html.includes("assets/scraper-tools.js?v=20261230scraper"),
         page + " laddar verktyget");
}
const sw = fs.readFileSync("sw.js", "utf8");
assert(sw.includes("pokescalpergang-v186"), "SW v186");
assert(sw.includes("assets/scraper-tools.js"), "verktyget i app-skalet");
console.log("scraper-tools OK");
