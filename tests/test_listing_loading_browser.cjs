const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const origin="https://listing.test";
const tradera="https://www.tradera.com/item/1001337/111/pikachu";
const vinted="https://www.vinted.se/items/222-pikachu";
const key="pokescalpergang-nav-v1";
const cm={confidence:"exact",idProduct:123,candidates:1,name:"Pikachu",setName:"Base Set",label:"58/102",trendEur:100,avg30Eur:100};
const card={title:"Pikachu 58/102",kind:"ungraded",currentPriceSek:584,normalPriceSek:1167,cardmarket:cm,sellerAlias:"Test",shippingSek:0};
const t={...card,id:111,url:tradera,endDate:new Date(Date.now()+3600000).toISOString(),bidCount:1};
const v={...card,id:222,url:vinted,source:"vinted",currency:"SEK",price:574,buyerTotalPriceSek:584};
const data=cards=>({cards,eurSek:11.67,generatedAt:new Date().toISOString(),status:"ok"});
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
 for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
  for(const [html,expected,url] of [["index.html",1,tradera],["vinted.html",1,vinted],["mix.html",2,tradera]]){
   const page=await browser.newPage({viewport,serviceWorkers:"block"}),errors=[];
   page.on("pageerror",err=>errors.push(err.message));
   await page.addInitScript(({key,html})=>{
    localStorage.setItem("poketradera-auth-known","1");
    if(!sessionStorage.getItem("test-seeded")){
      sessionStorage.setItem("test-seeded","1");
      localStorage.setItem(key,JSON.stringify({returning:{page:html==="vinted.html"?"index":"vinted",ts:Date.now()},pages:{}}));
    }
   },{key,html});
   await page.route("**/*",route=>{
    const u=new URL(route.request().url()),p=u.pathname.slice(1);
    if(u.origin!==origin)return route.fulfill({status:200,body:""});
    if(p==="data/today.json")return route.fulfill({json:data([t])});
    if(p==="data/vinted.json")return route.fulfill({json:data([v])});
    if(p==="data/manual_index.json")return route.fulfill({json:{cards:{}}});
    if(p==="data/sold.json")return route.fulfill({json:{months:[]}});
    if(p.startsWith("data/"))return route.fulfill({json:{}});
    // Isolera Firebase och extern nätkommunikation; kör verklig listkod,
    // prisrendering, profil och navigering med en deterministisk prisfixture.
    if(["assets/auth-chat.js","assets/firebase-config.js","assets/realtime-bids.js","assets/stale-refresh.js","assets/members.js","assets/account-ui.js"].includes(p))
     return route.fulfill({contentType:"application/javascript",body:""});
    if(p==="assets/sold.js")return route.fulfill({contentType:"application/javascript",body:read(p)+"\nwindow.blendedValueSek=()=>({value:1577,sek:1577,label:'snitt CM+PC',detail:'CM/PC',bigGap:true,cmSek:1167,pcSek:1987});"});
    if(!fs.existsSync(path.join(root,p)))return route.fulfill({status:404,body:""});
    return route.fulfill({contentType:p.endsWith(".js")?"application/javascript":p.endsWith(".html")?"text/html; charset=utf-8":p.endsWith(".css")?"text/css":"application/octet-stream",body:read(p)});
   });
   await page.goto(origin+"/"+html+"#annons="+encodeURIComponent(url));
   try{
    await page.locator(".listing-profile").waitFor({timeout:8000});
    assert.equal(new URL(page.url()).pathname,"/"+html);
    assert.equal(await page.locator("#grid article.card:not(.profile-card)").count(),expected);
    assert.match(await page.locator(".listing-profile .quick").innerText(),/CM max(bud|pris)/);
    assert.match(await page.locator(".listing-profile .quick").innerText(),/PC vinst/);
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).returning,key),null);
    assert.deepEqual(errors,[]);
   }catch(e){console.error(html,viewport,await page.locator("#grid").innerText(),errors);throw e;}
   await page.close();
   console.log("OK",html,viewport.width,"lista, CM/PC och djuplänk före gammal flik");
  }
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
