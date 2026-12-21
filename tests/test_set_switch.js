// Setbyte på plats (Robin 2026-12-20): tryck på setraden listar
// bara registrerade set där namn + tryckt nummer stämmer, inget
// fritt val, och admin ser vem som bytt.
const fs = require("fs");
const assert = require("assert");
const read = p => fs.readFileSync(__dirname + "/../" + p, "utf8");
const app = read("assets/app.js"), vinted = read("assets/vinted.js");
const corr = read("assets/corrections.js"), members = read("assets/members.js");
const profile = read("assets/listing-profile.js");

for (const [name, src] of [["app", app], ["vinted", vinted]]) {
  assert(src.includes('data-set-switch="1"'), name + ": setraden är knapp");
  assert(src.includes("byt set ▾"), name + ": byt set-text");
  assert(src.includes("function setSwitchCandidates"), name + ": kandidater");
  // Namn OCH nummer måste stämma; Classic på tryckt nummer.
  assert(src.includes("normText(n) !== name") ||
         src.includes("normText(n)!==name"), name + ": namnkoll");
  assert(src.includes("classicPrintedNum"), name + ": classic tryckt nummer");
  // Inget fritt val i setbytesläget.
  assert(src.includes("Setbyte tillåter bara set där namn och nummer stämmer"),
         name + ": fritt val spärrat");
  // Från → till + vem (byName/byUid i publish) för adminspårning.
  assert(src.includes("setbyte: "), name + ": från→till sparas");
  assert(src.includes("admin ser vem"), name + ": admintext i prompten");
}
// Profilen: setraden tas inte bort, klick går till originalet.
assert(profile.includes("[data-manual]:not([data-set-switch])"),
       "profilen behåller setraden");
assert(profile.includes('querySelectorAll("[data-set-switch]")'),
       "profilen kopplar setbyte");
// Adminpanelen: vem har bytt, med UID och status.
assert(corr.includes("allCorrections:"), "allCorrections finns");
assert(members.includes("Rättningar &amp; setbyten — vem har bytt"),
       "adminlista finns");
assert(members.includes("bytt av "), "admin ser vem");
assert(members.includes("r.byUid"), "admin ser UID");

// allCorrections sorterar nyast först och behåller vem/input.
const C = require("../assets/corrections.js");
C._setForTest([
  {source:"vinted", itemId:"1", title:"Misty 18/132", name:"Misty",
   label:"018/30", setName:"30th Classic Collection",
   input:"setbyte: Gym Heroes 18/132 → 30th Classic Collection 018/30",
   byUid:"u1", byName:"Robin", approvals:[], ts:{toMillis:()=>2000}},
  {source:"tradera", itemId:"2", title:"Charizard 4/102", name:"Charizard",
   label:"4/130", setName:"Base Set 2", input:"setbyte: Base Set 4/102 → Base Set 2 4/130",
   byUid:"u2", byName:"Anna", approvals:[], ts:{toMillis:()=>1000}},
], "u1", "owner", []);
// Direkt utan acceptans (Robin 2026-12-21) + prompttexten säger det.
assert.strictEqual(C.isGreen({input:"setbyte: A 1/1 → B 1/1", approvals:[]}), true,
  "setbyte grön direkt");
for (const [name, src] of [["app", app], ["vinted", vinted]]) {
  assert(src.includes("gäller direkt för alla — ingen acceptans behövs"),
    name + ": direkt-text i prompten");
  assert(!src.includes("blir grönt när premium+ accepterar"),
    name + ": ingen premium-acceptanstext kvar");
}
const rows = C.allCorrections();
assert.strictEqual(rows.length, 2);
assert.strictEqual(rows[0].byName, "Robin", "nyast först");
assert(rows[0].input.startsWith("setbyte: Gym Heroes"), "från→till kvar");
console.log("test_set_switch OK");
