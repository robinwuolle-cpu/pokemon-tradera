const assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
for(const file of ["app","vinted"]){
  const code=fs.readFileSync(path.join(__dirname,"..","assets",file+".js"),"utf8");
  const start=code.indexOf("// Stor PC/CM-skillnad");
  const end=code.indexOf("const gradedExplain",start);
  assert.ok(start>=0&&end>start);
  // Start at the earliest use/definition to catch TDZ regressions.
  const quick=code.indexOf(file==="app"?"const quickCells = [];":"const quickCells=[];");
  const body=code.slice(Math.min(start,quick),end);
  const run=new Function("blend","nowPrice","withMax",`
    const c={shippingSek:0}, cond="", CONDITION_FACTOR={}, exclShip=true, endedPendingFinal=false,
      dispValue=1577, mb=withMax?1168:null, dispMp=mb, nowBids=1, isEnded=false, final=null, graded=null,
      showPrice=true, show=true, dispDiff="", underMax=true, priceComparable=true, marginEaten=false, tot=584;
    const kr=String, format=String, esc=String, isVinted=()=>false;
    const outcomeAtPrice=(value,price,ship=0)=>price==null?null:{amount:value-price-ship,pct:0};
    const outcomeText=o=>String(o.amount),outcomePctText=()=>"";
    ${body}
    return quickGrid;`);
  for(const blend of [null,{bigGap:false,cmSek:1167,pcSek:1987,label:"CM+PC",detail:""},{bigGap:true,cmSek:1167,pcSek:1987,label:"CM+PC",detail:""}]){
    const html=run(blend,584,true);
    assert.ok(html.includes("1168"));
    assert.equal(html.includes("CM max"),!!blend?.bigGap);
    if(blend?.bigGap){assert.match(html,/CM max(bud|pris) 864/);assert.match(html,/PC max(bud|pris) 1471/);assert.match(html,/CM vinst 583/);assert.match(html,/PC vinst 1403/);}
    assert.doesNotThrow(()=>run(blend,null,false));
  }
}
console.log("OK actual quick-box render Tradera/Mix/Vinted, with/without gap and missing price");
