// Graderat värde + maxbud/vinst utskrivet även över maxbudet
// (Robin 2026-12-20): exakt graderat kort får värde från
// PriceChartings pris för betyget (10 -> PSA 10, 9 -> Grade 9),
// andra betyg gissas aldrig. Kortet skriver ut maxbud/vinst även
// när frakten äter marginalen (0/negativt maxbud, förut "–").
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
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {"base1|4|reverse-holo": [600, 1000, 3500, "2026-12-20"]}});

const graded = (grade, extra = {}) => ({
  title: `Charizard 4/102 ${grade}`, kind: "graded", grade,
  normalPriceSek: 5000,
  cardmarket: {name: "Charizard", setName: "Base Set", setId: "base1",
    cardNumber: "4/102", confidence: "exact", candidates: 1,
    idProduct: 273706}, ...extra});

const psa10 = sandbox.pcGradedSek(graded("PSA 10"));
check("PSA 10 -> PSA 10-priset i SEK",
  psa10 && psa10.value === 30000 && psa10.gradeLabel === "PSA 10" &&
  psa10.pcLabel === "PSA 10");
const psa9 = sandbox.pcGradedSek(graded("PSA 9"));
check("PSA 9 -> Grade 9-priset",
  psa9 && psa9.value === 9000 && psa9.pcLabel === "Grade 9");
const cgc10 = sandbox.pcGradedSek(graded("CGC 10"));
check("CGC 10 -> 10-priset, ärligt märkt PSA 10",
  cgc10 && cgc10.value === 30000 && cgc10.gradeLabel === "CGC 10" &&
  cgc10.detail.includes("PSA 10"));
check("9.5 gissas aldrig", sandbox.pcGradedSek(graded("CGC 9.5")) === null);
check("8 gissas aldrig", sandbox.pcGradedSek(graded("PSA 8")) === null);
check("bolag utan siffra gissas aldrig",
  sandbox.pcGradedSek(graded("PSA")) === null);
check("ograderat får inget graderat värde",
  sandbox.pcGradedSek({...graded("PSA 10"), kind: "ungraded"}) === null);
check("osäker matchning får inget graderat värde",
  sandbox.pcGradedSek(graded("PSA 10", {cardmarket: {
    name: "Charizard", setId: "base1", cardNumber: "4/102",
    confidence: "uncertain", candidates: 3, idProduct: 273706}})) === null);
const rev = sandbox.pcGradedSek(graded("PSA 10",
  {title: "Charizard 4/102 Reverse Holo PSA 10"}));
check("reverse graderat -> variantens pris, ej basproduktens",
  rev && rev.value === 35000);
sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {}});
check("reverse utan variantpris -> null, ej baspris",
  sandbox.pcGradedSek(graded("PSA 10",
    {title: "Charizard 4/102 Reverse Holo PSA 10"})) === null);
check("saknat pris för betyget -> null",
  (() => { sandbox.pcSetSection({usdSek: 10,
    prices: {"base1|4": [500, null, null, "2026-12-20"]},
    variantPrices: {}});
    return sandbox.pcGradedSek(graded("PSA 10")) === null; })());

// Kortytorna skriver ut siffrorna (Tradera/Mix + Vinted).
const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
const vinted = fs.readFileSync(path.join(root, "assets/vinted.js"), "utf8");
check("app: displayNumbers med graderat + marginal-äten",
  app.includes("function displayNumbers(c)") &&
  app.includes("window.pcGradedSek(c)") &&
  app.includes("marginEaten: mb <= 0") &&
  app.includes("frakten äter 35% marginal ✕") &&
  app.includes("Värde${graded ? ` (graderat ${esc(graded.gradeLabel)})`"));
check("app: maxbud skrivs ut även 0/negativt (mb != null)",
  app.includes("if (mb != null) quickCells.push") &&
  app.includes("<strong>${kr(mb)}</strong>") &&
  app.includes("if (mb != null && !endedPendingFinal && profit != null)"));
check("app: filter/larm använder fortfarande positivt maxBidFor",
  app.includes("return mb > 0 ? {mb, exclShip: !!exclShip} : null;"));
check("vinted: graderat värde/maxpris/vinst utskrivet",
  vinted.includes("window.pcGradedSek(c)") &&
  vinted.includes("if(dispMp!=null)quickCells.push") &&
  vinted.includes("<strong>${kr(dispMp)}</strong>") &&
  vinted.includes("(graderat ${esc(graded.gradeLabel)})"));

console.log(fails ? `\n${fails} FAIL` : "\ngraded-value OK");
process.exit(fails ? 1 : 0);
