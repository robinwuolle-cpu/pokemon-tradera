// Börsgraf över sålda slutpriser (Robin 2026-12-20): ljus
// OMX-panel med H/L, Utv %, prisaxel höger, datum under.
// Bara verifierade slutpriser ritas; flaggade/pending aldrig.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

const sandbox = {window: {}, console, fetch: () => Promise.reject(new Error("offline"))};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "assets/sold.js"), "utf8"), sandbox);
const SA = sandbox.window.SoldArchive;
check("SoldArchive laddad", !!SA && typeof SA.chartHtml === "function");

const row = (date, price, extra = {}) => ({
  endDate: date, finalPriceSek: price, finalBidCount: 5,
  seller: "säljare", kind: "ungraded", title: "Pikachu 6/12",
  url: "https://www.tradera.com/item/1",
  cardmarket: {confidence: "exact", idProduct: 123, name: "Pikachu", cardNumber: "6/12"},
  normalPriceSek: 150, ...extra});

const rows = [ // nyast först, som rowsFor ger
  row("2026-12-18T20:00:00+01:00", 180),
  row("2026-12-17T20:00:00+01:00", 120),
  row("2026-12-16T20:00:00+01:00", 150),
  row("2026-12-15T20:00:00+01:00", 30, {finalFlag: "avviker kraftigt"}),
  row("2026-12-19T20:00:00+01:00", null),
];
const html = SA.chartHtml(rows);
check("grafpanel finns", html.includes('class="sold-chart"'));
check("H-etikett högsta verifierade", html.includes("H 180"));
check("L-etikett lägsta verifierade (ej flaggad 30)", html.includes("L 120") && !html.includes("L 30"));
check("Utv första→senaste +20,0%", html.includes("Utv. +20,0%"));
check("senaste pris-etikett", html.includes(">180</text>"));
check("2 linjesegment för 3 punkter", (html.match(/sc-line/g) || []).length === 2);
check("upp-segment grönt, ner orange",
  html.includes("sc-line sc-down") && html.includes("sc-line sc-up"));
check("3 punkter med tooltip", (html.match(/class="sc-dot"/g) || []).length === 3 &&
  html.includes("<title>"));
check("datumetiketter", /15|16|17|18 dec/.test(html));
check("prisaxel till höger", html.includes('class="sc-axis"'));

const down = SA.chartHtml([row("2026-12-18T20:00:00+01:00", 100),
                           row("2026-12-16T20:00:00+01:00", 200)]);
check("negativ Utv", /Utv. .50,0%/.test(down) && down.includes("sc-neg"));

const one = SA.chartHtml([row("2026-12-18T20:00:00+01:00", 150)]);
check("en punkt: graf utan linje, Utv –",
  one.includes("sold-chart") && !one.includes("sc-line") && one.includes("Utv. –"));

check("inga verifierade: ingen graf",
  SA.chartHtml([row("2026-12-18T20:00:00+01:00", null)]) === "" &&
  SA.chartHtml([]) === "");

const table = SA.tableHtml(rows, "Pikachu 6/12");
check("tabellen innehåller graf + tabell",
  table.includes("sold-chart") && table.includes("sold-table") &&
  table.indexOf("sold-chart") < table.indexOf("sold-table"));

const css = fs.readFileSync(path.join(root, "assets/style.css"), "utf8");
check("CSS för grafen", css.includes(".sold-chart{") && css.includes(".sc-tag{"));


// Original/nytryck separerade (Robin 2026-12-21): felmatchade
// poster i tabellen flaggas och räknas aldrig i snitt/graf.
const classicRow = (title, price) => row("2026-12-20T20:00:00+01:00", price, {
  title, normalPriceSek: 395,
  cardmarket: {confidence: "exact", idProduct: 908141, name: "Pikachu",
    cardNumber: "014/30", setId: "30th-c"}});
check("classic äkta nytryck verifierad",
  SA.isVerified(classicRow("Pikachu 58/102 Holo 30th Classic Collection", 110)));
check("classic 14/30 med classic-ord verifierad",
  SA.isVerified(classicRow("Pikachu 14/30 30th Classic Collection", 110)));
check("Pikachu 14/30 utan classic-ord ej i nytrycksstatistik",
  !SA.isVerified(classicRow("Pikachu 14/30 30th", 10)) &&
  /delset/.test(SA.flagOf(classicRow("Pikachu 14/30 30th", 10))));
check("huvudset /128 ej i nytrycksstatistik",
  !SA.isVerified(classicRow("Pikachu 33/128 Holo 30th Classic Collection", 5)));
const origRow = row("2026-12-20T20:00:00+01:00", 110, {
  title: "Pikachu 58/102 Holo 30th Classic Collection", normalPriceSek: 395,
  cardmarket: {confidence: "exact", idProduct: 999, name: "Pikachu",
    cardNumber: "58/102", setId: "base1"}});
check("nytryck ej i originalets statistik", !SA.isVerified(origRow));
const mixed = SA.stats([classicRow("Pikachu 58/102 Holo 30th Classic Collection", 110),
  classicRow("Pikachu 14/30 30th", 10),
  classicRow("Pikachu 33/128 Holo 30th Classic Collection", 5)]);
check("snitt bara äkta nytryck", mixed && mixed.count === 1 && mixed.avg === 110);

console.log(fails ? `${fails} FAIL` : "sold-chart OK");
process.exit(fails ? 1 : 0);
