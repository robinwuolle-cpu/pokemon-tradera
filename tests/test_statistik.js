// Statistik egen sida + realtidsticker (Robin 2026-12-20).
// Ingen Statistik-flik: bara grafen bredvid 🔔 är ingången.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

const sandbox = {window: {}, console, module: {exports: {}},
  fetch: () => Promise.reject(new Error("offline"))};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "assets/statistik.js"), "utf8"), sandbox);
const ST = sandbox.window.PokeStatistik;
check("statistik-funktioner finns", !!ST && typeof ST.accuracy === "function"
  && typeof ST.topSold === "function" && typeof ST.weekCompare === "function");

const verified = r => r.finalPriceSek > 0 && !r.flag;
const rec = (title, final, value, mb, extra = {}) =>
  ({title, finalPriceSek: final, normalPriceSek: value, maxBidSek: mb,
    endDate: "2026-12-19T20:00:00+01:00", url: "https://www.tradera.com/item/1",
    cardmarket: {idProduct: 1, name: "Pikachu", cardNumber: "6/12", setName: "McDonald's"},
    ...extra});
const records = [
  rec("Pikachu billig", 100, 200, 120),          // under maxbud
  rec("Pikachu dyr", 300, 200, 120),             // över maxbud
  rec("Flaggad", 50, 200, 120, {flag: 1}),       // räknas ej
  rec("Utan maxbud", 50, 200, null),             // träffsäkerhet ej, topplista ja
];
const a = ST.accuracy(records, verified);
check("träffsäkerhet 2 rader 1 träff 50%", a.rows.length === 2 && a.hits === 1 && a.hitPct === 50);
check("snitt vs värde 0%", a.avgVsValue === 0);
check("totalt slutpris/värde", a.totalFinal === 400 && a.totalValue === 400);
const aHtml = ST.accuracyHtml(records, verified);
check("träffsäkerhet-panel", aHtml.includes("Träffsäkerhet") && aHtml.includes("50%"));
check("tom träffsäkerhet ärlig", ST.accuracyHtml([], verified).includes("Inga avslutade"));

const top = ST.topSold(records, verified);
check("dyraste först 300", top.dearest[0].finalPriceSek === 300);
check("flaggad ej i dyraste", !top.dearest.some(r => r.title === "Flaggad"));
check("mest sålda Pikachu 3", top.most[0].count === 3);
const topHtml = ST.topSoldHtml(records, verified);
check("topplistor renderas", topHtml.includes("Dyraste sålda") && topHtml.includes("Mest sålda kort"));
check("mest sålda länkar tabellen", topHtml.includes(
  'href="index.html#avslutade=' + encodeURIComponent("Pikachu 6/12 McDonald's") + '"'));

const buckets = Array.from({length: 15}, (_, i) => ({
  day: `2026-12-${String(i + 1).padStart(2, "0")}`,
  count: i < 7 ? 10 : 20, sum: i < 7 ? 1000 : 3000, bids: 30, weekly: false}));
const w = ST.weekCompare(buckets, "2026-12-15");
check("7 dagar mot veckan före", w && w.last.count === 140 && w.prev.count === 70
  && w.countPct === 100 && w.sumPct === 200);
check("för kort historik ger null", ST.weekCompare(buckets.slice(0, 10), "2026-12-15") === null);
check("veckopanel", ST.weekHtml(buckets, "2026-12-15").includes("Senaste 7 dagarna"));

// Sidor/flikar: ingen Statistik-flik någonstans (Robin:
// "Ta bort den gröna statistik och ha bara grafen"),
// ticker bredvid notiserna,
// statistikpanelerna borta ur Avslutade (app.js).
for (const page of ["index.html", "vinted.html", "mix.html", "statistik.html"]) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  check(page + " ingen Statistik-flik", !html.includes(">Statistik</a>"));
  check(page + " har realtidsticker", html.includes("assets/market-ticker.js"));
}
const stat = fs.readFileSync(path.join(root, "statistik.html"), "utf8");
check("statistik.html ingen aktiv Statistik-flik", !stat.includes(">Statistik</a>"));
check("statistik.html laddar statistik.js", stat.includes("assets/statistik.js"));
const app = fs.readFileSync(path.join(root, "assets/app.js"), "utf8");
check("inga statistikpaneler kvar i Avslutade",
  !app.includes("endedStatsPanel") && !app.includes("activityPanel()")
  && !app.includes("PokeX.panel"));
check("Avslutade länkar till Statistik", app.includes('href="statistik.html"'));
check("#avslutade djup-länk med kort", app.includes("#avslutade(?:=")
  && app.includes("soldHashMatch") && app.includes("soldTablePanel"));
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
check("SW v183 + statistik i skalet", sw.includes("pokescalpergang-v183")
  && sw.includes('"statistik.html"') && sw.includes("market-ticker.js"));

// Ticker: röd/grön % + sparkline, tryck = statistik.html.
const tsandbox = {window: {}, console, module: {exports: {}}};
vm.createContext(tsandbox);
vm.runInContext(fs.readFileSync(path.join(root, "assets/market-ticker.js"), "utf8"), tsandbox);
const TK = tsandbox.window.PokeTicker;
const up = TK.tickerModel({count: 100, index: 92, recent: {change: 6.25},
  history: [{index: 90}, {index: 92}, {index: 95}]});
check("ticker trend grön +6,3", up.up && Math.abs(up.pct - 6.25) < 1e-9
  && up.label.includes("trend"));
const down = TK.tickerModel({count: 100, index: 88.4, recent: null, history: []});
check("ticker index röd -11,6", !down.up && Math.abs(down.pct + 11.6) < 1e-9);
check("ticker utan data null", TK.tickerModel({count: 0, index: null}) === null);
const svg = TK.sparklineSvg([90, 92, 95], true);
check("sparkline grön linje", svg.includes("mt-line mt-up") && svg.includes("polyline"));
check("sparkline pathLength för ritanimation", svg.includes('pathLength="1"'));
check("sparkline röd", TK.sparklineSvg([95, 90], false).includes("mt-down"));
check("sparkline en punkt tom", TK.sparklineSvg([90], true) === "");
const tickerSrc = fs.readFileSync(path.join(root, "assets/market-ticker.js"), "utf8");
check("ticker länkar statistik + bredvid bell",
  tickerSrc.includes('"statistik.html"') && tickerSrc.includes("#noticeBtn"));

// Grafuppdateringen animeras bara vid ändrad siffra.
check("ticker animerar vid ändring", tickerSrc.includes("mt-anim")
  && tickerSrc.includes("changed") && tickerSrc.includes("requestAnimationFrame"));
check("ticker respekterar reduced motion",
  tickerSrc.includes("prefers-reduced-motion"));
const styleCss = fs.readFileSync(path.join(root, "assets/style.css"), "utf8");
check("ritanimation i CSS", styleCss.includes("@keyframes mt-draw")
  && styleCss.includes("stroke-dashoffset") && styleCss.includes("@keyframes mt-pop"));


// Sålda idag-flik (Robin 2026-12-23): svensk kalenderdag,
// bara verifierade med bud i summor/lista, pending separat.
const todayRecs = [
  rec("Idag dyr", 300, 200, 120, {endDate: "2026-12-23T18:00:00+01:00", finalBidCount: 7}),
  rec("Idag billig", 100, 200, 120, {endDate: "2026-12-23T09:00:00+01:00", finalBidCount: 3}),
  rec("Igår", 999, 200, 120, {endDate: "2026-12-22T23:59:00+01:00", finalBidCount: 9}),
  rec("Idag pending", null, 200, 120, {endDate: "2026-12-23T17:00:00+01:00", finalBidCount: 2}),
  rec("Idag flaggad", 50, 200, 120, {endDate: "2026-12-23T16:00:00+01:00", finalBidCount: 2, flag: 1}),
  rec("Idag utan bud", 50, 200, 120, {endDate: "2026-12-23T15:00:00+01:00", finalBidCount: 0}),
  // 23:30 UTC = 00:30 svensk tid nästa dag — räknas till 24:e.
  rec("Efter midnatt svensk", 500, 200, 120, {endDate: "2026-12-23T23:30:00Z", finalBidCount: 4}),
];
const st = ST.soldToday(todayRecs, verified, "2026-12-23");
check("sålda idag 2 st summa 400", st.count === 2 && st.sum === 400);
check("sålda idag snitt/median/dyraste/bud", st.avg === 200 && st.median === 300
  && st.highest === 300 && st.bids === 10);
check("sålda idag pending/flaggad separat", st.pending === 1 && st.flagged === 1);
check("sålda idag nyast först", st.rows[0].title === "Idag dyr");
const stHtml = ST.soldTodayHtml(todayRecs, verified, "2026-12-23");
check("sålda idag panel", stHtml.includes("Sålda idag") && stHtml.includes("400 kr")
  && stHtml.includes("väntar ännu på slutpris") && !stHtml.includes("Igår"));
check("sålda idag tom ärlig", ST.soldTodayHtml([], verified, "2026-12-23")
  .includes("Inga verifierade sålda idag än"));
const statSrc = fs.readFileSync(path.join(root, "assets/statistik.js"), "utf8");
check("statistikflikar översikt/sålda idag", statSrc.includes('data-stat-tab="salda-idag"')
  && statSrc.includes("#salda-idag") && statSrc.includes("data-sold-today-more"));

if (fails) { console.log(fails + " FAIL"); process.exit(1); }
console.log("test_statistik OK");
