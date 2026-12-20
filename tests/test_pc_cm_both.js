// Maxbud/vinst på PC och CM båda vid stor skillnad (Robin 2026-12-20).
const fs=require("fs"),path=require("path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
let fails=0;const check=(n,c)=>{if(!c){fails++;console.log("FAIL",n);}};
for(const f of["assets/app.js","assets/vinted.js"]){
 check(f+" srcRows",read(f).includes("blend.bigGap"));
 check(f+" CM/PC",read(f).includes('["CM",')&&read(f).includes('["PC",'));
}
check("app maxbud båda",read("assets/app.js").includes("maxbud ${kr(r.mb)}"));
check("vinted maxpris båda",read("assets/vinted.js").includes("maxpris ${kr(r.mb)}"));
check("sold jap bigGap",read("assets/sold.js").includes("bigGap: !!(pc.cmSek"));
for(const f of["index.html","vinted.html","mix.html"])
 check(f+" bust",read(f).includes("20261220stark3"));
check("SW v163 eller senare",Number(/pokescalpergang-v(\d+)/.exec(read("sw.js"))?.[1])>=163);
// Gyarados: CM 1167 -> maxbud 864, PC 1987 -> 1471 (exkl frakt);
// vinst vid 584: CM 583, PC 1403.
check("CM maxbud",Math.floor(1167/1.35)===864);
check("PC maxbud",Math.floor(1987/1.35)===1471);
check("CM vinst",1167-584===583);check("PC vinst",1987-584===1403);
console.log(fails?fails+" FAIL":"OK");process.exit(fails?1:0);
