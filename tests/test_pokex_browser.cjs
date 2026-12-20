// Isolerad browserregression för POKÉX:s faktiska HTML och CSS.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.join(__dirname,"..");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const ctx=vm.createContext({window:{},console});
vm.runInContext(read("assets/pokex.js"),ctx);
const X=ctx.window.PokeX;
const stamp="2026-12-20T12:00:00+01:00", index={generatedAt:stamp,months:[{month:"2026-12"}]};
let id=0;
const rows=[];
for(let d=5;d<=19;d++)for(let p=1;p<=10;p++)for(let n=0;n<(d>=13?2:1);n++){
 rows.push({id:++id,kind:"ungraded",category:"single",endDate:`2026-12-${String(d).padStart(2,"0")}T10:00:00+01:00`,
 finalPriceSek:d>=13?90:100,normalPriceSek:100,finalVerified:true,finalBidCount:1,
 cardmarket:{idProduct:p,finish:"standardtryck",confidence:"exact",candidates:1}});
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const viewport of [{width:320,height:700},{width:390,height:844},{width:1280,height:900}]){
   const page=await browser.newPage({viewport});
   const html=X.panel(rows,index,()=>true,new Set(["2026-12"]));
   await page.setContent('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+read("assets/style.css")+'</style><main>'+html+'</main>');
   const box=page.locator(".px-pressure");
   assert.match(await box.innerText(),/75 \/ 100/);
   assert.match(await box.innerText(),/Ökat säljtryck/);
   const layout=await box.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,children:[...el.querySelectorAll(".quick>div")].map(c=>({width:c.clientWidth,scroll:c.scrollWidth}))}));
   assert.ok(layout.scroll<=layout.width+1&&layout.children.every(c=>c.scroll<=c.width+1),JSON.stringify(layout));
   await page.setContent(X.panel(rows.slice(0,30),index,()=>true,new Set(["2026-12"])));
   assert.match(await page.locator(".px-pressure").innerText(),/Ingen signal ännu/);
   console.log("OK POKÉX säljtryck",viewport.width);
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
