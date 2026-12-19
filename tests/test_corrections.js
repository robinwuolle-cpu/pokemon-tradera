// Rättningssystem (assets/corrections.js): kortnumret gult tills
// fler än 5 godkänt, då grönt + Ändra-alternativ + 1 poäng till
// den som rättade.
const C = require("../assets/corrections.js");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};
const corr = (approvals, byUid = "u1") => ({
  source: "tradera", itemId: "123", label: "64/86", name: "Cobalion ex",
  byUid, byName: "Robin", approvals,
});
const uids = n => Array.from({length: n}, (_, i) => "a" + i);

// Gränsen är fler än 5: 5 godkännanden = fortfarande gul.
check("0 godkända ej grön", C.isGreen(corr([])) === false);
check("5 godkända ej grön", C.isGreen(corr(uids(5))) === false);
check("6 godkända grön", C.isGreen(corr(uids(6))) === true);

// Gul badge: gult kortnummer, godkänn-knapp för andra, ingen poäng än.
let html = C.badgeHtml(corr(uids(3)), "123", "annan", {});
check("gul text", html.includes('correction-number yellow">64/86'));
check("gul räknare", html.includes("3/6 godkännanden"));
check("godkänn-knapp för annan", html.includes("data-correction-approve"));
check("ingen poäng gul", !html.includes("+1 poäng"));
check("ingen ändra gul för annan", !html.includes("data-correction-change"));

// Egen rättning: ingen godkänn-knapp, men Ändra finns.
html = C.badgeHtml(corr(uids(3)), "123", "u1", {});
check("egen: ingen godkänn-knapp", !html.includes("data-correction-approve"));
check("egen: ändra finns", html.includes("data-correction-change"));

// Redan godkänt: ingen knapp igen.
html = C.badgeHtml(corr(["annan"]), "123", "annan", {});
check("redan godkänt", html.includes("Du har godkänt") &&
      !html.includes("data-correction-approve"));

// Grön badge: grönt kortnummer, poäng, Ändra-alternativ för alla.
html = C.badgeHtml(corr(uids(6)), "123", "annan", {u1: 2});
check("grön text", html.includes('correction-number green">64/86'));
check("grön godkänd av 6", html.includes("godkänd av 6"));
check("poäng +1 totalt 2", html.includes("+1 poäng (totalt 2 poäng)"));
check("ändra grön för annan", html.includes("data-correction-change"));
check("ingen godkänn-knapp grön", !html.includes("data-correction-approve"));

// Poäng räknas bara ur gröna rättningar, 1 per rättning.
const pts = C.pointsByUid([corr(uids(6)), corr(uids(9)), corr(uids(5)),
                           corr(uids(6), "u2")]);
check("poäng u1=2", pts.u1 === 2, pts);
check("poäng u2=1", pts.u2 === 1, pts);

console.log(fails ? fails + " FAIL" : "corrections OK");
process.exit(fails ? 1 : 0);
