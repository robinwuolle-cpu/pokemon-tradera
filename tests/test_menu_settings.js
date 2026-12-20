// Inställningskategori i ☰-menyn uppe till höger (Robin 2026-12-20):
// 📂 Visa / 🔎 Filter & sortering / ⚙️ Inställningar.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond) => {
  console.log((cond ? "OK  " : "FAIL"), name);
  if (!cond) fails++;
};
const menu = read("assets/menu-panel.js");
check("tre kategorier med rubriker",
  menu.includes('"📂 Visa"') && menu.includes('"🔎 Filter & sortering"') &&
  menu.includes('"⚙️ Inställningar"'));
check("filter-id:n hamnar i Filter, resten i Inställningar",
  menu.includes('"onlyMatched"') && menu.includes('"hideOwned"') &&
  menu.includes("FILTER_IDS.includes(id)") &&
  menu.includes(': "installningar"'));
check("notis-kryssrutan är inställning, inte filter",
  !menu.includes('"newDealNotify"'));
check("tom kategori tas bort", menu.includes("sec.remove()"));
check("CSS för kategorier", read("assets/style.css").includes(".menu-section-head"));
for (const f of ["index.html", "vinted.html", "mix.html"])
  check(f + " cache-bust inställningar",
    read(f).includes("menu-panel.js?v=20261220installningar") &&
    read(f).includes("style.css?v=20261220installningar"));
check("SW v119", read("sw.js").includes("pokescalpergang-v119"));
console.log(fails ? `\n${fails} FAIL` : "\nmenu-settings OK");
process.exit(fails ? 1 : 0);
