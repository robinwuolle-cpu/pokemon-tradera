// Regression: "Unable to process request due to missing initial
// state" (Robin 2026-12-20). Inloggningen är GIS/popup, aldrig
// redirect — men getRedirectResult anropades ändå vid start och
// kastade felet på gammalt redirect-state i partitionerad lagring.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } };

const src = read("assets/auth-chat.js");
// Bara kommentarer får nämna redirect-API:t, aldrig anrop.
const code = src.split("\n").filter(l => !l.trim().startsWith("//")).join("\n");
check("inget getRedirectResult-anrop", !/getRedirectResult\s*\(/.test(code));
check("inget signInWithRedirect-anrop", !/signInWithRedirect\s*\(/.test(code));
check("gammalt redirect-state rensas", /sessionStorage\.removeItem/.test(code));
check("GIS-fel faller tillbaka på popup",
      /catch \(e\) \{ \/\* vidare till popup \*\/ \}/.test(src) &&
      /signInWithPopup/.test(code));
check("missing initial state översätts",
      /missing initial state/i.test(src) && /tappade sitt tillstånd/.test(src));
check("rå feltext visas aldrig",
      !/showGate\("Inloggningen misslyckades" \+ code \+ ": " \+ \(err\.message/.test(src));
for (const page of ["index.html", "vinted.html", "mix.html"])
  check(page + " cache-bust authfix",
        read(page).includes("assets/auth-chat.js?v=20261220authfix"));

if (fails) { console.log(fails + " fel"); process.exit(1); }
console.log("test_auth_redirect OK");
