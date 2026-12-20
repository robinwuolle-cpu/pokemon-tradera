// Isolerad browserregression: riktig profilmodul + CSS + bildnavigation,
// syntetiska annonser. Ingen inloggning, riktiga köp eller nätanrop.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");
const img=color=>"data:image/svg+xml;base64,"+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="245" height="342"><rect width="245" height="342" fill="'+color+'" stroke="white" stroke-width="8"/></svg>').toString("base64");
const slides=[{src:img("blue"),label:"Säljarens foto 1 av 2",seller:true},{src:img("red"),label:"Säljarens foto 2 av 2",seller:true}];
const encoded=encodeURIComponent(JSON.stringify(slides));
const esc=s=>s.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
 for(const [width,height] of [[320,700],[390,844],[1280,900]]) {
   const page=await browser.newPage({viewport:{width,height}});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   const url="https://www.vinted.se/items/12345";
   const shareUrl="https://pokex.test/vinted.html#annons="+encodeURIComponent(url);
   const short="Pikachu 054/128 Reverse Holo — mycket lång rubrik för kontroll av radbrytning";
   const full=short+", varumärke: Pokémon, skick: Mycket bra, 199 kr";
   const card=(title,href,multi=true)=>`<article class="card" data-key="1"><div class="imgwrap" data-gallery-slides="${encoded}" data-gallery-index="0"><div class="title card-title-top"><a href="${href}" title="${esc(title)}">${esc(title)}</a></div><img class="cardimg" src="${slides[0].src}" alt="Kort"><button class="star">★</button>${multi?'<button class="gallery-arrow prev" data-gallery-prev>‹</button><button class="gallery-arrow next" data-gallery-next>›</button><span class="gallery-count" data-gallery-count>1/2 · Säljarens foto 1 av 2</span>':""}<div class="small imgcredit imgcredit-overlay">Säljarens foto · <a href="${href}">öppna ↗</a></div></div><div class="body"><div class="quick">Pris: 199 kr</div><div class="card-details" hidden>Prisdetaljer</div><a class="bid-btn" href="${href}">Till annonsen ↗</a></div></article>`;
   await page.route("https://pokex.test/**",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:`<!doctype html><html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main id="grid">${card(full,url)}${card("Charizard 4/102, skick: VG","https://www.tradera.com/item/1001337/23456",false)}</main></html>`}));
   await page.goto("https://pokex.test/");
   await page.addStyleTag({content:read("assets/style.css")});
   await page.addScriptTag({content:read("assets/upgrades10.js")});
   await page.addScriptTag({content:read("assets/listing-profile.js")});
   await page.locator("#grid article").first().locator(".card-title-top a").click();
   await page.locator(".listing-profile img").waitFor();
   assert.equal(await page.locator(".profile-title").innerText(),short);
   assert.equal(await page.locator(".listing-profile .card-title-top").count(),0);
   const layout=await page.evaluate(()=>{
     const get=s=>document.querySelector(s), b=s=>get(s).getBoundingClientRect();
     const t=b(".profile-title"),i=b(".listing-profile img"),c=b(".profile-gallery-controls"),f=b(".listing-profile-foot");
     return {titleAbove:t.bottom<=i.top+1,controlsBelow:c.top>=i.bottom-1,
       contain:get(".listing-profile img").style.objectFit||getComputedStyle(get(".listing-profile img")).objectFit,
       noOverflow:get(".listing-profile-box").scrollWidth<=innerWidth,
       footerVisible:f.bottom<=innerHeight+1, imageHeight:i.height};
   });
   assert.ok(layout.titleAbove&&layout.controlsBelow&&layout.noOverflow&&layout.footerVisible&&layout.imageHeight>100,JSON.stringify(layout));
   assert.equal(layout.contain,"contain");
   await page.locator(".listing-profile [data-gallery-next]").click();
   await page.waitForFunction(src=>document.querySelector(".listing-profile img").src===src,slides[1].src);
   assert.match(await page.locator(".listing-profile [data-gallery-count]").innerText(),/^2\/2/);
   await page.locator(".listing-profile [data-gallery-prev]").click();
   await page.waitForFunction(src=>document.querySelector(".listing-profile img").src===src,slides[0].src);
   await page.locator(".listing-profile img").click();
   await page.locator(".photo-gallery").waitFor();
   await page.locator(".photo-gallery-close").click();
   await page.locator(".photo-gallery").waitFor({state:"detached"});
   await page.evaluate(()=>{Object.defineProperty(navigator,"share",{configurable:true,value:async d=>{window.shared=d;}});});
   await page.locator(".profile-share").click();
   assert.deepEqual(await page.evaluate(()=>window.shared),{title:short,url:shareUrl});
   await page.evaluate(()=>{Object.defineProperty(navigator,"share",{configurable:true,value:undefined});Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.copied=text;}}});});
   await page.locator(".profile-share").click();
   assert.equal(await page.evaluate(()=>window.copied),shareUrl);
   assert.equal(await page.locator(".profile-share-status").innerText(),"Länken kopierades.");
   await page.evaluate(()=>{Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("blocked");}}});});
   await page.locator(".profile-share").click();
   assert.equal(await page.locator(".profile-share-copy").inputValue(),shareUrl);
   assert.equal(await page.locator(".profile-share-copy").isVisible(),true);
   await page.evaluate(()=>{Object.defineProperty(navigator,"share",{configurable:true,value:async()=>{throw new DOMException("cancel","AbortError");}});});
   await page.locator(".profile-share").click();
   assert.equal(await page.locator(".profile-share-copy").isVisible(),false);
   await page.locator(".listing-profile-close").click();
   await page.locator(".listing-profile").waitFor({state:"detached"});
   await page.waitForFunction(()=>!history.state?.listingProfile);
   await page.locator("#grid article").nth(1).locator(".card-title-top a").click();
   assert.equal(await page.locator(".profile-title").innerText(),"Charizard 4/102, skick: VG");
   assert.equal(await page.locator(".listing-profile .imgcredit").innerText(),"Säljarens foto");
   assert.equal(await page.locator(".listing-profile .imgcredit-overlay").count(),0);
   assert.deepEqual(errors,[]);
   console.log(`PASS ${width}x${height}: rubrik/bild, pilar, zoom, native share, kopiering, fallback, avbryt och Tradera-rubrik`);
   await page.close();
 }
 } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
