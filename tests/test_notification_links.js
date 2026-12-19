// Offline: kör den faktiska notislogiken med mockad webbläsare/SW.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const t = "https://www.tradera.com/item/1001337/111/pikachu";
const v = "https://www.vinted.se/items/222-pikachu";
const v2 = "https://www.vinted.se/items/333-pikachu";
const bad = "https://www.vinted.se.evil.example/items/222";
function fun(code, name) {
  const match = code.match(new RegExp("^( *)function " + name + "\\([^\\n]*\\{\\n[\\s\\S]*?^\\1\\}", "m"));
  assert.ok(match, name);
  return match[0];
}
function environment(mode, isVinted) {
  const code = read(isVinted ? "assets/vinted.js" : "assets/app.js");
  const notices = [], opened = [], rows = [];
  const cards = isVinted ? [{id:2,url:v,title:"Pikachu"},{id:3,url:v2,title:"Pikachu"}] :
    [{id:1,url:t,title:"Pikachu",source:"tradera"},{id:2,url:v,title:"Pikachu",source:"vinted"}];
  const storage = {tradera:"[]",vinted:"[]"};
  const box = {prepend: row=>rows.push(row),appendChild:()=>{}};
  const Notification = function(title,opts){Object.assign(this,{title,opts,close(){}});notices.push(this);};
  Notification.permission="granted";
  const window = {Notification,location:{assign:url=>opened.push(url)}};
  if(mode==="native") window.__psgNotify=(title,body,url)=>notices.push({title,opts:{body,data:{url}}});
  const navigator = mode==="sw" ? {serviceWorker:{ready:Promise.resolve({showNotification:(title,opts)=>notices.push({title,opts})})}} : {};
  const ctx=vm.createContext({URL,window,Notification,navigator, cards, favorites:[{}], isFavorite:()=>true,isEndedCard:()=>false, MIX:true,
    SEEN_KEY:isVinted?"vinted":"tradera",VINTED_SEEN_KEY:"vinted",NOTIFIED_KEY:"notified",notified:{},
    SOURCE_LABEL:{tradera:"Tradera",vinted:"Vinted"},rawCardKey:c=>String(c.id),cardKey:c=>String(c.id),listingUrl:c=>c.url,
    $:id=>id==="favNotice"?box:{},document:{createElement:()=>({})},esc:String,
    localStorage:{getItem:key=>storage[key],setItem:(key,value)=>storage[key]=value},save:(key,value)=>storage[key]=JSON.stringify(value)});
  vm.runInContext(["notificationListingUrl","showNotice","notifyOnce","checkFavoriteNotifications"].map(name=>fun(code,name)).join("\n"),ctx);
  return {ctx,notices,opened,rows,cards};
}
(async()=>{
  for(const isVinted of [false,true]) for(const mode of ["sw","native","direct"]){
    const {ctx,notices,opened,rows,cards}=environment(mode,isVinted);
    ctx.checkFavoriteNotifications();
    await Promise.resolve();
    assert.deepEqual(notices.map(x=>x.opts.data.url),cards.map(c=>c.url), mode+" individual links");
    assert.equal(rows.length,2);
    for(let i=0;i<rows.length;i++) assert.ok(rows[i].innerHTML.includes(cards[i].url));
    ctx.checkFavoriteNotifications();
    await Promise.resolve();
    assert.equal(notices.length,2,"no repeated favorites");
    if(mode==="direct"){notices[1].onclick();assert.deepEqual(opened,[cards[1].url]);}
    ctx.notifyOnce("alarm:test","Prislarm","Pikachu",cards[0].url);
    ctx.notifyOnce("newdeal:test","Fynd","Pikachu",cards[1].url);
    ctx.notifyOnce("alarm:bad","Prislarm","Pikachu",bad);
    await Promise.resolve();
    assert.deepEqual(notices.slice(2).map(x=>x.opts.data.url),cards.map(c=>c.url));
    assert.ok(!rows.at(-1).innerHTML.includes("<a "));
    assert.equal(ctx.notificationListingUrl("javascript:alert(1)"),"");
    assert.equal(ctx.notificationListingUrl("http://www.tradera.com/item/1"),"https://www.tradera.com/item/1");
  }
  const handlers={},opened=[];
  let focused=0, matched=0;
  vm.runInNewContext(read("sw.js"),{URL,self:{addEventListener:(name,fn)=>handlers[name]=fn},
    clients:{openWindow:url=>{opened.push(url);return Promise.resolve();},
      matchAll:()=>{matched++;return Promise.resolve([{focus:()=>{focused++;}}]);}}});
  async function click(url){
    let done,closed=false;
    handlers.notificationclick({notification:{data:{url},close:()=>closed=true},waitUntil:p=>done=p});
    assert.ok(closed);await done;
  }
  await click(t);await click(v);
  assert.deepEqual(opened,[t,v]);assert.equal(matched,0);
  await click(bad);await click(undefined);
  assert.equal(focused,2);assert.deepEqual(opened,[t,v]);
  const native=read("android/app/src/main/java/se/pokescalpergang/app/MainActivity.java");
  assert.ok(native.includes('body + ":" + url, title, body, url'));
  assert.ok(/if \(extra != null && extra\.startsWith\("http"\)\) \{[\s\S]*?web\.loadUrl\(extra\);\s*\} else if \(saved != null\)/.test(native));
  console.log("OK: individuella favoritnotiser, prislarm, fynd, URL-validering och SW-klick (Tradera/Mix/Vinted, tre transportvägar)");
})().catch(err=>{console.error(err);process.exitCode=1;});
