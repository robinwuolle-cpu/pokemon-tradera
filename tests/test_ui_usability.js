// UI-granskning 2026-12-21: tryckytor >=44px, läsbar småtext,
// aria-labels, cache-bust/SW. Ren textkontroll av CSS/HTML.
const fs=require("fs"),assert=require("assert");
const css=fs.readFileSync("assets/style.css","utf8");
for(const needle of [
 ".badge-row-primary button.badge.mark-star{min-height:44px",
 ".seller-row button{display:inline-flex;align-items:center;min-height:44px",
 "button.set-switch,button.set-missing{min-height:44px}",
 ".links a:not(.bid-btn),.links .sold-table-btn{min-height:44px",
 ".star{width:44px;height:44px}",
 ".sort-bar-btn{min-height:44px;font-size:14px}",
 ".sort-bar-item{min-height:48px",
 ".chat-btn,.menu-btn,.notice-btn{flex:none;min-width:44px",
 ".quick span{font-size:12px}",
 "minmax(min(250px,100%),1fr)",
 "prefers-reduced-motion:reduce",
 "button.set-switch,button.set-missing{display:block;width:100%",
 "border:1.5px solid rgba(255,203,5,.55)",
 ".card{border-radius:18px",
 ".market-tabs a[aria-current=page]{background:var(--gold)",
 ".quick>div:nth-child(2){border-color:rgba(255,203,5,.65)",
 ".links a.bid-btn{min-height:56px",
]) assert(css.includes(needle),"saknas: "+needle);
for(const page of ["index.html","vinted.html","mix.html","statistik.html"]){
  const html=fs.readFileSync(page,"utf8");
  assert(html.includes("assets/style.css?v=20261221profilstjarna"),page+" bust");
}
for(const page of ["index.html","mix.html"]){
  const html=fs.readFileSync(page,"utf8");
  assert(html.includes('aria-label="Sök kort"'),page+" sök-label");
  assert(html.includes('aria-label="Typ av kort"'),page+" typ-label");
  assert(html.includes('aria-label="Filtrera på säljare"'),page+" säljare-label");
}
assert(fs.readFileSync("sw.js","utf8").includes("pokescalpergang-v168"),"SW v168");
console.log("test_ui_usability OK");
