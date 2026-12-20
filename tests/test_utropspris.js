// 0 bud: priset är utropspriset, inte ett bud (Robin
// 2026-12-20: "Om det är 0 bud och står nuvarande pris. Kan
// man då istället skriva utrops pris"). Etiketten på kortet
// (Tradera/Mix + annonsprofilen som klonar kortet) och i
// realtidsuppdateringen säger Utropspris (0 bud); med bud
// kvarstår Nuvarande bud, avslutad med bud Slutpris.
const fs = require("fs"), assert = require("assert");
const read = f => fs.readFileSync(f, "utf8");
const app = read("assets/app.js");
// Kortets snabbläsning.
assert(app.includes(
  ': nowBids === 0 ? "Utropspris" : "Nuvarande bud"'),
  "kort: 0 bud = Utropspris");
assert(app.includes(
  'final != null ? "Slutpris" : nowBids === 0 ? "Utropspris"'),
  "kort: avslutad utan slutpris och 0 bud = Utropspris");
assert(app.includes('"utropspriset under maxbudet ✓"') &&
       app.includes('"utropspriset redan över ✕"'),
  "kort: maxbudsnoten säger utropspriset vid 0 bud");
// Realtidsuppdateringen följer samma regel, och avslutad
// utan bud blir aldrig Slutpris.
assert(app.includes(
  '(live.isEnded || isEndedCard(c)) && c.bidCount ? "Slutpris"'),
  "live: Slutpris bara med bud");
assert(app.includes(
  ': c.bidCount === 0 ? "Utropspris" : "Nuvarande bud")'),
  "live: 0 bud = Utropspris");
// Cache-bust på sidorna som laddar app.js.
for (const f of ["index.html", "mix.html"])
  assert(read(f).includes("assets/app.js?v=20261220utropspris"),
    f + ": cache-bust");
console.log("test_utropspris OK");
