// Robin 2026-12-20: kort som går ut medan annonslistan är öppen
// försvann i realtid och listan hoppade. De ska ligga kvar på sin
// plats, nedtonade + märkta Avslutad, tills vy/filter/sortering
// byts eller sidan laddas om.
const fs = require("fs"), assert = require("assert");
const app = fs.readFileSync("assets/app.js", "utf8");
const css = fs.readFileSync("assets/style.css", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
assert(app.includes("const endedKept = new Map()"), "endedKept saknas");
assert(app.includes("function keptEnded(c)"), "keptEnded saknas");
// Tickern ritar inte längre om listan vid sluttid
const ticker = app.slice(app.indexOf("let tick = 0;"));
assert(!ticker.slice(0, 2000).includes("render(); return;"),
  "tickern ritar fortfarande om vid sluttid");
assert(ticker.includes('article.classList.add("ended-kept")'), "kortet märks inte");
assert(ticker.includes('"🏁 Avslutad"'), "Avslutad-badge saknas i tickern");
// Renderfiltret behåller kvarliggande i alla/intresserade/favoriter
assert(app.includes('(!isEndedCard(c) || keptEnded(c))'), "filtret behåller inte");
// Kopian överlever datauppdatering som tappar annonsen
assert(app.includes("for (const [k, c] of endedKept)"), "snapshot saknas i visibleCards");
// Rensas vid vy-/filter-/säljarbyte
assert((app.match(/endedKept\.clear\(\)/g) || []).length >= 4, "rensning saknas");
// Nedtoning + SW/bust
assert(css.includes(".card.ended-kept{opacity:.55}"), "nedtoning saknas");
assert(sw.includes("pokescalpergang-v153"), "SW v153 saknas");
for (const page of ["index.html", "mix.html", "vinted.html"]) {
  const html = fs.readFileSync(page, "utf8");
  assert(html.includes("style.css?v=20261220avslutadkvar"), page + " style-bust");
}
for (const page of ["index.html", "mix.html"]) {
  const html = fs.readFileSync(page, "utf8");
  assert(html.includes("app.js?v=20261220avslutadkvar"), page + " app-bust");
}
console.log("test_ended_kept ok");
