// Shadowless (varianten) listas bredvid setet (Robin
// 2026-12-20, Gyarados Base Set 6/102 shadowless i profilen).
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " variant bredvid set",
    src.includes("variantPart") &&
    /Set: <strong>\$\{esc\(cm\.setName\)\}<\/strong>\$\{variantPart\}/.test(src));
  check(f + " variant versal", src.includes("toUpperCase()"));
  check(f + " ingen dubbel variantrad",
    src.includes("c.variantNote&&!setRow"));
  check(f + " saknat set visar variant",
    src.includes("Set: saknas${variantPart}"));
}
for (const f of ["index.html", "mix.html"])
  check(f + " bust", read(f).includes("assets/app.js?v=20261220shadowless"));
check("vinted bust", read("vinted.html").includes("assets/vinted.js?v=20261220shadowless"));
check("SW v157", read("sw.js").includes("pokescalpergang-v157"));


// Funktionellt: Gyarados shadowless + Charizard 1st edition.
const vm = require("vm");
const ctx = {console, sessionStorage: {getItem: () => null, setItem() {}},
  document: {querySelectorAll: () => []}, fetch: () => Promise.reject(new Error("x"))};
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(read("assets/pricecharting.js"), ctx);
vm.runInContext(read("assets/sold.js"), ctx);
ctx.pcSetSection({usdSek: 10.5, prices: {"base1|6": [15, 299, 3004, "2026-12-18"]},
  variantPrices: {"base1|6|shadowless": [118.55, 786, 16619, "2026-12-20"],
                  "base1|4|1st-edition": [4000, 20000, 300000, "2026-12-20"]}});
const gya = {title: "Gyarados 6/102 Shadowless Base Set", kind: "ungraded",
  variantNote: "shadowless", normalPriceSek: null,
  cardmarket: {name: "Gyarados", setName: "Base Set", setId: "base1",
    cardNumber: "6/102", confidence: "uncertain", candidates: 4,
    idProduct: 273701, reason: "Variant med eget pris — kontrollera"}};
check("shadowless exakt identitet", ctx.pcVariantExact(gya) === true);
const blend = ctx.blendedValueSek(gya);
check("shadowless värde = PC-variantpris", blend && blend.value === Math.round(118.55 * 10.5) && blend.cmSek === null);
check("shadowless PC-länk", ctx.priceChartingUrl(gya).includes("gyarados-shadowless-6"));
check("shadowless CM-sökning", decodeURIComponent(ctx.cardmarketUrl(gya)).includes("Gyarados 6/102 Shadowless"));
check("shadowless PC-rad", ctx.pcPriceLine(gya, true).includes("Shadowless"));
const cha = {title: "Charizard 4/102 1st Edition Base Set", kind: "ungraded",
  variantNote: "1st edition", normalPriceSek: null,
  cardmarket: {name: "Charizard", setName: "Base Set", setId: "base1",
    cardNumber: "4/102", confidence: "uncertain", candidates: 4,
    idProduct: 273699, reason: "Variant med eget pris — kontrollera"}};
check("1st edition värde", ctx.blendedValueSek(cha)?.value === 42000);
check("1st edition CM-sökning", decodeURIComponent(ctx.cardmarketUrl(cha)).includes("Charizard 4/102 1st Edition"));
const unl = {...gya, title: "Gyarados 6/102 Base Set", variantNote: null,
  cardmarket: {...gya.cardmarket, confidence: "exact", candidates: 1, reason: null}};
check("unlimited CM-produkt kvar", ctx.cardmarketUrl(unl).includes("idProduct=273701"));
console.log(fails ? fails + " FAIL (funktionellt)" : "funktionellt OK");
process.exit(fails ? 1 : 0);
