// Klickbara kategorier i ☰-menyn uppe till höger (Robin 2026-12-20):
// 📂 Visa / 🔎 Filter / ↕️ Sortering / 🔔 Notiser & bevakning /
// ⚙️ Inställningar — alla stängda när menyn öppnas, tryck fäller ut.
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
check("fem kategorier med rubriker",
  menu.includes('"📂 Visa"') && menu.includes('"🔎 Filter"') &&
  menu.includes('"↕️ Sortering"') &&
  menu.includes('"🔔 Notiser & bevakning"') &&
  menu.includes('"⚙️ Inställningar"'));
check("filterkryssrutorna i Filter, sortering för sig",
  menu.includes('"onlyMatched"') && menu.includes('"hideOwned"') &&
  menu.includes('"hideOverMaxbid"') && menu.includes('"quickBuy"') &&
  menu.includes('"dupCheapest"') &&
  /"sortering", "↕️ Sortering", \["sort", "profitFirst"\]/.test(menu));
check("notis/bevakning i egen kategori, inte filter/inställningar",
  /"notiser", "🔔 Notiser & bevakning",\s*\["newDealNotify", "alarmBtn", "setWatchBtn", "shareWatchBtn"\]/
    .test(menu));
check("okänt hamnar i Inställningar (inget försvinner)",
  menu.includes(': "installningar"'));
check("kategorierna är knappar, stängda från början",
  menu.includes('h.className = "menu-section-head"') &&
  menu.includes('h.setAttribute("aria-expanded", "false")') &&
  menu.includes("body.hidden = true") &&
  menu.includes("closeAllSections(); refreshCounts();"));
check("tryck fäller ut/stänger kategorin",
  menu.includes('h.addEventListener("click", () => setSectionOpen(key, body.hidden))'));
check("aktiv-räknare på stängd kategori",
  menu.includes("menu-section-count") && menu.includes("refreshCounts"));
check("tom kategori tas bort", menu.includes("sec.remove()"));
const css = read("assets/style.css");
check("CSS för klickbara kategorier + dold kropp",
  css.includes(".menu-section-head{") &&
  css.includes(".menu-section-body[hidden]{display:none}") &&
  css.includes(".menu-section.open .menu-section-chevron"));
for (const f of ["index.html", "vinted.html", "mix.html"])
  check(f + " cache-bust kategorier",
    read(f).includes("menu-panel.js?v=20261220kategorier") &&
    read(f).includes("style.css?v=20261220sammanfogad"));
check("SW v130", read("sw.js").includes("pokescalpergang-v130"));
console.log(fails ? `\n${fails} FAIL` : "\nmenu-settings OK");
process.exit(fails ? 1 : 0);
