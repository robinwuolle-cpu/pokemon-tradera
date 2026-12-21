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
// Graderingsnummer (Robin 2026-12-21): Beckett/Rauk + betyg,
// även decimalkomma, ska ge graderat värde med rätt etikett.
const beckett95 = sandbox.pcGradedSek(graded("Beckett 9,5"));
check("Beckett 9,5 känns igen som BGS 9.5",
  beckett95 && beckett95.gradeLabel === "BGS 9.5");
const rauk10 = sandbox.pcGradedSek(graded("Rauk 10"));
check("Rauk 10 -> PSA 10-priset, ärligt märkt",
  rauk10 && rauk10.value === 30000 &&
  rauk10.gradeLabel === "RAUK 10" &&
  rauk10.detail.includes("PSA 10"));
const psa9 = sandbox.pcGradedSek(graded("PSA 9"));
check("PSA 9 -> Grade 9-priset",
  psa9 && psa9.value === 9000 && psa9.pcLabel === "Grade 9");
const cgc10 = sandbox.pcGradedSek(graded("CGC 10"));
check("CGC 10 -> 10-priset, ärligt märkt PSA 10",
  cgc10 && cgc10.value === 30000 && cgc10.gradeLabel === "CGC 10" &&
  cgc10.detail.includes("PSA 10"));
// Robin 2026-12-20 (Umbreon Aquapolis CGC 7): CGC 7 eget pris
// om det finns, annars Grade 7/PSA 7-nivån, annars ograderat
// golv — alltid tydligt märkt vad värdet är, med CGC 10 och
// ograderad som referens utskrivna.
sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {},
  gradedPrices: {"base1|4": {d: "2026-12-20", g: {
    ungraded: 500, "7": 700, "8": 800, cgc10: 1500}}}});
const cgc7 = sandbox.pcGradedSek(graded("CGC 7"));
check("CGC 7 utan eget pris -> Grade 7/PSA 7-nivån, märkt",
  cgc7 && cgc7.value === 7000 && cgc7.basis === "grade" &&
  cgc7.pcLabel === "Grade 7" &&
  cgc7.explain.includes("CGC 7 har inget eget") &&
  cgc7.explain.includes("PSA 7-nivån"));
check("CGC 10 + ograderad + Cardmarket som referens",
  cgc7.explain.includes("CGC 10 $1,500.00") &&
  cgc7.explain.includes("ograderad $500.00") &&
  cgc7.explain.includes("Cardmarket ograderat"));
sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {},
  gradedPrices: {"base1|4": {d: "2026-12-20", g: {
    ungraded: 500, "7": 700, cgc7: 650, cgc10: 1500}}}});
const cgc7own = sandbox.pcGradedSek(graded("CGC 7"));
check("CGC 7 eget pris vinner över Grade 7",
  cgc7own && cgc7own.value === 6500 &&
  cgc7own.basis === "exact-company" &&
  cgc7own.pcLabel === "CGC 7");
const cgc10own = sandbox.pcGradedSek(graded("CGC 10"));
check("CGC 10 eget pris, ej PSA 10",
  cgc10own && cgc10own.value === 15000 &&
  cgc10own.pcLabel === "CGC 10");
sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {}});
const cgc95 = sandbox.pcGradedSek(graded("CGC 9.5"));
check("9.5 utan tabell -> ograderat golv, tydligt märkt",
  cgc95 && cgc95.basis === "ungraded" &&
  cgc95.value === Math.round((5000 + 5000) / 2) &&
  cgc95.explain.includes("Inget hämtat pris för CGC 9.5"));
const psa8 = sandbox.pcGradedSek(graded("PSA 8"));
check("8 utan tabell -> ograderat golv, ej Grade 9-gissning",
  psa8 && psa8.basis === "ungraded" && psa8.value === 5000);
check("bolag utan siffra gissas aldrig",
  sandbox.pcGradedSek(graded("PSA")) === null);
check("ograderat får inget graderat värde",
  sandbox.pcGradedSek({...graded("PSA 10"), kind: "ungraded"}) === null);
check("osäker matchning får inget graderat värde",
  sandbox.pcGradedSek(graded("PSA 10", {cardmarket: {
    name: "Charizard", setId: "base1", cardNumber: "4/102",
    confidence: "uncertain", candidates: 3, idProduct: 273706}})) === null);
sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {"base1|4|reverse-holo": [600, 1000, 3500, "2026-12-20"]}});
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
check("saknat pris för betyget -> ograderat golv",
  (() => { sandbox.pcSetSection({usdSek: 10,
    prices: {"base1|4": [500, null, null, "2026-12-20"]},
    variantPrices: {}});
    const r = sandbox.pcGradedSek(graded("PSA 10"));
    return r && r.basis === "ungraded"; })());
check("inget pris alls -> null",
  (() => { sandbox.pcSetSection({usdSek: 10, prices: {},
    variantPrices: {}});
    return sandbox.pcGradedSek(graded("PSA 10",
      {normalPriceSek: null})) === null; })());

// Kortytorna skriver ut siffrorna (Tradera/Mix + Vinted).
const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
const vinted = fs.readFileSync(path.join(root, "assets/vinted.js"), "utf8");
check("app+vinted: explain-raden skrivs ut",
  app.includes("gradedExplain") &&
  app.includes("${quickNote}${gradedExplain}") &&
  vinted.includes("${quickNote}${gradedExplain}"));
check("app: displayNumbers med graderat + marginal-äten",
  app.includes("function displayNumbers(c)") &&
  app.includes("window.pcGradedSek(c)") &&
  app.includes("marginEaten: mb <= 0") &&
  app.includes("frakten äter 35% marginal ✕") &&
  app.includes("Värde${graded ? ` (graderat ${esc(graded.gradeLabel)})`"));
check("app: maxbud skrivs ut även 0/negativt (mb != null)",
  app.includes("if (mb != null) quickCells.push") &&
  app.includes("<strong>${kr(mb)}</strong>") &&
  app.includes("if (outcome) quickCells.push"));
check("app: filter/larm använder fortfarande positivt maxBidFor",
  app.includes("return mb > 0 ? {mb, exclShip: !!exclShip} : null;"));
check("vinted: graderat värde/maxpris/vinst utskrivet",
  vinted.includes("window.pcGradedSek(c)") &&
  vinted.includes("if(dispMp!=null)quickCells.push") &&
  vinted.includes("<strong>${kr(dispMp)}</strong>") &&
  vinted.includes("(graderat ${esc(graded.gradeLabel)})"));

console.log(fails ? `\n${fails} FAIL` : "\ngraded-value OK");
process.exit(fails ? 1 : 0);
