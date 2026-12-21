// ⭐ Följer i annonsprofilen (Robin 2026-12-21): stjärnan för
// intresse ska finnas i profilen bredvid tiden och toggla samma
// märkning som i listan (Tradera/Vinted/Mix).
const fs=require("fs"),assert=require("assert");
const profile=fs.readFileSync("assets/listing-profile.js","utf8");
assert(profile.includes('[data-mark]:not(.mark-star)'),
  "profilen tar fortfarande bort ⭐ Följer");
assert(profile.includes('clone.querySelectorAll(".mark-star")'),
  "profilstjärnan kopplas inte");
assert(profile.includes("window.PokeInterested?.toggleByKey(key)"),
  "profilstjärnan använder inte märkningbryggan");
assert(profile.includes('el.setAttribute("aria-pressed", String(active))'),
  "aria-pressed synkas inte");
for(const file of ["assets/app.js","assets/vinted.js"]){
  const src=fs.readFileSync(file,"utf8");
  assert(src.includes("window.PokeInterested"),file+" saknar bryggan");
  assert(src.includes('setMark(c, "interested")')||
         src.includes('setMark(c,"interested")'),
    file+" togglar inte intresse via setMark");
}
for(const page of ["index.html","vinted.html","mix.html"]){
  const html=fs.readFileSync(page,"utf8");
  assert(html.includes("assets/listing-profile.js?v=20261221hjarta"),
    page+" bust listing-profile");
}
for(const page of ["index.html","mix.html"])
  assert(fs.readFileSync(page,"utf8")
    .includes("assets/app.js?v=20261221hjarta"),page+" bust app");
assert(fs.readFileSync("vinted.html","utf8")
  .includes("assets/vinted.js?v=20261221hjarta"),"vinted bust");
assert(fs.readFileSync("sw.js","utf8").includes("pokescalpergang-v169"),
  "SW v169");
console.log("test_profile_star OK");
// Intresse hjärta grått/rött, följer stjärna (Robin 2026-12-21).
assert(profile.includes("profile-interest"),"hjärtknapp saknas i profilen");
assert(profile.includes('<span class="heart"'),"hjärta saknas");
assert(profile.includes("window.PokeFavorite?.toggleByKey(key)"),
  "stjärnan i profilen kopplas inte");
assert(!profile.includes('clone.querySelector(".star")?.remove()'),
  "stjärnan tas fortfarande bort ur profilen");
const css=fs.readFileSync("assets/style.css","utf8");
assert(css.includes("button.badge.mark-star .heart{color:#9aa3b2"),
  "grått hjärta saknas");
assert(css.includes("button.badge.mark-star.active .heart{color:#e5484d}"),
  "rött hjärta saknas");
for(const file of ["assets/app.js","assets/vinted.js"])
  assert(fs.readFileSync(file,"utf8").includes("window.PokeFavorite"),
    file+" saknar favoritbryggan");
for(const page of ["index.html","vinted.html","mix.html","statistik.html"])
  assert(fs.readFileSync(page,"utf8")
    .includes("assets/style.css?v=20261221hjarta"),page+" style-bust");
console.log("test_profile_heart OK");

// Hjärta även i annonslistan, ingen Intresse-text (Robin 2026-12-21).
for(const file of ["assets/app.js","assets/vinted.js"]){
  const src=fs.readFileSync(file,"utf8");
  assert(src.includes('<span class="heart" aria-hidden="true">♥</span></button>'),
    file+" saknar hjärta i listan");
  assert(!src.includes(">⭐ Följer</button>"),file+" har kvar ⭐ Följer-knappen");
}
assert(!profile.includes('</span> Intresse'),"Intresse-texten kvar i profilen");
for(const page of ["index.html","vinted.html","mix.html"])
  assert(fs.readFileSync(page,"utf8").includes("♥ Intresserade"),
    page+" menyhjärta saknas");
console.log("test_list_heart OK");
