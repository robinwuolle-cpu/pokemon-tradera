// Klientkategorier (assets/category.js) ska matcha serverns
// classify_category i scripts/fetch.py.
global.window = {};
const C = require("../assets/category.js");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};
for (const [title, cat] of [
  ["Pokemon samling 500 kort bulk pärm", "bulk"],
  ["Mixed lot pokemon cards", "bulk"],
  ["2 kort Pikachu Eevee", "bulk"],
  ["151 Elite Trainer Box sealed", "box"],
  ["Booster box Surging Sparks", "box"],
  ["Pokemon 151 booster bundle", "box"],
  ["Surging Sparks booster pack", "booster"],
  ["Deck box + sleeves", "accessory"],
  ["Pikachu tin promo 123", "single"],
  ["Booster pack art Charizard 4/102", "single"],
  ["1 kort Pikachu 58/102", "single"],
  ["Charizard 4/102", "single"],
  ["Sealed promo Pikachu", "sealed"],
  // Robin 2026-12-25: polsk t-shirt prissatt som japansk promo.
  ["Koszulka Pikachu SuperMan xs s szara hape Japan style, varumärke: Pokémon, skick: Mycket bra, storlek: S, 98.90 kr, 111.35 kr", "accessory"],
  ["Pikachu numer 01/30 sprzedam z koszulką", "accessory"],
  ["Pikachu hoodie Japan", "accessory"],
]) check(cat + ": " + title, C.categoryOfTitle(title) === cat,
         C.categoryOfTitle(title));
// Äldre data utan category-fält härleds ur rubrik/kind.
check("äldre lot = bulk", C.categoryOf({kind: "lot", title: "Pokemon"}) === "bulk");
check("serverfält vinner", C.categoryOf({kind: "lot", category: "box", title: "x"}) === "box");
check("icke-singel", C.isNonSingle({title: "Booster box"}) === true);
check("singel ej icke-singel", C.isNonSingle({title: "Charizard 4/102"}) === false);
console.log(fails ? fails + " FAIL" : "category OK");
// Felsökning 2026-12-19: par = bulk, härledd vinner över single.
const assert2 = require("assert");
assert2.strictEqual(C.categoryOfTitle("Charizard 4/102 + Blastoise 2/102"), "bulk");
assert2.strictEqual(C.categoryOf({title:"Charizard 4/102 + Blastoise 2/102", category:"single"}), "bulk");
console.log("category bugfix OK");
process.exit(fails ? 1 : 0);
