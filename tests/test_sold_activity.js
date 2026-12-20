// Börsgraf Traderas säljaktivitet (Robin 2026-12-20): staplar
// antal sålda/dag, linje försäljning kr/dag, ur hela arkivet.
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
check("activity-funktioner finns", !!SA && typeof SA.aggregateActivity === "function"
  && typeof SA.activityChartHtml === "function" && typeof SA.activityPanel === "function");

const card = (date, price, bids = 3, extra = {}) =>
  ({endDate: date, finalPriceSek: price, finalBidCount: bids, ...extra});
const cards = [
  card("2026-12-14T20:00:00+01:00", 100, 2),
  card("2026-12-14T21:00:00+01:00", 300, 4, {finalPriceOnly: true}), // minimal räknas
  card("2026-12-16T20:00:00+01:00", 1000, 9, {kind: "graded"}),      // graderat räknas (aktivitet)
  card("2026-12-16T22:00:00+01:00", null, 5),                        // pending räknas ej
  card("2026-12-16T23:00:00+01:00", 500, 0),                         // utan bud räknas ej
];
const buckets = SA.aggregateActivity(cards);
check("3 dagar inkl tom 15:e", buckets.length === 3 && buckets[1].count === 0);
check("14:e 2 sålda 400 kr 6 bud", buckets[0].count === 2 && buckets[0].sum === 400 && buckets[0].bids === 6);
check("16:e 1 såld 1000 kr", buckets[2].count === 1 && buckets[2].sum === 1000);

const html = SA.activityChartHtml(buckets);
check("panel + titel", html.includes("Traderas säljaktivitet"));
check("totalt 3 st / 1 400 kr", html.includes("3 st") && html.includes("1 400 kr"));
check("snittpris 467 kr", html.includes("467 kr"));
check("3 staplar", (html.match(/class="sc-bar/g) || []).length === 3);
check("2 linjesegment", (html.match(/sc-line/g) || []).length === 2);
check("legend antal + kr", html.includes("Antal sålda") && html.includes("Försäljning kr"));
check("ärlig arkivnot", html.includes("inte hela Tradera") && html.includes("pågående"));
check("tooltip dagssiffror", html.includes("2 sålda") && html.includes("bud"));
check("tom data ger tomt", SA.activityChartHtml([]) === "" && SA.aggregateActivity([]).length === 0);

// Lång historik -> veckobuckets
const many = [];
for (let d = 0; d < 100; d++)
  many.push(card(new Date(Date.UTC(2026, 8, 1 + d, 12)).toISOString(), 100));
const weeks = SA.aggregateActivity(many);
check("100 dagar -> veckor", weeks.length >= 14 && weeks.length <= 15 && weeks[0].weekly === true);
check("veckosumma bevarad", weeks.reduce((s,b)=>s+b.count,0) === 100);

console.log(fails ? `${fails} FAIL` : "test_sold_activity OK");
process.exit(fails ? 1 : 0);
