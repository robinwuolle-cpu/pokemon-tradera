const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
(async () => {
  const browser = await chromium.launch({...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}),args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:844}});
      await page.route("https://example.test/**", route=>route.fulfill({body:"<html></html>",contentType:"text/html"}));
      await page.goto("https://example.test/");
      await page.setContent('<main id="cards"></main>');
      await page.addStyleTag({path:path.resolve("assets/style.css")});
      await page.evaluate(() => {
        let user = {uid:"a",displayName:"A"};
        const records = {};
        let listener;
        const publish = () => listener?.({docs:Object.entries(records).map(([id,f])=>({id,data:()=>structuredClone(f)}))});
        window.setUser = uid => {user={uid,displayName:uid};document.dispatchEvent(new CustomEvent("poketradera-auth"));};
        window.flagRecords = records;
        window.poketraderaFirebase=()=>({db:{},user,fb:{
          collection:(_db,c)=>c,query:c=>c,limit:()=>1000,
          doc:(_db,c,id)=>id,serverTimestamp:()=>1,
          onSnapshot:(c,cb)=>{if(c==="matchFlags"){listener=cb;publish();}else cb({docs:[]});return()=>{};},
          runTransaction:async(_db,fn)=>{await fn({
            get:async id=>({exists:()=>!!records[id],data:()=>structuredClone(records[id])}),
            set:(id,d)=>{records[id]=structuredClone(d)},
            update:(id,d)=>{records[id]={...records[id],...structuredClone(d)}}
          });publish();}
        }});
        window.cardInfo={source:"tradera",id:"123",title:"Testkort",url:"https://www.tradera.com/item/123",matchName:"Test",matchLabel:"1/2"};
      });
      // subscribe() emits synchronously in this mocked environment.
      await page.addScriptTag({path:path.resolve("assets/corrections.js")});
      await page.evaluate(()=>{
        const draw=()=>document.querySelector("#cards").innerHTML=
          '<article class="card" data-key="123"><div class="imgwrap"><div class="title card-title-top"><a href="'+cardInfo.url+'">Testkort</a></div><div class="noimg">🃏</div><button class="star">★</button>'+
          PokeCorrections.flagBadgeFor("tradera","123","123",true,cardInfo)+'</div><div class="body"><div class="quick">Pris</div></div></article>';
        document.addEventListener("poketradera-corrections",draw);draw();
      });
      await page.addScriptTag({path:path.resolve("assets/listing-profile.js")});
      const list = page.locator("#cards [data-match-flag]");
      await list.click();
      await page.waitForFunction(()=>document.querySelector("#cards [data-match-flag]").getAttribute("aria-pressed")==="true");
      assert.equal(await list.locator(".match-flag-count").textContent(),"1");
      await page.evaluate(()=>setUser("b"));
      assert.equal(await list.getAttribute("aria-pressed"),"false");
      await list.click();
      await page.waitForFunction(()=>document.querySelector("#cards .match-flag-count")?.textContent==="2");
      await page.locator("#cards .card-title-top a").click();
      const profile = page.locator(".listing-profile [data-match-flag]");
      assert.equal(await profile.getAttribute("aria-pressed"),"true");
      await profile.click();
      await page.waitForFunction(()=>document.querySelector(".listing-profile .match-flag-count")?.textContent==="1");
      assert.equal(await list.getAttribute("aria-pressed"),"false");
      assert.deepEqual(await page.evaluate(()=>flagRecords.tradera_123.voterUids),["a"]);
      await page.evaluate(()=>setUser("a"));
      await page.waitForFunction(()=>document.querySelector(".listing-profile [data-match-flag]").getAttribute("aria-pressed")==="true");
      await profile.click();
      await page.waitForFunction(()=>!document.querySelector(".listing-profile .match-flag-count"));
      assert.deepEqual(await page.evaluate(()=>flagRecords.tradera_123.voterUids),[]);
      assert.equal(await list.getAttribute("aria-pressed"),"false");
      const bounds=await profile.boundingBox();
      assert.ok(bounds.width>=44 && bounds.height>=44);
      await page.close();
      console.log("Flag toggle browser "+width+" OK");
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
