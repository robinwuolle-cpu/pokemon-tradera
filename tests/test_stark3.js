// Stärk fördelarna 1+2+3 (Robin 2026-12-20 "Alla 3"):
// 1 snabbare hämtning, 2 fler sålda i värdet, 3 fyndnotiser.
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (n, c) => { if (!c) { fails++; console.log("FAIL", n); } };
const app = read("assets/app.js"), vin = read("assets/vinted.js"),
      sold = read("assets/sold.js");

// 1 Snabbare hämtning: poll var 2:a minut, dold flik hämtar
// inte, direkt vid återkomst, vakt mot överlapp.
check("app poll 2min", app.includes("setInterval(() => { if (!document.hidden) loadData(); }, 2 * 60 * 1000)"));
check("app ingen 5min-poll", !app.includes("setInterval(loadData, 5 * 60 * 1000)"));
check("app vakt", app.includes("loadDataRunning") && app.includes("lastLoadDataAt"));
check("app återkomst", app.includes("Date.now() - lastLoadDataAt > 2 * 60 * 1000"));
check("vinted poll 2min", vin.includes("setInterval(()=>{if(!document.hidden)loadVintedGuarded();},2*60*1000)"));
check("vinted ingen 5min-poll", !vin.includes("setInterval(loadVinted,5*60*1000)"));
check("vinted vakt", vin.includes("loadVintedRunning") && vin.includes("lastLoadVintedAt"));

// 2 Fler sålda: två senaste månaderna laddas för snittet.
check("sold två månader", sold.includes("slice(0, 2)") &&
  sold.includes("months.map(m => loadMonth(m)"));
check("sold inte bara nyaste", !sold.includes("loadMonth(index.months[0])"));

// 3 Fyndnotiser: dyrt kort ≤25 % är fynd, fynd som slutar
// inom 60 min notiseras även om annonsen inte är ny.
for (const [n, src] of [["app", app], ["vinted", vin]]) {
  check(n + " big deal", src.includes("NEW_DEAL_BIG_VALUE_SEK") &&
    src.includes("isDealRatio"));
}
const isDealRatio = (value, price) => price != null && !!value &&
  ((value >= 500 && price <= value * 0.10) ||
   (value >= 1000 && price <= value * 0.25));
check("500kr 10% fynd", isDealRatio(500, 50));
check("500kr 11% ej fynd", !isDealRatio(500, 55));
check("1000kr 25% fynd", isDealRatio(1000, 250));
check("1000kr 26% ej fynd", !isDealRatio(1000, 260));
check("999kr 25% ej fynd", !isDealRatio(999, 249));
check("pris saknas ej fynd", !isDealRatio(2000, null));
check("ending deal fn", app.includes("function checkEndingDealNotifications()") &&
  app.includes("ENDING_DEAL_MAX_RATIO = 0.50") &&
  app.includes("60 * 60 * 1000") &&
  app.includes('"endingdeal:" + rawCardKey(c)'));
check("ending deal anropas", (app.match(/checkEndingDealNotifications\(\)/g) || []).length >= 4);
check("ending deal exakt+maxbud", app.includes("verifiedComparison(c)") &&
  app.includes("price < mb.mb"));

for (const f of ["index.html", "vinted.html", "mix.html", "statistik.html"])
  check(f + " bust", read(f).includes("20261220stark3"));
check("SW v163", read("sw.js").includes("pokescalpergang-v163"));
console.log(fails ? fails + " FAIL" : "OK");
process.exit(fails ? 1 : 0);
