// PC/CM båda bara vid stor skillnad >=1,5x (Robin 2026-12-20:
// "När skillnaden på pricecharting och cardmarket skriv ut båda
// då" + "Bara om skillnaden är förstor").
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

check("sold bigGap 1.5", read("assets/sold.js").includes(">= 1.5"));
check("search bigGap 1.5", read("assets/pokemon-search.js").includes(">= 1.5"));
for (const f of ["index.html", "vinted.html", "mix.html", "statistik.html"]) {
  check(f + " sold bust", read(f).includes("assets/sold.js?v=20261220pccmboth"));
  check(f + " search bust",
    read(f).includes("assets/pokemon-search.js?v=20261220pccmgap"));
}
check("SW v161", read("sw.js").includes("pokescalpergang-v161"));

const vm = require("vm");
const ctx = {console, sessionStorage: {getItem: () => null, setItem() {}},
  document: {querySelectorAll: () => []},
  fetch: () => Promise.reject(new Error("x"))};
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(read("assets/pricecharting.js"), ctx);
vm.runInContext(read("assets/sold.js"), ctx);
// PC: Gyarados 8/110 = $189.24*10.5 ≈ 1987 kr (Robins kort)
ctx.pcSetSection({usdSek: 10.5,
  prices: {"ex14|8": [189.24, null, null, "2026-12-20"],
           "base1|37": [5, null, null, "2026-12-20"]}});
const card = (cmSek, setId, num) => ({
  title: "Gyarados 8/110 Delta Species", kind: "ungraded",
  normalPriceSek: cmSek,
  cardmarket: {name: "Gyarados", setName: "Holon Phantoms",
    setId, cardNumber: num, confidence: "exact", candidates: 1,
    idProduct: 12345}});
// Stor skillnad: CM 1167 vs PC 1987 (1,7x) -> båda utskrivna
const big = ctx.blendedValueSek(card(1167, "ex14", "8/110"));
check("big finns", !!big);
check("big båda", big && big.detail.includes("stor skillnad") &&
  big.detail.includes("Cardmarket") && big.detail.includes("1") &&
  big.detail.includes("PriceCharting"));
check("big värde snitt", big && big.value === Math.round((1167 + 1987) / 2));
// Liten skillnad: CM 50 vs PC 53 (5*10.5=52.5->53) -> bara etikett
const small = ctx.blendedValueSek(card(50, "base1", "37/102"));
check("small finns", !!small);
check("small inga belopp", small && small.detail === "snitt CM+PC");
console.log(fails ? fails + " FAIL" : "OK");
process.exit(fails ? 1 : 0);
