// Rättningssystem + matchningsflaggor (assets/corrections.js,
// Robin 2026-12-20): medlemmar gör manuell matchning (gul),
// alla medlemmar accepterar tills vidare (Robin 2026-12-20
// 21:22, premiumkravet pausat; grön + 1 poäng). Medlemmar
// flaggar felaktig matchning; admin/ägare granskar — accepterad
// flagga spärrar pris/maxbud för den matchningen.
const C = require("../assets/corrections.js");
const fs = require("fs"), path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};
const corr = (extra = {}) => ({
  source: "tradera", itemId: "123", label: "64/86", name: "Cobalion ex",
  byUid: "u1", byName: "Medlemmen", approvals: [], ...extra,
});
const uids = n => Array.from({length: n}, (_, i) => "a" + i);

// Roller.
check("premium är premium+", C.isPremiumRole("premium") === true);
check("admin är premium+", C.isPremiumRole("admin") === true);
check("ägare är premium+", C.isPremiumRole("owner") === true);
check("medlem ej premium+", C.isPremiumRole("member") === false);
check("admin är staff", C.isStaffRole("admin") === true);
check("premium ej staff", C.isStaffRole("premium") === false);

// Grön = accepterad (eller äldre >5 godkännanden).
check("ej accepterad ej grön", C.isGreen(corr()) === false);
check("accepterad grön",
  C.isGreen(corr({acceptedByUid: "p1", acceptedRole: "premium"})) === true);
check("äldre 6 godkända grön", C.isGreen(corr({approvals: uids(6)})) === true);
check("äldre 5 godkända ej grön", C.isGreen(corr({approvals: uids(5)})) === false);

// Setbyte direkt (Robin 2026-12-21): alla byter set utan acceptans.
const setCorr = corr({input: "setbyte: Gym Heroes 18/132 → 30th Classic Collection 018/30",
  label: "018/30", setName: "30th Classic Collection"});
check("setbyte är setbyte", C.isSetSwitch(setCorr) === true);
check("setbyte grön direkt utan acceptans", C.isGreen(setCorr) === true);
check("manuell ej setbyte", C.isSetSwitch(corr({input: "64/86"})) === false);
const setHtml = C.badgeHtml(setCorr, "123", "annan", {u1: 1}, "member");
check("setbyte-badge direkt", setHtml.includes("Set bytt direkt") &&
      setHtml.includes("gäller direkt för alla") &&
      !setHtml.includes("väntar på acceptans"));
check("setbyte ingen acceptera-knapp", !setHtml.includes("data-correction-approve"));
check("setbyte ändra finns", setHtml.includes("data-correction-change"));

// Gul badge: väntar på en annan medlem, acceptera-knapp för alla.
let html = C.badgeHtml(corr(), "123", "annan", {}, "member");
check("gul text", html.includes('correction-number yellow">64/86'));
check("väntar annan medlem", html.includes("väntar på acceptans av en annan medlem"));
check("medlem acceptera-knapp", html.includes("data-correction-approve") &&
      html.includes("👍 Acceptera rättning") && !html.includes("(premium+)"));
check("utloggad ingen acceptera-knapp",
  !C.badgeHtml(corr(), "123", null, {}, "member").includes("data-correction-approve"));
check("ingen poäng gul", !html.includes("+1 poäng"));
html = C.badgeHtml(corr(), "123", "p1", {}, "premium");
check("premium acceptera-knapp", html.includes("data-correction-approve"));
html = C.badgeHtml(corr(), "123", "a1", {}, "admin");
check("admin acceptera-knapp", html.includes("data-correction-approve"));
html = C.badgeHtml(corr(), "123", "u1", {}, "premium");
check("egen: ingen acceptera-knapp", !html.includes("data-correction-approve"));
check("egen: ändra finns", html.includes("data-correction-change"));

// Grön badge: accepterad av premium, poäng, Ändra för alla.
html = C.badgeHtml(corr({acceptedByUid: "p1", acceptedByName: "Premie",
  acceptedRole: "premium"}), "123", "annan", {u1: 2}, "member");
check("grön text", html.includes('correction-number green">64/86'));
check("accepterad av premium", html.includes("accepterad av Premie (Premium)"));
check("poäng +1 totalt 2", html.includes("+1 poäng (totalt 2 poäng)"));
check("ändra grön för annan", html.includes("data-correction-change"));
check("ingen acceptera-knapp grön", !html.includes("data-correction-approve"));

// Poäng bara ur gröna rättningar.
const pts = C.pointsByUid([
  corr({acceptedByUid: "p1"}), corr({approvals: uids(6)}), corr(),
  corr({acceptedByUid: "p1", byUid: "u2"})]);
check("poäng u1=2", pts.u1 === 2, pts);
check("poäng u2=1", pts.u2 === 1, pts);

// Flaggor.
const card = {source: "tradera", id: "123", title: "Cobalion ex 64/86",
  url: "https://www.tradera.com/item/123",
  matchName: "Cobalion ex", matchLabel: "64/86"};
const flag = (status, extra = {}) => ({source: "tradera", itemId: "123",
  title: card.title, url: card.url, matchName: "Cobalion ex",
  matchLabel: "64/86", flaggedByUid: "u2", flaggedByName: "Flaggaren",
  status, ...extra});

html = C.flagHtml(null, "123", "u2", "member", true, card);
check("medlem kan flagga med ikon", html.includes("data-match-flag") &&
      html.includes('aria-pressed="false"') && html.includes("<svg") && !html.includes(">Flagga "));
check("ej inloggad kan ej flagga",
  C.flagHtml(null, "123", null, "member", true, card).includes(" disabled"));
check("osäker matchning flaggas ej",
  C.flagHtml(null, "123", "u2", "member", false, card) === "");
const multi = flag("pending", {voterUids: ["u2","u3","u3"]});
check("unika röster", C.voterUids(multi).length === 2);
html = C.flagHtml(multi, "123", "u4", "member", true, card);
check("andra röster röd ikon och antal", html.includes('match-flag-button reported') &&
      html.includes('match-flag-count">2</span>') && html.includes('aria-pressed="false"'));
html = C.flagHtml(multi, "123", "u2", "member", true, card);
check("egen röst aktiv, tryck för att ångra", html.includes('match-flag-button own') &&
      html.includes('aria-pressed="true"') && html.includes('match-flag-count">2</span>'));
check("egen aktiv flagga är röd i CSS", /\.match-flag-button\.own\{color:var\(--bad\);border-color:var\(--bad\)/.test(read("assets/style.css")));
check("legacy en röst", C.voterUids(flag("pending")).join() === "u2");
check("alla ångrat", C.voterUids(flag("pending", {voterUids: []})).length === 0);
check("avvisad inga aktiva röster", C.voterUids(flag("rejected")).length === 0);
check("medlem ingen granskningsknapp", C.flagReviewHtml(multi, "member") === "");
check("premium ingen granskningsknapp", C.flagReviewHtml(multi, "premium") === "");
html = C.flagReviewHtml(multi, "admin");
check("admin godkänn/avvisa", html.includes('data-match-flag-review="accepted"') &&
      html.includes('data-match-flag-review="rejected"'));
check("adminbeslut separat", C.flagReviewHtml(flag("accepted", {voterUids: []}), "owner").includes("Ångra adminbeslut"));
check("tom kö", C.flagReviewHtml(flag("pending",{voterUids: []}), "admin") === "");

// Accepterad flagga spärrar bara matchningen den flaggades mot.
check("pending spärrar ej",
  C.flagBlocks(flag("pending"), {name: "Cobalion ex", cardNumber: "64/86"}) === false);
check("accepterad spärrar samma matchning",
  C.flagBlocks(flag("accepted"), {name: "Cobalion ex", cardNumber: "64/86"}) === true);
check("ny rättning annat nummer går före",
  C.flagBlocks(flag("accepted"), {name: "Cobalion ex", cardNumber: "65/86"}) === false);
check("avvisad spärrar ej",
  C.flagBlocks(flag("rejected"), {name: "Cobalion ex", cardNumber: "64/86"}) === false);

// Regler + koppling: alla medlemmar accepterar tills vidare,
// staff granskar flagga.
const rules = read("firestore.rules");
check("acceptans alla medlemmar", /\(activeMember\(\)\s*\n\s*&& request\.resource\.data\.diff/.test(rules) &&
  !/\(premiumPlus\(\)/.test(rules));
check("acceptans aldrig egen + roll ärlig",
  /resource\.data\.byUid != request\.auth\.uid/.test(rules) &&
  /acceptedRole == myRole\(\)/.test(rules));
check("matchFlags-regler", /match \/matchFlags\/\{id\}/.test(rules) &&
  /function reviewValid\(\)/.test(rules) && /match \/matchFlagReviews\/\{eventId\}/.test(rules));
check("flagga skapas pending av medlem",
  /allow create: if activeMember\(\) && validFlag\(\)/.test(rules));
for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " flagg-badge + spärr", src.includes("flagBadge") &&
        src.includes("flagBlocked"));
}
check("adminpanelens flaggkö",
  read("assets/members.js").includes("Flaggade annonser") &&
  read("assets/members.js").includes("pendingFlags"));
for (const page of ["index.html", "vinted.html", "mix.html"])
  check(page + " cache-bust flaggor",
    read(page).includes("assets/corrections.js?v=20261221gengargrading"));
check("SW v181", read("sw.js").includes("pokescalpergang-v181"));

console.log(fails ? fails + " FAIL" : "corrections OK");
process.exit(fails ? 1 : 0);
