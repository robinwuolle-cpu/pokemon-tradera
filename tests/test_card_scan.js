// Regressionstester för bildskanningens OCR-tolkning.
// Kör: node tests/test_card_scan.js
"use strict";
const assert = require("assert");
const {parseOcr, correctOcr} = require("../assets/card-scan.js");

const cards = {
  "smp|sm108": ["Ash's Pikachu", "SM Black Star Promos", "SM108/248"],
  "cri|64": ["Cobalion ex", "Chaos Rising", "64/86"],
};

// Japansk promo 076/SM-P (Robin 2026-12-19): numret före koden,
// namnet i katakana. Förut blev namnet "PROMO" och koden tappades.
let p = parseOcr("PROMO A 076/SM-P");
assert.strictEqual(p.japanesePromo, "076/SM-P");
assert.strictEqual(p.name, null);
assert.strictEqual(p.query, "076/SM-P Japanese promo");

p = parseOcr("サトシのピカチュウ HP70\nPROMO 076/SM-P");
assert.strictEqual(p.name, "Ash's Pikachu");
assert.strictEqual(p.query, "Ash's Pikachu 076/SM-P Japanese promo");
// Japansk promo korrigeras aldrig mot engelska indexet.
assert.strictEqual(correctOcr(p, cards).matchedCard, undefined);
assert.strictEqual(correctOcr(p, cards).query, p.query);

// OCR-felläsningar av koden: O för 0, 5 för S, mellanslag.
for (const t of ["O76/5M-P", "076 / SM - P", "076/SMP", "76/SM-P"]) {
  assert.strictEqual(parseOcr(t).japanesePromo, "076/SM-P", t);
}
assert.strictEqual(parseOcr("ピカチュウ 025/S-P").query,
  "Pikachu 025/S-P Japanese promo");
assert.strictEqual(parseOcr("リザードン 143/XY-P").name, "Charizard");

// Engelska fall oförändrade.
p = parseOcr("BASIC Cobalion ex HP210\n064/086");
assert.strictEqual(p.query, "Cobalion ex 64/86");
assert.strictEqual(correctOcr(p, cards).matchedCard.name, "Cobalion ex");
assert.strictEqual(parseOcr("Pikachu SVP 85").query, "Pikachu SVP 85");
assert.strictEqual(parseOcr("Charizard 4/102 1st edition").query,
  "Charizard 4/102 1st edition");

console.log("card-scan: alla tester gröna");
