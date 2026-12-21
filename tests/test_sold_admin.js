// Flaggade sålda i adminpanelen (Robin 2026-12-21): kön ur
// sålda-arkivet, adminbeslut (korrigera/godkänn/bekräfta) styr
// tabell/snitt hos alla. Hårda fel (graderat m.m.) räknas aldrig.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

const rec = (id, extra = {}) => ({
  id, endDate: "2026-12-20T20:00:00+01:00", finalPriceSek: 100,
  finalBidCount: 5, seller: "säljare", kind: "ungraded",
  title: "Pikachu 14/30 30th", url: "https://www.tradera.com/item/" + id,
  normalPriceSek: 395,
  cardmarket: {confidence: "exact", idProduct: 908141, name: "Pikachu",
    cardNumber: "014/30", setId: "30th-c", setName: "30th Classic Collection"},
  ...extra});
const cards = [
  rec(1), // Pikachu 14/30 utan classic-ord: original/nytryck
  rec(2, {title: "Okänt kort", suspect: true,
    cardmarket: {confidence: "uncertain", name: "Okänt"}}),
  rec(3, {title: "Charizard PSA 10", kind: "graded",
    finalFlag: "graded — annan prisnivå än löst kort"}),
  rec(4, {title: "Pikachu 58/102 Classic Collection"}), // verifierad
  rec(5, {title: "Gengar 94/165", finalPriceSek: 10,
    finalFlag: "avviker kraftigt mot värdet — kontrollera variant/skick",
    cardmarket: {confidence: "exact", idProduct: 555, name: "Gengar",
      cardNumber: "94/165", setId: "sv3pt5", setName: "151"}}),
];
const decisions = {};
const sandbox = {
  console,
  window: {PokeCorrections: {
    ...require("../assets/corrections.js"),
    flagDoc: (source, id) => decisions[id] || null,
    greenEntry: () => null,
  }},
  fetch: url => Promise.resolve({ok: true, json: () => Promise.resolve(
    url.includes("sold.json")
      ? {months: [{month: "2026-12", file: "data/sold-2026-12.json"}]}
      : {cards})}),
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "assets/sold.js"), "utf8"), sandbox);
const SA = sandbox.window.SoldArchive;

(async () => {
  await SA.loadAll();
  let queue = SA.flaggedQueue();
  check("kön har 4 flaggade (ej verifierade)", queue.length === 4);
  check("alla väntar först", queue.every(q => !q.decision));
  const byId = id => queue.find(q => q.record.id === id);
  check("14/30 kategori original/nytryck", byId(1).category === "reprint");
  check("osäker kategori matchning", byId(2).category === "match");
  check("graderat kategori graderat", byId(3).category === "graded");
  check("avviker kategori avvikelse", byId(5).category === "deviation");
  check("exakt post kan godkännas", byId(1).canApprove && byId(5).canApprove);
  check("osäker/graderad kan ej godkännas",
    !byId(2).canApprove && !byId(3).canApprove);
  check("flaggade ej verifierade",
    queue.every(q => !SA.isVerified(q.record)));

  // Korrigera 14/30 till huvudsetets delset 036/128.
  decisions[1] = {status: "corrected", reviewedByName: "Robin",
    adminCorrection: {name: "Pikachu", label: "036/128", setId: "30th",
      setName: "30th Celebration", idProduct: 777}};
  check("korrigerad post verifierad", SA.isVerified(cards[0]));
  check("korrigerad identitet effektiv",
    SA.effective(cards[0]).cardmarket.idProduct === 777);
  check("korrigerad i delsetets tabell",
    SA.rowsFor({idProduct: 777, setId: "30th"}).some(r => r.id === 1));
  check("korrigerad ej i nytryckets tabell",
    !SA.rowsFor({idProduct: 908141, setId: "30th-c"}).some(r => r.id === 1));
  check("tabellen visar adminrättad",
    SA.tableHtml([cards[0]], "Pikachu").includes("adminrättad till Pikachu 036/128"));

  // Godkänn avvikande post som den är.
  decisions[5] = {status: "rejected", reviewedByName: "Robin"};
  check("godkänd post räknas", SA.isVerified(cards[4]));

  // Bekräfta flaggan på osäker post.
  decisions[2] = {status: "accepted", reviewedByName: "Robin"};
  check("bekräftad flagga hålls utanför",
    !SA.isVerified(cards[1]) && /bekräftad av admin/.test(SA.flagOf(cards[1])));

  // Graderat räknas aldrig i ograderats tabell, inte ens godkänt.
  decisions[3] = {status: "rejected", reviewedByName: "Robin"};
  check("graderat godkänt räknas ändå ej", !SA.isVerified(cards[2]));

  // Men korrigerat MED bolag+nummer (Robin 2026-12-21) räknas
  // posten i sin egen graderade tabell — PSA 10, aldrig PSA 9
  // eller ograderat. Tabellen matchar identiteten.
  decisions[3] = {status: "corrected", reviewedByName: "Robin",
    adminCorrection: {name: "Charizard", label: "4/102", setId: "base1",
      setName: "Base Set · PSA 10", idProduct: 999}};
  check("adminrättad PSA 10 verifierad i sin tabell",
    SA.isVerified(cards[2]) &&
    SA.effective(cards[2]).cardmarket.grade === "PSA 10");
  check("PSA 10-posten i PSA 10-tabellen",
    SA.rowsFor({idProduct: 999, setId: "base1", grade: "PSA 10"})
      .some(r => r.id === 3));
  check("PSA 10-posten ej i ograderats tabell",
    !SA.rowsFor({idProduct: 999, setId: "base1"})
      .some(r => r.id === 3));
  check("PSA 10-posten ej i PSA 9-tabellen",
    !SA.rowsFor({idProduct: 999, setId: "base1", grade: "PSA 9"})
      .some(r => r.id === 3));
  check("ograderad verifierad ej i graderad tabell",
    !SA.rowsFor({idProduct: 908141, setId: "30th-c", grade: "PSA 10"})
      .some(r => r.id === 4));

  queue = SA.flaggedQueue();
  check("kön visar beslut", queue.every(q => q.decision));

  const members = fs.readFileSync(path.join(root, "assets/members.js"), "utf8");
  check("adminflik Flaggade sålda",
    members.includes('data-member-tab="soldflags"') &&
    members.includes("Flaggade sålda"));
  check("köåtgärder korrigera/godkänn/bekräfta",
    members.includes("Korrigera matchning") &&
    members.includes("Godkänn posten") &&
    members.includes("Bekräfta flaggan") &&
    members.includes("reviewSoldFlagged"));
  check("filter skäl + sök + visa fler",
    members.includes("memberSoldFlagReason") &&
    members.includes("memberSoldFlagSearch") &&
    members.includes("memberSoldFlagMore"));
  const corr = fs.readFileSync(path.join(root, "assets/corrections.js"), "utf8");
  check("reviewSoldFlagged återanvänder matchFlags",
    corr.includes("api.reviewSoldFlagged") && corr.includes("api.flagDoc"));
  // Robin 2026-12-21: korrigerad post låg kvar som potentiellt
  // fel i listan. Beslutet uppdaterar lokala cachen direkt efter
  // transaktionen (väntar inte på snapshot) och granskad rad
  // visar beslutet som chip, inte ⚠️-skälet.
  check("beslut uppdaterar cachen direkt",
    corr.includes("flagsByKey[id] = applied") &&
    corr.includes("emitIfChanged()"));
  check("granskad rad visar beslutschip, skälet som historik",
    members.includes('"✅ Korrigerad"') &&
    members.includes("Ursprunglig flagga: ⚠️ "));
  // Robin 2026-12-21 igen: "När jag har ändrat en är den
  // fortfarande kvar på listan". Egna beslut sparas lokalt och
  // vinner över en äldre pending-snapshot / saknat dokument
  // (limit 1000), fel vid sparning visas med alert (msg ligger
  // överst i panelen och syntes inte nedscrollad) och lyckat
  // beslut bekräftas i själva listan.
  check("eget beslut sparas lokalt och vinner över stale snapshot",
    corr.includes("poke-admin-decisions-v1") &&
    corr.includes("saveLocalDecision(id, applied)") &&
    corr.includes("flag.status === \"pending\"") &&
    corr.includes("clearLocalDecision(d.id)"));
  check("sparfel visas med alert, lyckat beslut i listan",
    members.includes("Beslutet sparades INTE") &&
    members.includes("Ändrad och borttagen ur väntelistan"));

  console.log(fails ? `${fails} FAIL` : "sold-admin OK");
  process.exit(fails ? 1 : 0);
})();
