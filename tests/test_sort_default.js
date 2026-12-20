// Tradera-listan ordnas efter den som går ut först (Robin
// 2026-12-20): standardvalet i sorteringsmenyn är "Slutar snart"
// på Tradera och Mix. Fyndsorteringen finns kvar som val.
// Vinted har fast pris utan sluttid och behåller fynd som standard.
const fs = require("fs"), assert = require("assert");
const read = f => fs.readFileSync(f, "utf8");
for (const [file, label] of [["index.html", "Datum/tid: slutar snart"],
                             ["mix.html", "Datum/tid: slutar snart (Tradera först)"]]) {
  const html = read(file);
  const sel = html.match(/<select id="sort"[^>]*>([\s\S]*?)<\/select>/)[1];
  const first = sel.match(/<option value="(\w+)"( selected)?>([^<]+)<\/option>/);
  assert.strictEqual(first[1], "end", file + ": första sorteringsvalet är end");
  assert.strictEqual(first[2], " selected", file + ": end är standardvalt");
  assert.strictEqual(first[3], label, file + ": etikett");
  assert(sel.includes('<option value="deal">Fynd: störst underpris</option>'),
    file + ": fyndsortering kvar som val, ej standard");
  assert(html.includes("assets/app.js?v=20261220sortikon"),
    file + ": cache-bust");
}
// Vinted oförändrad: fynd standard (ingen sluttid på fastpris).
assert(read("vinted.html").includes(
  '<option value="deal" selected>Fynd: störst underpris</option>'));
// Sorteringen i sig: end = närmast sluttid först, och huvudvyn
// använder menyvalet.
const app = read("assets/app.js");
assert(app.includes("end:(a,b)=>endTime(a)-endTime(b)"));
assert(app.includes(': view === "all" ? (by[sort]||by.end)'));
assert(read("sw.js").includes("pokescalpergang-v152"));
console.log("test_sort_default OK");
