// Japanska kortpriser (Robin 2026-12-20): Rayquaza EX 123/XY-P
// CGC 8 ska få japanskt Grade 8-värde, japanskt ograderat får
// japanskt värde/maxbud-underlag, engelska priset används
// aldrig och andra utländska språk förblir osäkra.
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
  document: {querySelectorAll: () => [], addEventListener: () => {}},
  fetch: () => Promise.reject(new Error("offline"))};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ["assets/pricecharting.js", "assets/sold.js"])
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), sandbox);

sandbox.pcSetSection({usdSek: 10,
  prices: {"base1|4": [500, 900, 3000, "2026-12-20"]},
  variantPrices: {},
  japanesePrices: {"base1|4": {p: [278.37, 2732.26, 34912.13],
    d: "2026-12-20", name: "Charizard",
    path: "/game/pokemon-japanese-expansion-pack/charizard-6"}},
  japaneseVariantPrices: {},
  japanesePromoPrices: {"123/XY-P|rayquazaex": {
    p: [47.81, 237.5, 689.99], d: "2026-12-20",
    name: "Rayquaza EX [CoroCoro]", num: "123/XY-P",
    path: "/game/pokemon-japanese-promo/rayquaza-ex-corocoro-123-xy-p",
    g: {"8": 194.36, "9": 237.5, "10": 689.99}}}});

// Robins exempel: graderat japanskt CGC 8.
const ray = {title: "Rayquaza EX 123, 2015, japanskt Pokémonkort CGC 8",
  kind: "graded", grade: "CGC 8", currentPriceSek: 1811,
  cardmarket: {name: "Rayquaza EX", setName: "Japanese Promo",
    setId: "jp-promo", cardNumber: "123/XY-P",
    confidence: "exact", candidates: 1, idProduct: null,
    language: "ja"}};
const g8 = sandbox.pcGradedSek(ray);
check("CGC 8 japansk promo -> Grade 8-värde",
  g8 && g8.value === 1944 && g8.japanese &&
  g8.detail.includes("japanskt Grade 8"));
check("PC-länk direkt till japanska produkten",
  sandbox.priceChartingUrl(ray).includes(
    "pokemon-japanese-promo/rayquaza-ex-corocoro-123-xy-p"));
check("Cardmarket-länk language=7",
  sandbox.cardmarketUrl(ray).includes("language=7"));
check("PC-rad japansk med Grade 8",
  sandbox.pcPriceLine(ray, true).includes("PriceCharting japanskt") &&
  sandbox.pcPriceLine(ray, true).includes("Grade 8"));

// Äldre data utan kod i rubriken: namn+nummer entydigt i indexet.
const rayOld = {...ray, cardmarket: null};
check("äldre data namn+nummer -> japanskt Grade 8",
  sandbox.pcGradedSek(rayOld)?.value === 1944);

// Japanskt ograderat setkort: japanskt värde, ej engelska $500.
const zardJa = {title: "Charizard 4/102 Base Set japansk",
  kind: "ungraded", normalPriceSek: null,
  cardmarket: {name: "Charizard", setName: "Base Set", setId: "base1",
    cardNumber: "4/102", confidence: "exact", candidates: 1,
    idProduct: null, language: "ja"}};
const blendJa = sandbox.blendedValueSek(zardJa);
check("japanskt ograderat värde ur japanska PC-priset",
  blendJa && blendJa.value === 2784 && blendJa.japanese &&
  blendJa.label.includes("japanskt"));
// Med verifierad japansk Cardmarket-produkt snittas CM+PC japanskt.
const zardJaCm = {...zardJa, normalPriceSek: 2000,
  cardmarket: {...zardJa.cardmarket, idProduct: 999}};
check("japanskt snitt CM+PC",
  sandbox.blendedValueSek(zardJaCm)?.value ===
    Math.round((2000 + 2784) / 2));
// Engelskt normalPriceSek i äldre data ignoreras för japanskt.
const zardJaOld = {...zardJa, normalPriceSek: 5500,
  cardmarket: {...zardJa.cardmarket, language: undefined,
    confidence: "uncertain", idProduct: 273699}};
check("engelska priset används aldrig för japanskt",
  sandbox.blendedValueSek(zardJaOld)?.value === 2784);

// Tyskt kort: inget japanskt/engelskt värde via japanska vägen.
const zardDe = {...zardJa, title: "Charizard 4/102 Base Set german",
  cardmarket: {...zardJa.cardmarket, language: undefined,
    confidence: "uncertain"}};
check("tyskt kort får inget japanskt värde",
  sandbox.blendedValueSek(zardDe) === null &&
  !sandbox.pcIsJapanese(zardDe));

// Engelskt kort oförändrat: engelska PC-priset i snittet.
const zardEn = {title: "Charizard 4/102 Base Set", kind: "ungraded",
  normalPriceSek: 5500,
  cardmarket: {name: "Charizard", setName: "Base Set", setId: "base1",
    cardNumber: "4/102", confidence: "exact", candidates: 1,
    idProduct: 273699}};
check("engelskt kort snitt CM+PC som förut",
  sandbox.pcBlendedSek(zardEn)?.pcSek === 5000);

// Robin 2026-12-25: Pikachu-t-shirt "Japan style" med Vinted-
// suffixpris 98.90 kr lästes som japansk promo 98 -> max 3 308 kr.
sandbox.pcSetSection({usdSek: 10, prices: {}, variantPrices: {},
  japanesePrices: {}, japaneseVariantPrices: {},
  japanesePromoPrices: {"98/XY-P|pikachu": {
    p: [446.6, null, null], d: "2026-12-25", name: "Pikachu",
    num: "98/XY-P", path: "/game/pokemon-japanese-promo/pikachu-98"}}});
const tshirt = {title: "Koszulka Pikachu SuperMan xs s szara hape " +
    "Japan style, varumärke: Pokémon, skick: Mycket bra, " +
    "storlek: S, 98.90 kr, 111.35 kr",
  kind: "ungraded", cardmarket: null, normalPriceSek: null};
check("t-shirt Japan style får inget japanskt värde",
  sandbox.pcBlendedSek(tshirt) === null &&
  sandbox.pcJapaneseEntry(tshirt) === null);
check("decimalpris ensamt är inget promo-nummer",
  sandbox.pcJapaneseEntry({title: "Pikachu Japan 98.90 kr",
    kind: "ungraded", cardmarket: null}) === null);

console.log(fails ? `\n${fails} fel` : "\nAlla gröna");
process.exit(fails ? 1 : 0);
