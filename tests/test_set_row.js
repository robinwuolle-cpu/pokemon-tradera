// Set synligt på annonser + lista med passande set vid korrigering
// (Robin 2026-12-20, Shining Celebi 106/105 utan set i flaggan).
const C = require("../assets/corrections.js");
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};

// Setlistan: exakt namn+nummer först, samma kort i andra set
// efter, PriceCharting-status per set.
const rows = [
  ["30th-c|24", ["Shining Celebi","30th Classic Collection","024/30",908146]],
  ["neo4|106", ["Shining Celebi","Neo Destiny","106/105",274758]],
  ["smp|sm79", ["Shining Celebi","SM Black Star Promos","SM79/248",311414]],
  ["base1|4", ["Charizard","Base Set","4/102",123]],
  ["neo4|107", ["Shining Mewtwo","Neo Destiny","107/105",124]],
];
const flag = {matchName:"Shining Celebi", matchLabel:"106/105",
              title:"Pokemon Shining Celebi 106/105"};
const hits = C.setCandidates(rows, flag, {"30th-c|24":[16,72,165]});
check("tre passande set", hits.length === 3, hits.map(h=>h.setName));
check("Neo Destiny exakt först", hits[0].setName === "Neo Destiny" &&
      hits[0].label === "106/105");
check("andra set med samma kort listas",
  hits.some(h=>h.setName==="30th Classic Collection") &&
  hits.some(h=>h.setName==="SM Black Star Promos"));
check("PriceCharting-status per set",
  hits.find(h=>h.setName==="30th Classic Collection").pc === true &&
  hits[0].pc === false);
check("annat kort ej med", !hits.some(h=>h.name==="Charizard"));

// Admin-korrigeringen öppnar direkt i setlistan.
const corr = read("assets/corrections.js");
check("picker listar passande set direkt",
  corr.includes("Lägg till set — set som passar") &&
  corr.includes("PriceCharting: ") && corr.includes("pris hämtas"));

// Setrad på annonserna: Tradera/Mix (app.js) + Vinted, direkt
// synlig (inte under Visa mer), saknat set går att lägga till.
for (const f of ["assets/app.js","assets/vinted.js"]) {
  const src = read(f);
  check(f+" setrad", src.includes('class="small set-row set-switch"') && src.includes("byt set"));
  check(f+" saknat set-knapp", src.includes("Set: saknas") && src.includes("tryck för att lägga till set"));
  check(f+" setlista i manuell matchning",
    src.includes("Lägg till set / välj rätt kort — set som passar, exakt först"));
  check(f+" samma kort i andra set listas", src.includes("nameCandidates(cm.name"));
}
check("setrad efter säljarraden app",
  read("assets/app.js").indexOf("${sellerRow}\n        ${setRow}") >= 0);
check("setrad efter säljarraden vinted",
  read("assets/vinted.js").indexOf("${sellerRow}\n          ${setRow}") >= 0);
// Annonsprofilen klonar kortet, så setraden följer med där.
check("profil klonar kortet", read("assets/listing-profile.js").includes("clone"));

// Adminflaggan visar set / att set saknas.
check("flagga visar set", read("assets/members.js").includes(
  "Set: saknas — Korrigera direkt listar set som passar"));

// Cache-bust + SW.
for (const f of ["index.html","vinted.html","mix.html"])
  check(f+" bust", read(f).includes("assets/listing-profile.js?v=20261221profilstjarna"));
check("SW v168", read("sw.js").includes("pokescalpergang-v168"));

console.log(fails ? fails + " FAIL" : "test_set_row OK");
process.exit(fails ? 1 : 0);
