// Firebase-configen får aldrig skrivas över med null igen.
// Namnbytet 2026-12-19 (b66ec28c) pushade den gamla avstängda
// null-versionen av assets/firebase-config.js ovanpå den riktiga
// configen: inloggningsgrinden försvann, chatten visade "väntar
// på Firebase-setup" trots att projektet fanns, och rättnings-
// delningen slutade fungera. Det här testet fångar det direkt.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};

const src = read("assets/firebase-config.js");
check("config är inte null",
      !/POKETRADERA_FIREBASE_CONFIG\s*=\s*null/.test(src));
const window = {};
eval(src);
const cfg = window.POKETRADERA_FIREBASE_CONFIG;
check("config är ett objekt", !!cfg && typeof cfg === "object");
for (const key of ["apiKey", "authDomain", "projectId",
                   "storageBucket", "messagingSenderId", "appId",
                   "googleClientId"])
  check("config har " + key,
        !!cfg && typeof cfg[key] === "string" && cfg[key].length > 5);
check("projectId är poketradera", !!cfg && cfg.projectId === "poketradera");
check("authDomain hör till projektet",
      !!cfg && cfg.authDomain === "poketradera.firebaseapp.com");

// Alla tre sidorna laddar configen före auth-chat, cache-bustad
// med den återställda versionen så ingen sitter kvar på null-filen.
for (const page of ["index.html", "vinted.html", "mix.html"]) {
  const html = read(page);
  const cfgAt = html.indexOf("assets/firebase-config.js?v=20261219configaterstalld");
  const authAt = html.indexOf("assets/auth-chat.js");
  check(page + " laddar återställd config", cfgAt >= 0);
  check(page + " config före auth-chat", cfgAt >= 0 && authAt > cfgAt);
  check(page + " sw cache-bust configaterstalld",
        html.includes("sw.js?v=20261219configaterstalld"));
}
check("SW v110", read("sw.js").includes("pokescalpergang-v110"));

if (fails) { console.log(fails + " FAIL"); process.exit(1); }
console.log("test_firebase_config OK");
