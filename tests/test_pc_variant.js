// Reverse holo ska sökas/hämtas från PriceCharting (Robin
// 2026-12-20, Ditto 63/113 Reverse Holo): variantpriset
// (variantPrices) visas på annonskortet och snittas mot
// Cardmarkets holo-pris; baspriset visas aldrig som variantens.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (name, cond) => {
  console.log((cond ? "OK  " : "FAIL"), name);
  if (!cond) fails++;
};

const sandbox = {console, sessionStorage: {
  getItem: () => null, setItem: () => {}},
  document: {querySelectorAll: () => []},
  fetch: () => Promise.reject(new Error("offline"))};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(
  path.join(root, "assets/pricecharting.js"), "utf8"), sandbox);

sandbox.pcSetSection({usdSek: 10,
  prices: {"ex11|63": [12, 30, 80, "2026-12-20"]},
  variantPrices: {"ex11|63|reverse-holo":
    [210.5, 400, 900, "2026-12-20"]}});

const ditto = {title: "Pokémon Ditto Pikachu 63/113 Reverse Holo",
  kind: "ungraded", normalPriceSek: 3994,
  cardmarket: {name: "Ditto", setName: "Delta Species",
    setId: "ex11", cardNumber: "63/113", confidence: "exact",
    candidates: 1, idProduct: 276826}};

const line = sandbox.pcPriceLine(ditto, true);
check("reverse-pris visas", line.includes("Reverse Holo") &&
  line.includes("$210.50") && /2\s105 kr/.test(line));
check("baspriset ej som reverse", !line.includes("$12.00"));
check("direktlänk reverse-produkten",
  sandbox.priceChartingUrl(ditto)
    .endsWith("/pokemon-delta-species/ditto-reverse-holo-63"));
const blend = sandbox.pcBlendedSek(ditto);
check("snitt CM holo + PC reverse",
  blend && blend.pcSek === 2105 &&
  blend.value === Math.round((3994 + 2105) / 2));

// Utan hämtat reverse-pris: ärligt besked, inget snitt.
sandbox.pcSetSection({usdSek: 10,
  prices: {"ex11|63": [12, 30, 80, "2026-12-20"]},
  variantPrices: {}});
const line2 = sandbox.pcPriceLine(ditto, true);
check("saknat reverse-pris sägs ärligt",
  line2.includes("inget hämtat Reverse Holo-pris ännu") &&
  line2.includes("basprodukt ograderad $12.00"));
check("inget snitt utan reverse-pris",
  sandbox.pcBlendedSek(ditto) === null);

// Sökfunktionen läser samma variantPrices.
const search = fs.readFileSync(
  path.join(root, "assets/pokemon-search.js"), "utf8");
check("söken läser variantPrices",
  search.includes("pc.variantPrices") &&
  search.includes('cand.key + "|reverse-holo"'));

console.log(fails ? `\n${fails} FAIL` : "\npc-variant OK");
process.exit(fails ? 1 : 0);
