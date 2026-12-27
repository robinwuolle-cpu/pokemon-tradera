// eBay-flik + Mix: statiska regressioner (körs med node).
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const app = read("assets/app.js");
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

assert(app.includes('ebay:"eBay"'), "SOURCE_LABEL saknar ebay");
assert(app.includes('PAGE_SOURCES = MIX ? ["tradera","vinted","ebay"]'),
  "Mix blandar inte alla tre källorna");
assert(app.includes('ebay:"data/ebay.json"'), "Mix/eBay laddar inte ebay.json");
assert(app.includes("function validEbay") && app.includes("function normalizeEbay"),
  "eBay-validering/normalisering saknas");
assert(app.includes("pokemon-ebay-marks-v1"), "eBay-lagringsnycklar saknas");
assert(app.includes("isFixedPrice"), "fast-pris-logik saknas");
for (const page of ["index.html", "vinted.html", "mix.html", "statistik.html"])
  assert(read(page).includes('href="ebay.html"'), page + " saknar eBay-flik");
const ebay = read("ebay.html");
assert(ebay.includes('data-source="ebay"'), "ebay.html saknar data-source");
assert(ebay.includes('href="ebay.html" aria-current="page"'),
  "ebay.html markerar inte eBay-fliken");
assert(read("sw.js").includes('"ebay.html"'), "SW-skalet saknar ebay.html");
const data = JSON.parse(read("data/ebay.json"));
assert(Array.isArray(data.cards), "data/ebay.json saknar cards-lista");
console.log("test_ebay.js OK");
