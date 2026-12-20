// Private per-account data. Only the authenticated UID's document is read.
// Legacy device data is imported explicitly; it is never attached to a different
// member automatically. No paid Cloud Functions or Storage bucket is required.
(function (root) {
  "use strict";
  const LEGACY = {favorites:"pokemon-tradera-favorites-v1", owned:"pokemon-owned-v1", watches:"pokemon-setwatch-v1"};
  const FLAGS = {favoriteMatches:true, priceAlarms:true, newDeals:true, endingSoon:true};
  const empty = () => ({favorites:[], owned:[], watches:[], preferences:{...FLAGS}, profile:{name:"",avatar:""}});
  const fields = Object.keys(empty());
  const norm = s => String(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const id = (field, item) => field==="favorites" ? norm(item.keyword) : field==="watches" ? norm(item.set) : item.key;
  const cleanText = (s,max) => typeof s==="string" ? s.trim().slice(0,max) : "";
  const safeAvatar = s => typeof s==="string" && s.length<=60000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) ? s : "";
  function clean(field, raw) {
    if(field==="preferences") return Object.fromEntries(Object.keys(FLAGS).map(k=>[k,typeof raw?.[k]==="boolean"?raw[k]:FLAGS[k]]));
    if(field==="profile") return {name:cleanText(raw?.name,60),avatar:safeAvatar(raw?.avatar)};
    const map=new Map();
    for(const v of Array.isArray(raw)?raw:[]){
      if(!v || typeof v!=="object")continue;
      let item;
      if(field==="favorites") item={keyword:cleanText(v.keyword,300),addedAt:Number.isFinite(v.addedAt)?v.addedAt:0};
      if(field==="watches") item={set:cleanText(v.set,100),maxSek:Number.isFinite(v.maxSek)&&v.maxSek>0?v.maxSek:null,addedAt:Number.isFinite(v.addedAt)?v.addedAt:0};
      if(field==="owned") item={key:cleanText(v.key,500),name:cleanText(v.name,300),setName:cleanText(v.setName,200),label:cleanText(v.label,80),idProduct:Number.isSafeInteger(v.idProduct)&&v.idProduct>0?v.idProduct:null};
      if(item && id(field,item))map.set(id(field,item),item);
    }
    return [...map.values()];
  }
  function decode(raw) {
    const out=empty();
    for(const f of fields) {
      try { out[f]=clean(f,JSON.parse(raw?.[f]||"null")); } catch {}
    }
    return out;
  }
  function encode(state) {
    const out={};
    for(const f of fields) {
      const json=JSON.stringify(clean(f,state[f]));
      // Strict byte limit avoids hitting Firestore's document limit even with Unicode.
      if(new TextEncoder().encode(json).length> (f==="profile"?65000:120000))throw Error("Kontolagringen är full. Ta bort något och försök igen.");
      out[f]=json;
    }
    return out;
  }
  function diff(field,before,after) {
    if(Array.isArray(before)) {
      const b=new Map(before.map(x=>[id(field,x),x])), a=new Map(after.map(x=>[id(field,x),x]));
      return {field,remove:[...b.keys()].filter(k=>!a.has(k)),put:[...a].filter(([k,v])=>!b.has(k)||JSON.stringify(b.get(k))!==JSON.stringify(v)).map(([,v])=>v)};
    }
    return {field,patch:Object.fromEntries(Object.entries(after).filter(([k,v])=>before[k]!==v))};
  }
  function apply(state,ops) {
    const out={...state};
    for(const op of ops) {
      const f=op.field;
      if(op.patch)out[f]=clean(f,{...out[f],...op.patch});
      else {
        const map=new Map(out[f].map(x=>[id(f,x),x]));
        for(const k of op.remove)map.delete(k);
        for(const x of op.put)map.set(id(f,x),x);
        out[f]=[...map.values()];
      }
    }
    return out;
  }
  function watchLimit(profile){return profile?.status!=="suspended"&&["premium","owner","admin"].includes(profile?.role)?50:3;}
  function watchFits(before,after,limit){
    const old=new Set(before.map(x=>id("watches",x)));
    return after.length<=limit||after.every(x=>old.has(id("watches",x)));
  }
  function changed(op){ return op.patch?Object.keys(op.patch).length:op.remove.length+op.put.length; }
  const pure={empty,clean,decode,encode,diff,apply,changed,id,watchLimit,watchFits};
  if(typeof module!=="undefined"&&module.exports)module.exports=pure;
  if(!root?.document)return;
  let uid="", generation=0, unsub=null, ready=false, server=empty(), queue=[], saving=false, err="", ref=null, ctx=null, timer=null, snapshotVersion=0;
  const current=()=>apply(server,queue);
  const limit=()=>watchLimit(root.poketraderaMembership?.()?.profile);
  const event=()=>root.document.dispatchEvent(new CustomEvent("poke-account"));
  const status=()=>({uid,ready,saving:saving||queue.length>0,error:err,pending:queue.length});
  const read=(field)=>JSON.parse(JSON.stringify(current()[field]));
  const pref=k=>ready && read("preferences")[k]===true;
  const legacy=()=>{
    const out=empty();let count=0;
    for(const [f,k] of Object.entries(LEGACY)) {
      try{out[f]=clean(f,JSON.parse(localStorage.getItem(k)||"[]"));count+=out[f].length;}catch{}
    }
    let old=false;
    try{const value=localStorage.getItem("pokemon-newdeal-notify-v1");if(value!==null){old=true;out.preferences.newDeals=value!=="0";}}catch{}
    return {data:out,count,hasPreference:old};
  };
  function reset(){
    generation++;if(unsub)unsub();unsub=null;clearTimeout(timer);timer=null;
    uid="";ready=false;server=empty();queue=[];saving=false;err="";ref=null;ctx=null;
    event();
  }
  function connect(){
    const x=root.poketraderaFirebase?.(), m=root.poketraderaMembership?.();
    const next=x?.user?.uid||"";
    if(!next||m?.blocked){if(uid)reset();return;}
    if(uid===next)return;
    if(uid)reset();
    if(!m?.verified)return;
    reset();uid=next;ctx=x;const g=generation;
    ref=x.fb.doc(x.db,"accountData",uid);
    // Only confirmed, server-backed snapshots activate the account data.
    unsub=x.fb.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if(g!==generation||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
      server=decode(snap.exists()?snap.data():null);snapshotVersion++;ready=true;
      if(!queue.length)err="";
      event();
    },()=>{
      if(g!==generation)return;
      ready=false;err="Kontosynk kunde inte ansluta. Ladda om sidan eller försök igen senare.";
      event();
    });
    event();
  }
  async function flush(){
    if(!ready||saving||!queue.length)return;
    const g=generation,x=ctx,r=ref,ops=queue.slice(),version=snapshotVersion;
    saving=true;err="";event();
    try {
      const result=await x.fb.runTransaction(x.db,async tx=>{
        const snap=await tx.get(r);
        const previous=decode(snap.exists()?snap.data():null);
        const next=apply(previous,ops);
        if(!watchFits(previous.watches,next.watches,limit()))throw Error("Setbevakningstaket är nått");
        tx.set(r,{...encode(next),updatedAt:x.fb.serverTimestamp()});
        return next;
      });
      if(g!==generation)return;
      // A newer confirmed snapshot may have arrived while committing. Keep it
      // authoritative if it did; otherwise apply the committed deltas locally.
      if(snapshotVersion===version)server=result;
      queue.splice(0,ops.length);
      saving=false;event();if(queue.length)schedule();
    }catch(e){
      if(g!==generation)return;
      saving=false;err="Ändringar är inte synkroniserade. Kontrollera internet och tryck Försök igen.";
      event();
    }
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(flush,250);}
  function write(field,value){
    if(!fields.includes(field)||!ready){
      root.alert("Ditt konto är inte redo att spara ännu. Öppna Mitt konto och kontrollera synkstatus.");return false;
    }
    const before=current(), next=clean(field,value), op=diff(field,before[field],next);
    if(field==="watches"&&!watchFits(before.watches,next,limit())){root.alert("Du har nått ditt tak på "+limit()+" setbevakningar. Ta bort en befintlig bevakning först.");return false;}
    if(!changed(op))return true;
    try{encode(apply(before,[op]));}catch(e){root.alert(e.message);return false;}
    queue.push(op);err="";event();schedule();return true;
  }
  function importLegacy(){
    if(!ready)return false;
    const {data,hasPreference}=legacy(), before=current();
    const ops=[];
    for(const f of Object.keys(LEGACY)){
      const map=new Map(before[f].map(x=>[id(f,x),x]));
      for(const x of data[f])if(!map.has(id(f,x))&&(f!=="watches"||map.size<limit()))map.set(id(f,x),x);
      if(f==="watches"&&data[f].some(x=>!map.has(id(f,x))))root.alert("Alla tidigare setbevakningar ryms inte i ditt medlemstak ("+limit()+"). De övriga finns kvar lokalt och kan importeras senare.");
      ops.push(diff(f,before[f],[...map.values()]));
    }
    if(hasPreference)ops.push(diff("preferences",before.preferences,{...before.preferences,newDeals:data.preferences.newDeals}));
    try{encode(apply(before,ops));}catch(e){root.alert(e.message);return false;}
    queue.push(...ops.filter(changed));event();schedule();return true;
  }
  // Old pending changes are never applied to a different account.
  root.addEventListener("online",()=>{if(queue.length)schedule();});
  root.addEventListener("beforeunload",e=>{if(queue.length){e.preventDefault();e.returnValue="";}});
  root.document.addEventListener("poketradera-auth",connect);
  root.document.addEventListener("poketradera-member",connect);
  function whenReady(){
    if(ready)return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const cleanup=()=>{clearTimeout(timeout);root.document.removeEventListener("poke-account",check);};
      const check=()=>{if(ready){cleanup();resolve();}else if(err){cleanup();reject(Error(err));}};
      const timeout=setTimeout(()=>{cleanup();reject(Error("Logga in och försök igen när kontosynken är redo."));},20000);
      root.document.addEventListener("poke-account",check);check();
    });
  }
  root.PokeAccount={read,write,pref,status,legacy,importLegacy,whenReady,retry:flush,hasPending:()=>queue.length>0};
})(typeof window==="undefined"?null:window);
