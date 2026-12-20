// Sorteringsikon under sökfältet (Robin 2026-12-20): sliders-ikon
// i området under sökraden, tryck öppnar ordningar — datum/tid,
// pris, maxbud, potentiell vinst, värde m.m. Ikon och ☰-menyns
// #sort styr samma sortering på Tradera/Vinted/Mix.
const fs = require("fs"), assert = require("assert");
const read = f => fs.readFileSync(f, "utf8");

const traderaValues = ["end", "endDesc", "priceAsc", "priceDesc",
  "maxBidDesc", "maxBidAsc", "profit", "profitAsc", "valueDesc",
  "valueAsc", "bidsDesc", "deal", "seller"];
for (const file of ["index.html", "mix.html"]) {
  const html = read(file);
  const sel = html.match(/<select id="sort"[^>]*>([\s\S]*?)<\/select>/)[1];
  for (const v of traderaValues)
    assert(sel.includes(`<option value="${v}"`), file + ": sortval " + v);
  assert(sel.includes("Datum/tid: slutar snart"), file + ": datum/tid-etikett");
  assert(sel.includes("Maxbud: högst först"), file + ": maxbud-etikett");
  assert(sel.includes("Potentiell vinst: högst först"),
    file + ": vinst-etikett");
  assert(html.includes("assets/sort-bar.js?v=20261220sortikon"),
    file + ": sort-bar laddas");
  assert(html.includes("assets/app.js?v=20261220sortikon"),
    file + ": app cache-bust");
  assert(html.includes("assets/style.css?v=20261220sortbredd"),
    file + ": style cache-bust");
}
// Vinted: fast pris utan sluttid — ingen datum/tid, maxpris i stället.
const vinted = read("vinted.html");
const vsel = vinted.match(/<select id="sort"[^>]*>([\s\S]*?)<\/select>/)[1];
for (const v of ["deal", "priceAsc", "priceDesc", "maxBidDesc",
                 "maxBidAsc", "profit", "profitAsc", "valueDesc",
                 "valueAsc", "seller"])
  assert(vsel.includes(`<option value="${v}"`), "vinted: sortval " + v);
assert(!vsel.includes('value="end"'), "vinted: ingen sluttidssortering");
assert(vsel.includes("Maxpris: högst först"), "vinted: maxpris-etikett");
assert(vinted.includes("assets/sort-bar.js?v=20261220sortikon"));
assert(vinted.includes("assets/vinted.js?v=20261220sortikon"));

// Ikonen: under sökformuläret, alternativ ur #sort, val skriver
// till #sort med input/change och släcker kryssrutor som vinner.
const bar = read("assets/sort-bar.js");
assert(bar.includes('nav.querySelector(".poke-search-form")'));
assert(bar.includes("form.after(bar)"), "under sökfältet");
assert(bar.includes("sort-bar-icon"), "sliders-ikon");
assert(bar.includes("for (const opt of sort.options)"),
  "alternativen läses ur menyns sortval");
assert(bar.includes('sort.dispatchEvent(new Event("input"'));
assert(bar.includes("box.checked = false"),
  "vinst-först/snabbköp släcks vid val");
assert(bar.includes('"Sortera: " + currentLabel()'),
  "aktuell sortering syns på ikonen");

// Jämförarna: samma siffror som kortet skriver ut, utan siffra sist.
const app = read("assets/app.js");
for (const key of ["endDesc:", "maxBidDesc:", "maxBidAsc:",
                   "valueDesc:", "valueAsc:", "bidsDesc:",
                   "by.profitAsc"])
  assert(app.includes(key), "app.js jämföraren " + key);
assert(app.includes("displayNumbers(b)?.mb"),
  "maxbudssortering på utskrivet maxbud");
assert(app.includes("displayNumbers(b)?.value"),
  "värdesortering på utskrivet värde");
assert(app.includes(': view === "all" ? (by[sort]||by.end)'));
const vjs = read("assets/vinted.js");
for (const key of ["maxBidDesc:", "maxBidAsc:", "valueDesc:",
                   "valueAsc:", "by.profitAsc", "displayMaxSek",
                   "displayValueSek"])
  assert(vjs.includes(key), "vinted.js jämföraren " + key);

const css = read("assets/style.css");
assert(css.includes(".sort-bar{"), "sort-bar CSS");
// Hela bredden som sökraden (Robin 2026-12-20 20:01).
assert(css.includes(".sort-bar-btn{display:flex;width:100%"),
  "sorteringsraden hela bredden");
assert(css.includes(".sort-bar-chevron{margin-left:auto"),
  "chevronen till höger");
assert(!css.includes(".sort-bar-btn{display:inline-flex"),
  "inte längre inline-knapp");
assert(css.includes(".sort-bar-panel[hidden]{display:none}"));
assert(read("sw.js").includes("pokescalpergang-v152"));
assert(read("sw.js").includes('"assets/sort-bar.js"'),
  "sort-bar i SW-skalet");
console.log("test_sort_bar OK");
