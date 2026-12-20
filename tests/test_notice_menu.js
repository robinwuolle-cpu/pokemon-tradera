// Notismeny 🔔 högst upp (Robin 2026-12-20): alla notiser i
// dropdown i toppmenyn, historik + oläst-siffra, länkar kvar.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

const menu = read("assets/notice-menu.js");
check("🔔-knapp i toppmenyn", menu.includes('btn.className = "notice-btn"') &&
  menu.includes("market-tabs-inner"));
check("dropdown-panel", menu.includes('panel.id = "noticePanel"') &&
  menu.includes("aria-expanded"));
check("historik i localStorage, tak 50",
  menu.includes("pokemon-notice-history-v1") && menu.includes("MAX = 50"));
check("oläst-siffra + läsmarkering",
  menu.includes("noticeUnread") && menu.includes("pokemon-notice-read-v1"));
check("bara https-länkar", menu.includes('/^https:\\/\\//'));
check("Till annonsen-länk", menu.includes('"Till annonsen ↗"'));
check("stängs med Escape/utanför-klick",
  menu.includes('"Escape"') && menu.includes('document.addEventListener("click"'));
check("Rensa-knapp", menu.includes("noticeClear"));
check("tomläge", menu.includes("Inga notifikationer än"));

for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " showNotice går till dropdownen",
    src.includes("window.PokeNotices.add(title, body, url, links)") ||
    src.includes("window.PokeNotices.add(title,body,url,links)"));
  check(f + " favoritnotis via showNotice",
    src.includes("Ny favoritannons"));
}
for (const f of ["index.html", "vinted.html", "mix.html"]) {
  const src = read(f);
  check(f + " laddar notice-menu.js", src.includes("assets/notice-menu.js?v="));
  check(f + " cache-bust notismeny", src.includes("20261220notismeny"));
}
check("SW v122", read("sw.js").includes("pokescalpergang-v122"));
check("CSS dropdown", read("assets/style.css").includes(".notice-panel{position:fixed"));
console.log(fails ? `${fails} FAIL` : "notice-menu OK");
process.exit(fails ? 1 : 0);
