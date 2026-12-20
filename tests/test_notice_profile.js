// Notislänkar öppnar annonsprofilen först (Robin 2026-12-20):
// dropdown/fallback/kortsök utanför kortet, mobilnotisens
// djup-länk #annons=<url> (SW + Android-brygga + bakgrundsjobb).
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
check("annonslänk utanför kort fångas",
  prof.includes('!outside.closest("article.card")') &&
  prof.includes("isListingItem(outside.href)"));
check("bara item/items-länkar, ej säljare/sök",
  prof.includes("/^\\/(item|items)\\/\\d+/"));
check("profil via datauppslag, panel stängs",
  prof.includes("PokeListingCardByUrl") &&
  prof.includes('getElementById("noticePanel")'));
check("andra fliken via djup-länk",
  prof.includes("deepLink(outside.href)") &&
  prof.includes("#annons="));
check("djup-länk öppnas vid data-ready, fallback direkt",
  prof.includes('"poke-data-ready"') &&
  prof.includes("if (!opened && final) location.href = url"));
for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " cardHtml utbruten + uppslag per URL",
    src.includes("function cardHtml(c") &&
    src.includes("window.PokeListingCardByUrl"));
}
check("SW-notisklick till profilen",
  read("sw.js").includes("#annons=") &&
  read("sw.js").includes("pokescalpergang-v119"));
check("Android-bryggan till profilen (befintlig APK)",
  read("assets/android-bridge.js").includes("#annons="));
check("bakgrundsjobbet till profilen (ny APK)",
  read("android/app/src/main/java/se/pokescalpergang/app/PollJobService.java")
    .includes("profileUrl(n.url)"));
for (const f of ["index.html", "vinted.html", "mix.html"])
  check(f + " cache-bust notisprofil",
    read(f).includes("listing-profile.js?v=20261220notisprofil") &&
    read(f).includes("android-bridge.js?v=20261220notisprofil"));
console.log(fails ? `\n${fails} FAIL` : "\nnotice-profile OK");
process.exit(fails ? 1 : 0);
