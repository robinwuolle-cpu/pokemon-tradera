// Adminpoäng + korrigeringslogg (Robin 2026-12-21): admins får
// poäng för granskning/korrigering och det loggas vem som
// korrigerat vad. Poängen räknas ur matchFlagReviews-loggen:
// +1 per unikt ärende och admin, omgranskning ger ingen ny
// poäng (ingen farming), ångrat beslut tar bort poängen.
const fs = require("fs");
const C = require("../assets/corrections.js");
let fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? "OK  " : "FEL ") + name + (ok ? "" : " " + JSON.stringify(extra)));
  if (!ok) fail++;
};
const ev = (id, flagId, uid, name, action, t) =>
  ({id, flagId, actorUid: uid, actorName: name, action,
    ts: {toMillis: () => t}});
// Historiken hämtas nyast först.
const events = [
  ev("e5", "f3", "u2", "Admin Två", "rejected", 5000),
  ev("e4", "f1", "u1", "Robin", "corrected", 4000),   // omkorrigering samma ärende
  ev("e3", "f2", "u1", "Robin", "accepted", 3000),
  ev("e2", "f1", "u1", "Robin", "corrected", 2000),
  ev("e1", "f4", "u2", "Admin Två", "corrected", 1000),
];
const {rows, earnedIds} = C.adminPoints(events);
check("Robin 2 poäng (f1+f2, omkorrigering ger ingen ny)",
  rows[0].uid === "u1" && rows[0].points === 2 && rows[0].decisions === 3, rows);
check("Admin Två 2 poäng", rows[1].points === 2, rows);
check("fördelning korrigeringar/godkända/avvisade",
  rows[0].corrected === 1 && rows[0].accepted === 1 && rows[1].rejected === 1, rows);
check("poänggivande händelser markerade för loggen",
  earnedIds.has("e2") && !earnedIds.has("e4") && earnedIds.has("e3"), [...earnedIds]);

// Ångra tar bort poängen; korrigera igen efter ångra ger den tillbaka.
const undone = C.adminPoints([
  ev("u3", "f1", "u1", "Robin", "corrected", 3000),
  ev("u2", "f1", "u1", "Robin", "undo", 2000),
  ev("u1", "f1", "u1", "Robin", "corrected", 1000),
]);
check("ångra + korrigera igen = 1 poäng", undone.rows[0].points === 1, undone.rows);
const onlyUndo = C.adminPoints([
  ev("u2", "f1", "u1", "Robin", "undo", 2000),
  ev("u1", "f1", "u1", "Robin", "corrected", 1000),
]);
check("ångrat beslut ger 0 poäng", onlyUndo.rows[0].points === 0, onlyUndo.rows);
check("tom logg ger inga rader", C.adminPoints([]).rows.length === 0);
check("skräp i loggen ignoreras",
  C.adminPoints([null, {}, ev("x", "f", "", "?", "corrected", 1)]).rows.length === 0);

// UI: topplista + logg i adminpanelen, poängtext vid beslut.
const members = fs.readFileSync("assets/members.js", "utf8");
check("adminpoäng-kort i Logg & drift", members.includes("🏆 Adminpoäng") &&
  members.includes('id="memberAdminPoints"'));
check("korrigeringslogg vem/vad/från→till",
  members.includes("Korrigeringslogg — vem har korrigerat vad") &&
  members.includes('"Från: "') && members.includes('" → Till: "') &&
  members.includes("+1 adminpoäng"));
check("loggen laddas i Logg-fliken",
  members.includes('if(tab==="audit"){loadAudit();loadFlagHistory();}'));
check("beslut meddelar poäng/logg",
  members.includes("Loggat under Logg & drift (+1 adminpoäng per ärende)"));
const corr = fs.readFileSync("assets/corrections.js", "utf8");
check("historik hämtar 1000 beslut för poäng",
  corr.includes('orderBy("ts","desc"),limit(1000)'));
check("adminrättat-badge visar vem", corr.includes('" · av " + esc(by)'));
for (const f of ["index.html", "vinted.html", "mix.html", "statistik.html"]) {
  const html = fs.readFileSync(f, "utf8");
  check(f + " cache-bust adminpoang",
    html.includes("assets/corrections.js?v=20261221adminpoang") &&
    html.includes("assets/members.js?v=20261221adminpoang"));
}
check("SW v179", fs.readFileSync("sw.js", "utf8").includes("pokescalpergang-v179"));
console.log(fail ? fail + " FEL" : "Alla adminpoängtester gröna");
process.exit(fail ? 1 : 0);
