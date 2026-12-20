// Robin 2026-12-20 (Oinkologne ex 234/198: utropspris 20 kr,
// värde 15 kr, maxbud −11 kr, "Potentiell vinst 4 kr"):
// "Gör det tydligare då att det är en potentiell förlust på
// kr /%". Utfallsboxen räknas nu på nuvarande pris + frakt,
// inte vid maxbudet, och heter Potentiell förlust med kr och
// % (på totala kostnaden, samma bas som 35 %-definitionen)
// när utfallet är negativt. Tradera/Vinted/Mix/profil/realtid.
const fs = require("fs"), assert = require("assert");
const app = fs.readFileSync("assets/app.js", "utf8");
const vin = fs.readFileSync("assets/vinted.js", "utf8");

// Robins exempel: värde 15, utrop 20, frakt 22 (maxbud
// 15/1,35−22 = −11) => förlust 15−42 = −27 kr, −27/42 = −64 %.
const outcome = (value, price, ship) => {
  const cost = price + ship, amount = Math.round(value - cost);
  return {amount, pct: Math.round(amount / cost * 100)};
};
assert.deepStrictEqual(outcome(15, 20, 22), {amount: -27, pct: -64});
// Vid maxbudet är utfallet exakt +35 % (definitionen håller).
assert.deepStrictEqual(outcome(1000, 691, 49), {amount: 260, pct: 35});
// Under maxbudet större vinst, över värdet förlust.
assert(outcome(1000, 500, 49).amount === 451);
assert(outcome(1000, 1200, 49).amount === -249);

// app.js (Tradera/Mix, annonsprofilen klonar kortet)
assert(app.includes("function outcomeAtPrice(value, price, ship)"));
assert(app.includes('"Potentiell förlust"'));
assert(app.includes("outcomePctText(outcome)"));
assert(app.includes("vid ${isEnded && final != null ? \"slutpris\""));
assert(app.includes('"Förlust mot värde"'));
assert(!app.includes("vid maxbud — frakten äter marginalen"));
// potentialProfitSek = utfallet vid nuvarande pris (sortering
// + säljarpanel stämmer med boxen), inte vid maxbudet.
assert(app.includes("const o = outcomeAtPrice(disp.value, price,"));
assert(!app.includes("eff - info.mb - ship"));
// Realtidsbud uppdaterar utfallsboxen på plats.
assert(app.includes('el.querySelector("[data-live-outcome]")'));
assert(app.includes("data-live-outcome-amount"));
// Säljarpanelens total är också utfall vid nuvarande bud.
assert(app.includes("outcomeAtPrice(value, bids, oneShip || 0)"));

// vinted.js likadant, före frakt
assert(vin.includes("const outcomeAtPrice=(value,price)=>"));
assert(vin.includes('"Potentiell förlust":"Potentiell vinst"'));
assert(vin.includes("outcomePctText(outcome)"));
assert(vin.includes("outcomeAtPrice(value,prices)"));

// Cache-bust + SW
for (const f of ["index.html", "mix.html"])
  assert(fs.readFileSync(f, "utf8").includes("assets/app.js?v=20261220forlust"), f);
assert(fs.readFileSync("vinted.html", "utf8").includes("assets/vinted.js?v=20261220forlust"));
assert(fs.readFileSync("sw.js", "utf8").includes("pokescalpergang-v146"));
console.log("test_potential_loss ok");
