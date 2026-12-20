// Robin 2026-12-20: scrolla på Vinted, in på annons, bakåt ->
// hamnade på Tradera och fick scrolla om allt. nav-restore.js
// sparar flik/scroll/ankarkort och återställer vid återkomst.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const {decide, pageOf, MAX_AGE_MS} =
  require(path.join(root, "assets/nav-restore.js"));

const now = 1_700_000_000_000;
const pos = {scrollY: 4200, cardKey: "vinted:123", offset: 120,
  shown: 180, ts: now - 60_000};
const state = {pages: {vinted: pos},
  returning: {page: "vinted", ts: now - 60_000}};

// Appen startade om på start_url (Tradera) fast man var på Vinted.
assert.deepStrictEqual(decide(state, "index", "navigate", now),
  {action: "redirect", page: "vinted"});
// Tillbaka på rätt flik: återställ platsen.
const back = decide(state, "vinted", "navigate", now);
assert.strictEqual(back.action, "restore");
assert.strictEqual(back.pos.cardKey, "vinted:123");
assert.strictEqual(back.pos.shown, 180);
// Gammal markering kapas aldrig en färsk appstart.
const stale = {pages: {vinted: pos},
  returning: {page: "vinted", ts: now - MAX_AGE_MS - 1}};
assert.strictEqual(decide(stale, "index", "navigate", now).action,
  "none");
assert.strictEqual(decide(stale, "index", "navigate", now)
  .clearReturning, true);
// Vanlig bakåt till samma flik återställer dess egen plats...
const noRet = {pages: {vinted: pos}, returning: null};
assert.strictEqual(
  decide(noRet, "vinted", "back_forward", now).action, "restore");
// ...men bakåt till Tradera redirectar aldrig tillbaka (ingen fälla).
assert.strictEqual(
  decide(noRet, "index", "back_forward", now).action, "none");
// Normal laddning/flikbyte rör ingenting.
assert.strictEqual(decide(noRet, "vinted", "navigate", now).action,
  "none");
assert.strictEqual(decide(null, "vinted", "navigate", now).action,
  "none");
assert.strictEqual(pageOf("/pokemon-tradera/vinted.html"), "vinted");
assert.strictEqual(pageOf("/pokemon-tradera/"), "index");
assert.strictEqual(pageOf("/pokemon-tradera/statistik.html"), null);

// En delad annons har företräde, oavsett gammal flik och navigationstyp.
for (const page of ["index","vinted","mix"]) {
  for (const type of ["navigate","back_forward","reload"]) {
    assert.deepStrictEqual(decide(state,page,type,now,"#annons=https%3A%2F%2Fwww.tradera.com%2Fitem%2F123"),
      {action:"none",clearReturning:true});
    assert.deepStrictEqual(decide(state,page,type,now,"#sync=abc"),
      {action:"none",clearReturning:true});
  }
}
// Inkopplad på alla tre listflikarna + i SW-skalet, cache-bustad.
for (const f of ["index.html", "vinted.html", "mix.html"]) {
  const html = fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(html.includes(
    "assets/nav-restore.js?v=20261220deeplinkfix"), f);
  assert.ok(html.indexOf("assets/nav-restore.js?") < html.indexOf("assets/listing-profile.js?"), f+" deep link guard before profile consumes hash");
}
const src = fs.readFileSync(
  path.join(root, "assets/nav-restore.js"), "utf8");
assert.ok(src.includes("market-tabs"), "flikbyte rensar markering");
assert.ok(src.includes('getElementById("more")'),
  "pagineringen expanderas till ankarkortet");
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
assert.ok(sw.includes('"assets/nav-restore.js"'), "i SW-skalet");
assert.ok(Number(/pokescalpergang-v(\d+)/.exec(sw)?.[1]) >= 162, "SW v162 eller senare");
// Profilstängning får inte scrolla listan via fokus.
const profile = fs.readFileSync(
  path.join(root, "assets/listing-profile.js"), "utf8");
assert.ok(profile.includes("focus?.({preventScroll: true})"),
  "opener-fokus utan scrollhopp");
console.log("test_nav_restore OK");
