// Ingen sidzoom (Robin 2026-12-19): sidorna ska inte gå att zooma
// in/ut på — zoom finns bara i bildvisningen (galleriets egen
// nyp/dubbeltryck i upgrades10.js). Tre lager håller det:
// viewport-meta, touch-action i CSS och iOS-gestvakten i JS.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); }
};

for (const page of ["index.html", "vinted.html", "mix.html"]) {
  const html = read(page);
  const vp = (html.match(/<meta name="viewport" content="([^"]*)">/) || [])[1] || "";
  check(page + " viewport maximum-scale=1", /maximum-scale=1/.test(vp), vp);
  check(page + " viewport user-scalable=no", /user-scalable=no/.test(vp), vp);
  check(page + " laddar upgrades10 (gestvakten)",
        html.includes("assets/upgrades10.js"));
}

const css = read("assets/style.css");
// Sidytan: scroll kvar, pinch/dubbeltryck-zoom borta.
check("html,body touch-action pan-x pan-y",
      /html,body\{touch-action:pan-x pan-y\}/.test(css));
// Bildvisningen behåller sin egen zoom (touch-action:none ger
// pekarhändelserna till galleriets nyp/dubbeltryck).
check("galleriet touch-action:none kvar",
      /\.photo-gallery-stage\{[^}]*touch-action:none/.test(css));

const js = read("assets/upgrades10.js");
for (const type of ["gesturestart", "gesturechange", "gestureend"])
  check("gestvakt " + type, js.includes('"' + type + '"'));
check("gestvakten släpper igenom i bildvisningen",
      js.includes('classList.contains("photo-gallery-open")'));
check("galleriets nypzoom kvar", js.includes("pinchDist") &&
      js.includes("setScale(pinchScale"));

const java = read(
  "android/app/src/main/java/se/pokescalpergang/app/MainActivity.java");
check("Android WebView zoom av", java.includes("setSupportZoom(false)"));

console.log(fails ? fails + " FAIL" : "no-page-zoom OK");
process.exit(fails ? 1 : 0);
