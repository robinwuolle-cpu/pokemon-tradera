// Länkar på fyndnotifikationerna (Robin 2026-12-19): notisen i
// sidan ska gå direkt till annonsen, precis som mobilnotisen, och
// sammanfattningen "Fler nya fynd" ska länka varje extra fynd.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

for (const [file, urlExpr] of [["assets/app.js", "listingUrl(c)"],
                               ["assets/vinted.js", "c.url"]]) {
  const src = read(file);
  check(file + " showNotice tar url+links",
        /function showNotice\(title, ?body, ?url, ?links\)/.test(src));
  check(file + " Till annonsen-länk i notisen",
        src.includes('"Till annonsen ↗"'));
  check(file + " bara https-länkar",
        src.includes('/^https:\\/\\//'));
  check(file + " notifyOnce skickar url till showNotice",
        /showNotice\(title, ?body, ?url\)/.test(src));
  check(file + " fyndsammanfattningen länkar extra fynd",
        src.includes("hits.slice(5,") && src.includes(urlExpr));
}
console.log(fails ? `${fails} FAIL` : "notice-links OK");
process.exit(fails ? 1 : 0);
