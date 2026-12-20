// Rättningssystem + matchningsflaggor (assets/corrections.js,
// Robin 2026-12-20): medlemmar gör manuell matchning (gul),
// premium/admin/ägare accepterar (grön + 1 poäng). Medlemmar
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

// Grön = accepterad av premium+ (eller äldre >5 godkännanden).
check("ej accepterad ej grön", C.isGreen(corr()) === false);
check("accepterad grön",
  C.isGreen(corr({acceptedByUid: "p1", acceptedRole: "premium"})) === true);
check("äldre 6 godkända grön", C.isGreen(corr({approvals: uids(6)})) === true);
check("äldre 5 godkända ej grön", C.isGreen(corr({approvals: uids(5)})) === false);

// Gul badge: väntar premium+, acceptera-knapp bara för premium+.
let html = C.badgeHtml(corr(), "123", "annan", {}, "member");
check("gul text", html.includes('correction-number yellow">64/86'));
check("väntar premium+", html.includes("väntar på acceptans av premium+"));
check("medlem ingen acceptera-knapp", !html.includes("data-correction-approve"));
check("ingen poäng gul", !html.includes("+1 poäng"));
html = C.badgeHtml(corr(), "123", "p1", {}, "premium");
check("premium acceptera-knapp", html.includes("data-correction-approve") &&
      html.includes("Acceptera rättning (premium+)"));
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
check("medlem kan flagga", html.includes("data-match-flag") &&
      html.includes("Flagga felaktig matchning"));
check("ej inloggad kan ej flagga",
  C.flagHtml(null, "123", null, "member", true, card) === "");
check("osäker matchning flaggas ej",
  C.flagHtml(null, "123", "u2", "member", false, card) === "");

html = C.flagHtml(flag("pending"), "123", "u3", "member", true, card);
check("pending-badge", html.includes("väntar på admin-granskning"));
check("medlem ingen granskningsknapp",
  !html.includes("data-match-flag-review"));
html = C.flagHtml(flag("pending"), "123", "p1", "premium", true, card);
check("premium ingen granskningsknapp",
  !html.includes("data-match-flag-review"));
html = C.flagHtml(flag("pending"), "123", "a1", "admin", true, card);
check("admin godkänn/avvisa", html.includes('data-match-flag-review="accepted"') &&
      html.includes('data-match-flag-review="rejected"'));

html = C.flagHtml(flag("accepted", {reviewedByName: "Adminen"}),
  "123", "u3", "member", true, card);
check("accepterad-badge", html.includes("Felaktig matchning — godkänd av admin"));
html = C.flagHtml(flag("rejected"), "123", "u3", "member", true, card);
check("avvisad-badge + flagga igen", html.includes("Flagga avvisad av admin") &&
      html.includes("Flagga igen"));

// Accepterad flagga spärrar bara matchningen den flaggades mot.
check("pending spärrar ej",
  C.flagBlocks(flag("pending"), {name: "Cobalion ex", cardNumber: "64/86"}) === false);
check("accepterad spärrar samma matchning",
  C.flagBlocks(flag("accepted"), {name: "Cobalion ex", cardNumber: "64/86"}) === true);
check("ny rättning annat nummer går före",
  C.flagBlocks(flag("accepted"), {name: "Cobalion ex", cardNumber: "65/86"}) === false);
check("avvisad spärrar ej",
  C.flagBlocks(flag("rejected"), {name: "Cobalion ex", cardNumber: "64/86"}) === false);

// Regler + koppling: premium accepterar, staff granskar flagga.
const rules = read("firestore.rules");
check("premiumPlus-regel", /function premiumPlus\(\)/.test(rules) &&
  /myRole\(\) in \['premium', 'admin', 'owner'\]/.test(rules));
check("acceptans bara premium+", /\(premiumPlus\(\)/.test(rules) &&
  /acceptedRole == myRole\(\)/.test(rules));
check("matchFlags-regler", /match \/matchFlags\/\{id\}/.test(rules) &&
  /staff\(\)\s*\n?\s*&& request\.resource\.data\.diff\(resource\.data\)/.test(rules));
check("flagga skapas pending av medlem",
  /allow create: if activeMember\(\) && validFlag\(\)/.test(rules));
for (const f of ["assets/app.js", "assets/vinted.js"]) {
  const src = read(f);
  check(f + " flagg-badge + spärr", src.includes("flagBadge") &&
        src.includes("flagBlocked"));
}
check("adminpanelens flaggkö",
  read("assets/members.js").includes("Matchningsflaggor") &&
  read("assets/members.js").includes("pendingFlags"));
for (const page of ["index.html", "vinted.html", "mix.html"])
  check(page + " cache-bust flaggor",
    read(page).includes("assets/corrections.js?v=20261220flaggor"));
check("SW v128", read("sw.js").includes("pokescalpergang-v128"));

console.log(fails ? fails + " FAIL" : "corrections OK");
process.exit(fails ? 1 : 0);
