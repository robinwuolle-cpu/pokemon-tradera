// Laddskärm direkt vid återöppning (Robin 2026-12-19): ingen
// svart skärm när appen tabbats ur och öppnas igen. Tre lager:
// laddskärmen tas aldrig bort ur DOM:en och visas igen vid
// hidden/pagehide, style.css blockerar inte första målningen,
// och service workern serverar skalet ur cache direkt
// (stale-while-revalidate) medan data fortfarande är nät-först.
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
  check(page + " laddskärm i DOM", html.includes('id="loadingScreen"'));
  check(page + " laddskärmen tas aldrig bort",
        !/loadingScreen[\s\S]{0,400}\.remove\(\)/.test(html) &&
        !html.includes("el.remove()"));
  check(page + " visas igen vid hidden",
        html.includes('visibilityState === "hidden"') &&
        html.includes("show()"));
  check(page + " pagehide visar laddskärmen",
        html.includes('"pagehide"'));
  check(page + " pageshow (bfcache) hanteras",
        html.includes('"pageshow"') && html.includes("e.persisted"));
  check(page + " __pokeShowLoading exponerad",
        html.includes("window.__pokeShowLoading = show"));
  check(page + " style.css blockerar inte första målningen",
        /rel="stylesheet"[^>]*media="print" onload="this\.media='all'"/.test(html));
  check(page + " noscript-css kvar",
        html.includes("<noscript><link rel=\"stylesheet\""));
  check(page + " sw cache-bust ladddirekt",
        html.includes("sw.js?v=20261219configaterstalld"));
}

const sw = read("sw.js");
check("SW v110", sw.includes("pokescalpergang-v110"));
check("SW skal cache-först (SWR)",
      sw.includes("caches.match(e.request)") &&
      sw.includes("ignoreSearch: true") &&
      sw.includes("e.waitUntil(network.catch"));
check("SW data fortfarande nät-först",
      /\/data\/[\s\S]{0,300}e\.respondWith\(fetch\(e\.request\)/.test(sw));

const stale = read("assets/stale-refresh.js");
check("stale-refresh visar laddskärm före omladdning",
      stale.includes("__pokeShowLoading") &&
      stale.indexOf("__pokeShowLoading") < stale.indexOf("location.reload()"));

if (fails) { console.log(fails + " FAIL"); process.exit(1); }
console.log("test_loading_resume OK");
