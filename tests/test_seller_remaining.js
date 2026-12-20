// Säljarvy: alla kvarvarande samlade, närmast avslut först,
// ingång även från annonsprofilen (Robin 2026-12-20).
const fs = require("fs"), assert = require("assert");
const app = fs.readFileSync("assets/app.js", "utf8");
const vin = fs.readFileSync("assets/vinted.js", "utf8");
const prof = fs.readFileSync("assets/listing-profile.js", "utf8");
for (const [name, s] of [["app", app], ["vinted", vin]]) {
  assert(s.includes("sellerRemainingPanel"), name + ": säljarpanel");
  assert(s.includes("data-clear-seller"), name + ": visa alla säljare");
  assert(s.includes("PokeFilterSeller"), name + ": profil-ingång");
  assert(/view ? = ?"all"|view="all"/.test(s), name + ": huvudvy");
  assert(s.includes("kvar · visa alla"), name + ": kvar-text på kortet");
}
// Andra filter nollställs så inget göms; ointressanta ingår.
assert(app.includes('for (const id of ["q","kind","condition"])'));
assert(app.includes('(seller || markOf(c) !== "uninterested")'));
assert(vin.includes('(seller||markOf(c)!=="uninterested")'));
// Närmast avslut först på Tradera/Mix.
assert(app.includes('$("sort").value = "end"'));
assert(app.includes('list.sort(seller && view === "all" ? by.end'));
assert(app.includes("nästa avslut om"));
// Alla kvar visas, inte bara första sidan.
assert(app.includes("shown = Math.max(PAGE, cards.filter"));
assert(vin.includes("shown=Math.max(PAGE,cards.filter"));
// Profilen: säljaren är klickbar, inte död text.
assert(prof.includes("Visa alla säljarens kvarvarande annonser"));
assert(prof.includes("window.PokeFilterSeller(key)"));
assert(!prof.includes('span.textContent = el.textContent;\n      el.replaceWith(span);\n    });\n    const profileHeading'));
// Uträkningar per kort (Robin 2026-12-20): kvarvarande räknas
// live utan avslutade (inte serverns sellerCount), totalsummorna
// redovisar varje kort och visas även vid <2 exakt matchade,
// säljare vald i menyn ger samma säljarvy som namntryck.
for (const [name, src] of [["app", app], ["vinted", vin]]) {
  assert(src.includes("sellerRemainingCount"), name + ": live kvarvarande");
  assert(src.includes("Räknat per kort som på startsidan"),
    name + ": per-kort-redovisning");
  assert(src.includes("utan exakt värde räknas inte i pengar"),
    name + ": ej medräknade redovisas");
  assert(src.includes("egna max") || src.includes("egna maxpris"),
    name + ": summa av kortens egna maxbud/maxpris");
  assert(/combined(Shipping)?Panel\(list, ?name, ?true\)/.test(src),
    name + ": totalpanel även vid <2 exakt");
  assert(src.includes('$("seller").addEventListener("input"'),
    name + ": menyval ger säljarvy");
}
assert(!app.includes("${c.sellerCount} kvar"),
  "app: stale sellerCount visas inte som kvar");
assert(!vin.includes("${c.sellerCount} kvar"),
  "vinted: stale sellerCount visas inte som kvar");
console.log("test_seller_remaining OK");
