// Robin 2026-12-20: boxar med bara "–" ska inte visas.
const fs=require("fs"),assert=require("assert");
const app=fs.readFileSync("assets/app.js","utf8");
const vin=fs.readFileSync("assets/vinted.js","utf8");
const css=fs.readFileSync("assets/style.css","utf8");
// Tradera/Mix: varje box villkorad på sin siffra
assert(app.includes("if (nowPrice != null) quickCells.push"));
assert(app.includes("if (dispValue != null) quickCells.push"));
assert(app.includes("if (mb != null) quickCells.push"));
assert(app.includes("if (mb != null && !endedPendingFinal && profit != null) quickCells.push"));
assert(!app.includes('<strong>${dispValue != null ? kr(dispValue) : "–"}</strong>'));
assert(!app.includes('<strong>${mb != null ? kr(mb) : "–"}</strong>'));
// Vinted likadant
assert(vin.includes("if(nowPrice!=null)quickCells.push"));
assert(vin.includes("if(dispValue!=null)quickCells.push"));
assert(vin.includes("if(dispMp!=null)quickCells.push"));
assert(vin.includes("if(dispMp!=null&&profit!=null)quickCells.push"));
assert(!vin.includes('${dispValue!=null?kr(dispValue):"–"}'));
assert(!vin.includes('${dispMp!=null?kr(dispMp):"–"}'));
// En enda box tar hela bredden; ingen box = ingen rutnätsrad
assert(css.includes(".quick-one{grid-template-columns:1fr}"));
assert(app.includes('quickCells.length === 1 ? " quick-one"'));
assert(vin.includes('quickCells.length===1?" quick-one"'));
// Cache-bust + SW
for(const f of ["index.html","mix.html"]){
  const h=fs.readFileSync(f,"utf8");
  assert(h.includes("assets/app.js?v=20261220tommaboxar"),f);
  assert(h.includes("assets/style.css?v=20261220tommaboxar"),f);
}
const vh=fs.readFileSync("vinted.html","utf8");
assert(vh.includes("assets/vinted.js?v=20261220tommaboxar"));
assert(vh.includes("assets/style.css?v=20261220tommaboxar"));
assert(fs.readFileSync("sw.js","utf8").includes("pokescalpergang-v144"));
console.log("test_empty_boxes ok");
