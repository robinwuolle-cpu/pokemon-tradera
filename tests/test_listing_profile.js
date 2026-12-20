// Annonsprofil i appen först (Robin 2026-12-20): rubrik/bild/
// Till annonsen öppnar profilen (bild/priser/börstabell), därifrån
// stor Till annonsen-knapp. Tradera/Vinted/Mix.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond) => {
  console.log((cond ? "OK  " : "FAIL"), name);
  if (!cond) fails++;
};
const prof = read("assets/listing-profile.js");
check("fångar tryck före länk/galleri",
  prof.includes('addEventListener("click"') && prof.includes("}, true)"));
check("bara annonslänkar/bild hijackas",
  prof.includes("tradera\\.com") && prof.includes(".imgwrap img"));
check("pilar/följer/rättning rörs inte",
  prof.includes("[data-gallery-prev]") && prof.includes(".mark-star") &&
  prof.includes("[data-manual]"));
check("profilen klonar kortet med detaljer öppna",
  prof.includes("cloneNode(true)") &&
  prof.includes('removeAttribute("hidden")'));
check("börstabell via SoldArchive.tableHtml",
  prof.includes("SoldArchive.tableHtml") &&
  prof.includes("rowsFor(cand)"));
check("Till annonsen-knapp i profilen",
  prof.includes("data-profile-go") && prof.includes("profile-go"));
check("stängs med ✕/Escape/bakåt",
  prof.includes("listing-profile-close") &&
  prof.includes('"Escape"') && prof.includes("popstate"));
for (const f of ["index.html", "vinted.html", "mix.html"])
  check(f + " laddar listing-profile",
    read(f).includes("assets/listing-profile.js?v=20261220skickprofil"));
for (const f of ["assets/app.js", "assets/vinted.js"])
  check(f + " sätter sold-attribut vid exakt matchning",
    read(f).includes("data-sold-id") && read(f).includes("soldExact"));
check("SW v131 + profil i skalet",
  read("sw.js").includes("pokescalpergang-v131") &&
  read("sw.js").includes("assets/listing-profile.js"));
check("rubriken står före bildomslaget",
  prof.includes("wrap.before(heading)") && prof.includes("old.remove()"));
check("bildnavigation stannar under samma wrapper",
  prof.includes("controls.append(prev, count, next)") && prof.includes("wrap.append(controls)"));
check("helbild och flexlayout",
  read("assets/style.css").includes("object-fit:contain") &&
  read("assets/style.css").includes(".listing-profile .profile-gallery-controls .gallery-arrow{position:static"));
check("delning och kopieringsreserv",
  prof.includes("navigator.share({title, url})") &&
  prof.includes("navigator.clipboard.writeText(url)") &&
  prof.includes('error?.name === "AbortError"') &&
  prof.includes("copy.select()"));

// Skick bara i profilen, badge på alla sidor (Robin 2026-12-20)
check("skickväljare byggs i profilen",
  prof.includes("data-profile-condition") &&
  prof.includes("Bedöm skick") &&
  prof.includes("window.PokeCondition.setByKey"));
check("profilen tar inte bort skickväljaren",
  !prof.includes('querySelector(".condition-picker")?.remove()'));
for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " har ingen skickväljare på kortet",
    !src.includes("condition-picker"));
  check(f + " visar bedömt skick som badge + dataset",
    src.includes("badge condition condition-") &&
    src.includes("data-condition-value") &&
    src.includes("data-condition-eligible"));
  check(f + " exponerar PokeCondition-bryggan",
    src.includes("window.PokeCondition") && src.includes("setByKey"));
}
check("skickprofil-cache-bust på alla sidor",
  ["index.html","vinted.html","mix.html"].every(f =>
    read(f).includes("assets/listing-profile.js?v=20261220skickprofil")));
console.log(fails ? `\n${fails} FAIL` : "\nlisting-profile OK");
process.exit(fails ? 1 : 0);
