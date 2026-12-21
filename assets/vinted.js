(() => {
  "use strict";
  // Vinted-fliken likriktad med Tradera-fliken (assets/app.js): samma
  // kort, flikar och verktyg, anpassat för fastpris (ingen sluttid,
  // inget bud, frakt okänd, totalpris inkl. köparskydd).
  // Märkningar/skick/manuella matchningar sparas per annons-id i egna
  // localStorage-nycklar; favoritsökorden delas med Tradera-fliken.
  const $ = id => document.getElementById(id);
  const KIND = {ungraded:"Ograderat",graded:"Graderat",sealed:"Förseglat",lot:"Lot/samling"};
  const catOf=c=>window.PokeCategory?.categoryOf(c)||c.kind;
  const isNonSingle=c=>!!window.PokeCategory?.isNonSingle(c);
  const kindLabel=c=>window.PokeCategory?.label(c)||KIND[c.kind]||"Osäkert";
  const METHOD = {"promo-code":"promo",number:"nummer/set",promo:"promo","set+number":"set+nummer","set+name":"set+namn", "name+number":"namn+nummer","japanese-promo":"japansk promo",name:"namn",manual:"manuellt av dig"};
  const kr = n => n == null || !Number.isFinite(n) ? "–" : Math.round(n).toLocaleString("sv-SE") + " kr";
  const format = (n, currency="SEK") => typeof n === "number" && Number.isFinite(n)
    ? new Intl.NumberFormat("sv-SE",{style:"currency",currency,maximumFractionDigits:2}).format(n) : "–";
  const esc = s => { const d=document.createElement("div"); d.textContent=s??""; return d.innerHTML.replace(/"/g,"&quot;"); };
  const safeUrl = (value, hosts) => {
    try { const u=new URL(value);
      return u.protocol==="https:" && hosts.includes(u.hostname) && !u.username && !u.password ? u.href : null;
    } catch { return null; }
  };
  const vintedHosts=["www.vinted.se","vinted.se"];
  const imageHosts=["assets.tcgdex.net","images.pokemontcg.io","cardcorpus.com","www.cardcorpus.com","assets.cardcorpus.com","cdn.cardcorpus.com","img.cardcorpus.com","raw.githubusercontent.com"];
  // Säljarens garderob filtrerad på Pokémon (Robin: se alla
  // säljarens Pokémonkort via länken). Bara verifierad member-URL.
  const sellerCardsUrl=c=>{ try{const u=new URL(c?.sellerUrl||"");
      if(u.protocol!=="https:"||!vintedHosts.includes(u.hostname)
        ||!/^\/member\/\d+(?:-[^/]+)?\/?$/.test(u.pathname))return null;
      u.search="?search_text=Pok%C3%A9mon"; return u.href;
    }catch{return null;} };
  const sellerImageUrl=value=>{ try{const u=new URL(value);
      return u.protocol==="https:"&&(u.hostname==="vinted.net"||u.hostname.endsWith(".vinted.net"))&&!u.username&&!u.password?u.href:null;
    }catch{return null;} };
  const PAGE=60; let shown=PAGE, cards=[], view="all", eurSek=11; const expandedCards=new Set();
  const store=(k,f)=>{ try{return JSON.parse(localStorage.getItem(k))||f;}catch{return f;} };
  const save=(k,v)=>{ try{localStorage.setItem(k,JSON.stringify(v));return true;}
    catch{ try{const slim={};for(const [kk,vv] of Object.entries(v||{})){
        if(vv&&typeof vv==="object"){const c={...vv};delete c.bidHistory;
          if(c.card&&typeof c.card==="object"){c.card={...c.card};delete c.card.bidHistory;}
          slim[kk]=c;}else slim[kk]=vv;}
      localStorage.setItem(k,JSON.stringify(slim));return true;}
      catch{const el=document.getElementById("status");
        if(el)el.textContent="⚠️ Kunde inte spara märkningar/skick (webbläsarens lagring är full) — avmarkera gamla kort.";
        return false;} } };
  // Märkningar/skick försvann (Robin 2026-12-18, reproducerat):
  // (1) loadVinted rensade skick/märkningar för annonser som lämnat
  // katalogen (topp 600 roterar) vid 5-minutersuppdateringen.
  // (2) Vyn läste localStorage en gång och skrev hela minneskopian
  // tillbaka — en gammal vy/flik skrev över nya märkningar från
  // Mix/Tradera. Fix: rensa aldrig för att annonsen lämnat datan,
  // slå alltid ihop med localStorage före skrivning (borttagningar
  // här respekteras via tombstones), läs in vid storage-event/fokus.
  const tombstones={marks:new Set(),markedCards:new Set(),conditions:new Set(),
    manual:new Set(),favorites:new Set()};
  const mergeStored=(stored,memory,deleted)=>{const out={...(stored||{})};
    for(const k of deleted||[])delete out[k];return {...out,...(memory||{})};};
  try{navigator.storage?.persist?.().catch(()=>{});}catch{}
  const MARKS_KEY="pokemon-vinted-marks-v1", MARKED_KEY="pokemon-vinted-marked-cards-v1";
  const MANUAL_KEY="pokemon-vinted-manual-matches-v1", CONDITIONS_KEY="pokemon-vinted-conditions-v1";
  const FAV_KEY="pokemon-tradera-favorites-v1", SEEN_KEY="pokemon-vinted-seen-ids-v1";
  let marks=store(MARKS_KEY,{}), markedCards=store(MARKED_KEY,{});
  let manualMatches=store(MANUAL_KEY,{}), conditions=store(CONDITIONS_KEY,{});
  let favorites=store(FAV_KEY,[]);
  function syncStoresFromStorage(){
    marks=mergeStored(store(MARKS_KEY,{}),marks,tombstones.marks);
    markedCards=mergeStored(store(MARKED_KEY,{}),markedCards,tombstones.markedCards);
    conditions=mergeStored(store(CONDITIONS_KEY,{}),conditions,tombstones.conditions);
    manualMatches=mergeStored(store(MANUAL_KEY,{}),manualMatches,tombstones.manual);
    const seenKw=new Set();
    favorites=[...store(FAV_KEY,[]),...favorites].filter(f=>{
      if(!f||!f.keyword)return false;const k=normText(f.keyword);
      if(tombstones.favorites.has(k)||seenKw.has(k))return false;
      seenKw.add(k);return true;});
  }
  const saveMarks=()=>{syncStoresFromStorage();save(MARKS_KEY,marks);save(MARKED_KEY,markedCards);};
  const saveConditions=()=>{syncStoresFromStorage();save(CONDITIONS_KEY,conditions);};
  const saveManual=()=>{syncStoresFromStorage();save(MANUAL_KEY,manualMatches);};
  const saveFavorites=()=>{syncStoresFromStorage();save(FAV_KEY,favorites);};
  const cardKey=c=>String(c.id??c.url??c.title);
  const markOf=c=>marks[cardKey(c)]||"";
  const manualOf=c=>window.PokeCorrections?.adminEntry?.("vinted",c.id)||manualMatches[cardKey(c)]||
    (window.PokeCorrections?window.PokeCorrections.greenEntry("vinted",c.id):null);
  const correctionBadge=c=>window.PokeCorrections
    ?window.PokeCorrections.badgeFor("vinted",c.id,cardKey(c)):"";
  // Flaggning av felaktig matchning (Robin 2026-12-20): medlem+
  // flaggar, admin/ägare granskar; accepterad flagga spärrar pris.
  const exactMatch=c=>{const cm=c.cardmarket;
    return !!cm&&cm.confidence==="exact"&&Number.isInteger(cm.idProduct)&&
      (cm.candidates===1||cm.productMatch==="verified-id"||cm.productMatch==="manual")&&!isNonSingle(c);};
  const flagBlocked=c=>!!(window.PokeCorrections&&
    window.PokeCorrections.flagBlocksCard("vinted",c.id,c.cardmarket));
  const flagBadge=c=>window.PokeCorrections
    ?window.PokeCorrections.flagBadgeFor("vinted",c.id,cardKey(c),
      exactMatch(c),{source:"vinted",id:c.id,title:c.title,url:c.url,
        matchName:c.cardmarket?.name||"",
        matchLabel:c.cardmarket?.cardNumber||""}):"";
  const CONDITIONS=[["poor","Poor",0.25],["played","Played",0.40],["light-played","Light Played",0.55],
    ["good","Good",0.70],["excellent","Excellent",0.85],["near-mint","Near Mint",0.95],["mint","Mint",1.00]];
  const CONDITION_LABEL=Object.fromEntries(CONDITIONS.map(([v,l])=>[v,l]));
  const CONDITION_FACTOR=Object.fromEntries(CONDITIONS.map(([v,,f])=>[v,f]));
  const conditionOf=c=>CONDITION_LABEL[conditions[cardKey(c)]]?conditions[cardKey(c)]:"";
  // Skick bedöms bara i annonsprofilen (Robin 2026-12-20), se app.js.
  const setCondition=(c,value)=>{const k=cardKey(c);
    if(CONDITION_LABEL[value]){conditions[k]=value;tombstones.conditions.delete(k);}
    else{delete conditions[k];tombstones.conditions.add(k);}
    saveConditions();render(k);};
  window.PokeCondition={options:CONDITIONS,
    setByKey(key,value){const c=visibleCards().find(x=>cardKey(x)===key);
      if(c)setCondition(c,value);return !!c;}};
  const basePriceSek=c=>{const b=window.blendedValueSek?window.blendedValueSek(c):null;
    return b?b.value:c.normalPriceSek;};
  const effectivePriceSek=c=>{const base=basePriceSek(c);
    return base==null?null:(conditionOf(c)?Math.round(base*CONDITION_FACTOR[conditionOf(c)]):base);};
  const totalSek=c=>Number.isFinite(c.buyerTotalPriceSek)&&c.buyerTotalPriceSek>=c.currentPriceSek?c.buyerTotalPriceSek:null;
  const isMatched=c=>{const cm=c.cardmarket;
    // Japanskt: exakt identitet + japanskt värde (blendedValueSek
    // ur japanska källor) räcker, Cardmarket-produkt kan saknas.
    if(window.pcIsJapanese&&window.pcIsJapanese(c))
      return c.kind==="ungraded"&&!isNonSingle(c)&&!c.suspect&&
        !c.priceUncertain&&!(cm&&cm.priceUncertain)&&!flagBlocked(c)&&
        ((cm&&cm.language==="ja"&&cm.confidence==="exact"&&cm.candidates===1)||
         (window.pcJapaneseEntry&&!!window.pcJapaneseEntry(c)))&&
        Number.isFinite(basePriceSek(c));
    // Shadowless/1st edition: exakt identitet + PC-variantpris.
    if(window.pcVariantExact&&window.pcVariantExact(c))
      return c.kind==="ungraded"&&!isNonSingle(c)&&!flagBlocked(c)&&
        Number.isFinite(basePriceSek(c));
    return !!cm&&cm.confidence==="exact"&&Number.isInteger(cm.idProduct)&&
      (cm.candidates===1||cm.productMatch==="verified-id"||cm.productMatch==="manual")&&
      c.kind==="ungraded"&&!isNonSingle(c)&&!c.suspect&&!c.priceUncertain&&!cm.priceUncertain&&Number.isFinite(c.normalPriceSek)&&!flagBlocked(c);};
  // Maxpris för 35 % profit: (skick)pris/1,35 EXKLUSIVE FRAKT (frakt
  // okänd på Vinted); jämförs mot total inkl. köparskydd.
  const maxPriceSek=c=>{ if(!isMatched(c)) return null;
    const m=Math.floor(effectivePriceSek(c)/1.35); return m>0?m:null; };
  // Siffrorna kortet skriver ut, för värde-/maxprissorteringen:
  // exakt ograderat ur snittet, exakt graderat ur betygstabellen,
  // osäkert får ingen siffra och hamnar sist.
  const gradedValueSek=c=>{ if(isMatched(c)||c.kind!=="graded"||
      isNonSingle(c)||c.suspect||flagBlocked(c))return null;
    const cm=c.cardmarket;
    const pcShow=(!!cm&&cm.confidence==="exact"&&
      Number.isInteger(cm.idProduct)&&(cm.candidates===1||
      cm.productMatch==="verified-id"||cm.productMatch==="manual"))||
      (window.pcIsJapanese&&window.pcIsJapanese(c));
    return pcShow&&window.pcGradedSek
      ?(window.pcGradedSek(c)?.value??null):null; };
  const displayValueSek=c=>isMatched(c)?effectivePriceSek(c)
    :gradedValueSek(c);
  const displayMaxSek=c=>{const mp=maxPriceSek(c); if(mp!=null)return mp;
    const v=displayValueSek(c);
    return v!=null?Math.floor(v/1.35):null; };
  // Utfall vid nuvarande pris (Robin 2026-12-20, som app.js):
  // värde minus pris just nu, före frakt (frakt okänd på
  // Vinted). Negativt = potentiell förlust med kr och %;
  // % på kostnaden, samma bas som 35 %-definitionen.
  const outcomeAtPrice=(value,price)=>{
    if(value==null||price==null)return null;
    const amount=Math.round(value-price);
    return {amount,cost:price,
      pct:price>0?Math.round(amount/price*100):null};};
  const outcomeText=o=>o.amount<0?"−"+kr(-o.amount):kr(o.amount);
  const outcomePctText=o=>o.pct==null?""
    :`${o.amount<0?"−":"+"}${Math.abs(o.pct)}%`;
  // Potentiell vinst/förlust som kortet visar: utfallet vid
  // nuvarande pris före frakt. null = ingen exakt matchning.
  // Delas av kortet, säljarpanelen och vinstsorteringen.
  const potentialProfitSek=c=>{ if(!isMatched(c))return null;
    const o=outcomeAtPrice(effectivePriceSek(c),
      totalSek(c)??c.currentPriceSek);
    return o?o.amount:null; };
  const effDiffPct=c=>{ const p=effectivePriceSek(c),t=totalSek(c);
    return p&&t!=null?Math.round((t/p-1)*100):null; };
  // Avvikelsekontroll trend/30-dagars (speglar price_basis_eur).
  const priceBasisEur=(trend,avg30)=>{
    const vals=[trend,avg30].filter(v=>typeof v==="number"&&v>0);
    if(!vals.length) return {eur:null,uncertain:false};
    if(vals.length===2){const lo=Math.min(...vals),hi=Math.max(...vals);
      if(lo<0.10&&hi>=0.10) return {eur:hi,uncertain:false};
      if(hi/lo>10) return {eur:null,uncertain:true};}
    return {eur:(typeof avg30==="number"&&avg30>0)?avg30:trend,uncertain:false};};
  function applyManual(c){
    const admin=window.PokeCorrections?.adminEntry?.("vinted",c.id);
    const fields=["cardmarket","normalPriceSek","suspect","priceUncertain","cardImage","cardImageStandard","cardImageFallback"];
    if(c._adminMatchBase){
      for(const k of fields)if(Object.hasOwn(c._adminMatchBase,k))c[k]=c._adminMatchBase[k];else delete c[k];
      if(!admin)delete c._adminMatchBase;
    }
    if(admin&&!c._adminMatchBase)c._adminMatchBase=Object.fromEntries(fields.filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]]));
    const m=manualOf(c); if(!m) return c;
    const holo=/holo/i.test(c.title||"");
    const trend=holo&&m.trendHoloEur?m.trendHoloEur:m.trendEur;
    const avg30=holo&&m.trendHoloEur?m.avg30HoloEur:m.avg30Eur;
    c.cardmarket={name:m.name,setName:m.setName,setId:m.setId,cardNumber:m.label,
      method:"manual",candidates:1,confidence:"exact",productMatch:"manual",
      idProduct:m.idProduct,trendEur:trend,avg30Eur:avg30};
    const basis=priceBasisEur(trend,avg30);
    c.priceUncertain=basis.uncertain;
    if(basis.uncertain) c.cardmarket.priceUncertain=true;
    c.normalPriceSek=basis.eur?Math.round(basis.eur*eurSek):null;
    c.suspect=null;
    if(m.cardImage){c.cardImage=m.cardImage;c.cardImageStandard=!!m.cardImageStandard;c.cardImageFallback=null;}
    return c;
  }
  // Manuellt matchat pris: uppdatera från färskt manual_index vid
  // varje hämtning i stället för fryst localStorage-pris.
  async function refreshManualPrices(){
    try{
      const r=await fetch("data/manual_index.json",{cache:"no-store"});
      if(!r.ok) return;
      const data=await r.json();
      if(window.pcSetSection) window.pcSetSection(data.pricecharting);
      const idx=data.cards||{}; let changed=false;
      for(const m of Object.values(manualMatches)){
        if(!m||!m.setId) continue;
        const lid=String(m.label||"").split("/")[0];
        const e=idx[`${m.setId}|${lidKey(lid)}`]; if(!e) continue;
        const [name,setName,label,idProduct,trendEur,avg30Eur,
               trendHoloEur,avg30HoloEur,cardImage,cardImageStandard]=e;
        Object.assign(m,{name,setName,label,idProduct,trendEur,avg30Eur,
          trendHoloEur,avg30HoloEur,cardImage,cardImageStandard});
        changed=true;}
      if(changed) saveManual();
    }catch{}
  }
  // Manuell kopia (annons som lämnat datan) frös vid
  // matchningstillfället: saknade den säljarfoto då visade kortet
  // platshållaren för alltid (Gyarados 8/110, Robin 2026-12-20).
  // När annonsen syns i datan igen uppdateras kopians foto/säljare/
  // pris ur den färska posten.
  function refreshManualSnapshots(){
    let changed=false;
    for(const c of cards){
      // Märkt kopia frös utan foto när annonsen roterade ut
      // (Vinted-bilder, Robin 2026-12-20): uppdatera foto/
      // säljare när annonsen syns i datan igen.
      const marked=markedCards[cardKey(c)];
      if(marked&&marked!==c){
        for(const k of ["sellerImage","sellerImageLarge",
            "sellerImages","seller","sellerId","sellerUrl"]){
          const v=c[k];
          if(v==null||v===""||(Array.isArray(v)&&!v.length))continue;
          if(JSON.stringify(marked[k])!==JSON.stringify(v)){
            marked[k]=Array.isArray(v)?[...v]:v; changed=true;}
        }
      }
      const m=manualMatches[cardKey(c)];
      if(!m||!m.card)continue;
      for(const k of ["title","url","seller","sellerId","sellerUrl",
          "sellerImage","sellerImageLarge","sellerImages",
          "currentPriceSek","buyerTotalPriceSek"]){
        const v=c[k];
        if(v==null||v===""||(Array.isArray(v)&&!v.length))continue;
        if(JSON.stringify(m.card[k])!==JSON.stringify(v)){
          m.card[k]=Array.isArray(v)?[...v]:v; changed=true;}
      }
    }
    if(changed){saveManual();saveMarks();}
  }
  function visibleCards(){
    const alive=new Set(cards.map(cardKey)), extra=[], seen=new Set();
    for(const c of Object.values(markedCards))
      if(c&&markOf(c)&&!alive.has(cardKey(c))){extra.push(c);seen.add(cardKey(c));}
    for(const m of Object.values(manualMatches)){
      const c=m&&m.card;
      if(c&&!alive.has(cardKey(c))&&!seen.has(cardKey(c))) extra.push(applyManual({...c}));
    }
    return cards.concat(extra);
  }
  const normText=s=>(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const favoriteKeyword=c=>c.cardmarket?.name
    ?[c.cardmarket.name,c.cardmarket.cardNumber,c.cardmarket.setName].filter(Boolean).join(" "):c.title;
  const keywordMatches=(kw,c)=>{
    const hay=normText([c.title,c.cardmarket?.name,c.cardmarket?.setName,c.cardmarket?.cardNumber].filter(Boolean).join(" "));
    const toks=normText(kw).split(" ").filter(t=>t.length>1);
    return toks.length&&toks.every(t=>hay.split(" ").includes(t)||hay.replace(/ /g,"").includes(t));};
  const isFavorite=c=>favorites.some(f=>keywordMatches(f.keyword,c));
  function toggleFavorite(c){
    const kw=favoriteKeyword(c), i=favorites.findIndex(f=>normText(f.keyword)===normText(kw));
    if(i>=0){tombstones.favorites.add(normText(kw));favorites.splice(i,1);}
    else { tombstones.favorites.delete(normText(kw));
      favorites.push({keyword:kw,addedAt:Date.now()});
      if(window.Notification&&Notification.permission==="default") Notification.requestPermission().catch(()=>{}); }
    saveFavorites(); render();
  }
  // ★ Följer/favorit i annonsprofilen (Robin 2026-12-21), se app.js.
  window.PokeFavorite={toggleByKey(key){
    const c=visibleCards().find(x=>cardKey(x)===key);
    if(!c)return null;
    toggleFavorite(c);
    return isFavorite(c);}};
  function checkFavoriteNotifications(){
    // Returnerar nya annonser (id som inte setts vid förra hämtningen)
    // för fyndnotisen nedan; första laddningen seedar bara seen-listan.
    let seen=null; try{seen=JSON.parse(localStorage.getItem(SEEN_KEY));}catch{}
    const ids=cards.map(cardKey);
    const fresh=seen?cards.filter(c=>!seen.includes(cardKey(c))):[];
    save(SEEN_KEY,[...new Set([...(seen||[]),...ids])].slice(-5000));
    if(seen&&favorites.length){
      const hits=fresh.filter(isFavorite);
      if(hits.length){
        // Alla notiser i 🔔-dropdownen högst upp (Robin 2026-12-20).
        for(const c of hits) showNotice("★ Ny favoritannons på Vinted",c.title,c.url);
        if(window.Notification&&Notification.permission==="granted")
          new Notification("Ny favoritannons på Vinted",{body:hits.map(c=>c.title).join("\n")});
      }
    }
    return seen?[{source:"vinted",fresh,total:cards.length}]:[];
  }
  // Nya fynd (Robin 2026-12-18, samma trösklar som Tradera/Mix i
  // app.js): exakt matchning, värde ≥500 kr, totalpris inkl.
  // köparskydd ≤10 % av värdet, maxpris ska finnas. Bara annonser
  // som är nya sedan förra hämtningen; katalogrotation som gör
  // >25 % (och >50 st) nya på en gång seedas tyst. Max 5 notiser
  // per batch, högst värde först. Kryssrutan #newDealNotify
  // stänger av; ikryssning begär notistillstånd. Notisnycklarna
  // delas med app.js (samma NOTIFIED_KEY) så Mix/Vinted inte
  // dubbelnotiserar samma annons.
  const NEW_DEAL_MIN_VALUE_SEK=500, NEW_DEAL_MAX_RATIO=0.10;
  // Stärkta fyndnotiser (Robin 2026-12-20, samma som app.js):
  // värde ≥1 000 kr och pris ≤25 % av värdet är också fynd.
  const NEW_DEAL_BIG_VALUE_SEK=1000, NEW_DEAL_BIG_MAX_RATIO=0.25;
  const isDealRatio=(value,price)=>price!=null&&!!value&&
    ((value>=NEW_DEAL_MIN_VALUE_SEK&&price<=value*NEW_DEAL_MAX_RATIO)||
     (value>=NEW_DEAL_BIG_VALUE_SEK&&price<=value*NEW_DEAL_BIG_MAX_RATIO));
  const NEW_DEAL_KEY="pokemon-newdeal-notify-v1";
  const NOTIFIED_KEY="pokemon-tradera-notified-v1";
  const newDealEnabled=()=>{try{return localStorage.getItem(NEW_DEAL_KEY)!=="0";}catch{return true;}};
  function showNotice(title,body,url,links){
    if(window.PokeNotices){window.PokeNotices.add(title,body,url,links);return;}
    const box=$("favNotice"); box.hidden=false;
    const row=document.createElement("div");
    // Robin 2026-12-19: länk på fyndnotifikationerna även i sidan.
    const safe=u=>/^https:\/\//.test(u||"")?u:null;
    const all=[...(safe(url)?[{url:safe(url),text:"Till annonsen ↗"}]:[]),
               ...(links||[]).filter(l=>safe(l.url))];
    row.innerHTML=`<strong>${esc(title)}</strong> ${esc(body)}`+
      all.map(l=>` <a href="${esc(l.url)}">${esc(l.text)}</a>`).join(" ·");
    box.prepend(row);
    if(!$("favNoticeClose")){
      const btn=document.createElement("button");
      btn.type="button"; btn.id="favNoticeClose"; btn.textContent="Stäng";
      btn.addEventListener("click",()=>{box.hidden=true;box.innerHTML="";});
      box.appendChild(btn);
    }
  }
  function notifyOnce(key,title,body,url){
    // Samma format som app.js: {page:ts} visad i sidan, +phone när
    // mobilnotis skickats. Utan tillstånd bränns inte nyckeln.
    let notified={}; try{notified=JSON.parse(localStorage.getItem(NOTIFIED_KEY))||{};}catch{}
    const prev=notified[key];
    if(typeof prev==="number"||(prev&&prev.phone)) return;
    const entry=(prev&&typeof prev==="object")?prev:{};
    if(!entry.page){showNotice(title,body,url);entry.page=Date.now();}
    if(window.Notification&&Notification.permission==="granted"){
      entry.phone=Date.now();
      const opts={body,tag:key,renotify:true,
        icon:"assets/icon-192.png?v=20261217pokeball2",
        badge:"assets/icon-192.png?v=20261217pokeball2",
        data:{url:url||"vinted.html"}};
      if(window.__psgNotify)window.__psgNotify(title,body,url||"vinted.html");
      else if(navigator.serviceWorker&&navigator.serviceWorker.ready)
        navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,opts)).catch(()=>{});
      else try{new Notification(title,opts);}catch{}
    }
    notified[key]=entry;
    const keys=Object.keys(notified);
    if(keys.length>500)for(const k of keys.slice(0,keys.length-500))delete notified[k];
    try{localStorage.setItem(NOTIFIED_KEY,JSON.stringify(notified));}catch{}
  }
  const isNewDeal=c=>{
    if(marks[cardKey(c)]==="uninterested"||!isMatched(c))return false;
    const value=effectivePriceSek(c), price=totalSek(c);
    return isDealRatio(value,price)&&!!maxPriceSek(c);
  };
  function checkNewDealNotifications(freshGroups){
    if(!newDealEnabled())return;
    for(const {fresh,total} of freshGroups||[]){
      if(!fresh.length)continue;
      if(fresh.length>50&&fresh.length>total*0.25)continue;
      const hits=fresh.filter(isNewDeal)
        .sort((a,b)=>effectivePriceSek(b)-effectivePriceSek(a));
      for(const c of hits.slice(0,5))
        notifyOnce("newdeal:vinted:"+cardKey(c),
          "💎 Nytt kort, lågt pris på Vinted",
          `${c.title} — pris ${kr(totalSek(c))}, värde ${kr(effectivePriceSek(c))}, maxpris ${kr(maxPriceSek(c))} EXKLUSIVE FRAKT`,
          c.url);
      if(hits.length>5)
        showNotice("💎 Fler nya fynd på Vinted",
          `${hits.length-5} till fynd (värde ≥${NEW_DEAL_MIN_VALUE_SEK} kr och pris ≤${Math.round(NEW_DEAL_MAX_RATIO*100)} %, eller värde ≥${NEW_DEAL_BIG_VALUE_SEK} kr och ≤${Math.round(NEW_DEAL_BIG_MAX_RATIO*100)} %):`,
          null,hits.slice(5,15).map(c=>({url:c.url,text:c.title})));
    }
  }
  (function initNewDealToggle(){
    const box=$("newDealNotify"); if(!box)return;
    box.checked=newDealEnabled();
    box.addEventListener("change",()=>{
      try{localStorage.setItem(NEW_DEAL_KEY,box.checked?"1":"0");}catch{}
      if(box.checked&&window.Notification&&Notification.permission==="default")
        Notification.requestPermission().catch(()=>{});
    });
  })();
  // Säljare: katalogdatan har ännu inget säljarfält; stödet är klart
  // så filter/sortering tänds automatiskt om fältet dyker upp.

  // --- Robins 10 uppdateringar -------------------------------------
  // 1 Prislarm även på Vinted: favorit under maxpris (total inkl.
  // avgift), samma notisnycklar som Mix så det inte dubbelnotiserar.
  function checkPriceAlarms(){
    if(!favorites.length)return;
    for(const c of cards){
      if(!isFavorite(c))continue;
      const mp=maxPriceSek(c), tot=totalSek(c);
      if(mp&&tot!=null&&tot<=mp)
        notifyOnce("alarm:vinted:"+cardKey(c),"🔔 Prislarm under maxpris",
          `${c.title} — pris ${kr(tot)}, maxpris ${kr(mp)} EXKLUSIVE FRAKT`,c.url);
    }
  }
  // 2 Samfrakt-panel även på Vinted: flera kort hos samma säljare,
  // totaler med EN frakt (okänd på Vinted, så EXKLUSIVE FRAKT).
  function combinedPanel(list,title,force){
    const exact=list.filter(c=>isMatched(c)&&effectivePriceSek(c));
    if(exact.length<2&&!force)return "";
    const value=exact.reduce((s,c)=>s+effectivePriceSek(c),0);
    const prices=exact.reduce((s,c)=>s+(totalSek(c)??c.currentPriceSek??0),0);
    const totalMax=Math.floor(value/1.35);
    const separate=exact.reduce((s,c)=>s+(maxPriceSek(c)||0),0);
    // Varje kort redovisas som på startsidan (Robin 2026-12-20):
    // kort utan exakt värde räknas öppet som ej medräknade.
    const notCounted=list.length-exact.length;
    const perCardProfit=exact.reduce((s,c)=>s+(potentialProfitSek(c)||0),0);
    const outcome=exact.length?outcomeAtPrice(value,prices):null;
    return `<div class="panel"><strong>📦 Samfrakt — ${esc(title)}</strong>`+
      `<div class="quick"><div><span>Pris totalt inkl. avgift</span><strong>${kr(prices)}</strong></div>`+
      `<div><span>Värde totalt</span><strong>${kr(value)}</strong></div>`+
      `<div><span>Maxpris totalt 35% EXKL. FRAKT</span><strong>${kr(totalMax)}</strong></div>`+
      `<div class="${outcome&&outcome.amount<0?"q-bad":outcome&&outcome.amount>0?"q-good":""}"><span>${outcome&&outcome.amount<0?"Potentiell förlust":"Potentiell vinst"} före frakt</span><strong>${outcome?outcomeText(outcome):"–"}</strong>${outcome?`<small>${outcomePctText(outcome)} · vid nuvarande pris totalt</small>`:""}</div></div>`+
      `<div class="small">Räknat per kort som på startsidan: ${exact.length} av ${list.length} kvarvarande har exakt värde och räknas i totalsummorna`+
      (notCounted?`; ${notCounted} utan exakt värde räknas inte i pengar men visas nedan`:"")+
      `. Kortens egna maxpris summerar ${kr(separate)} och eget utfall vid nuvarande pris före frakt ${perCardProfit<0?"−"+kr(-perCardProfit):kr(perCardProfit)} (vinst/förlust per kort som på korten). `+
      `räkna EN frakt för alla (fråga säljaren om samfrakt) i stället för ${exact.length} separata`+
      `.</div></div>`;
  }
  // 6/7/8/4 hjälpare (speglar app.js).
  const ownedList=()=>store("pokemon-owned-v1",[]);
  const ownedKey=c=>c.cardmarket?.idProduct?"p:"+c.cardmarket.idProduct:
    [c.cardmarket?.name||c.title,c.cardmarket?.setName||"",c.cardmarket?.cardNumber||""].join("|");
  const isOwned=c=>ownedList().some(o=>o.key===ownedKey(c));
  const priceRatio=c=>{ if(!isMatched(c))return null; const v=effectivePriceSek(c),t=totalSek(c);
    return v&&t!=null?t/v:null; };
  const priceTrendLine=c=>{ const cm=c.cardmarket;
    if(!isMatched(c)||!cm||!(cm.trendEur>0)||!(cm.avg30Eur>0))return "";
    const pct=Math.round((cm.trendEur/cm.avg30Eur-1)*100);
    return `<div class="small trend-line">${pct>2?"↗":pct<-2?"↘":"→"} Prisutveckling: trend ${pct>0?"+":""}${pct}% mot 30-dagars snitt (${esc(cm.trendEur)} € mot ${esc(cm.avg30Eur)} €)</div>`; };
  // Bara stora bilder: gridens lilla sellerImage läggs inte till
  // efter sellerImages — samma foto suddigt som extra bild att
  // bläddra till. Bara reserv om ingen stor bild finns.
  const sellerPhotos=c=>{
    const byPhoto=new Map();
    for(const u of (Array.isArray(c.sellerImages)?c.sellerImages:[])
        .map(sellerImageUrl).filter(Boolean)){
      let key=u;
      try{ const x=new URL(u);
        key=x.hostname+x.pathname.replace(/\/(f\d+|\d+x\d+)\//,"/");
      }catch{}
      const score=/\/f(800|1024|1600)\//.test(u)?2:/310x430/.test(u)?0:1;
      if(!byPhoto.has(key)||score>byPhoto.get(key).score)
        byPhoto.set(key,{u,score});
    }
    const bigPhotos=[...byPhoto.values()].map(x=>x.u);
    return bigPhotos.length?bigPhotos:
      [c.sellerImageLarge,c.sellerImage].map(sellerImageUrl).filter(Boolean).slice(0,1); };
  const upgradeActions=c=>{ const cm=c.cardmarket,own=isOwned(c);
    // Jämför skickfoto-knappen borttagen (Robin 2026-12-19): pilar
    // direkt vid annonsbilden bläddrar bilderna, tryck på bilden
    // öppnar popupen med zoom (upgrades10.js).
    return `<div class="marks upgrade-actions"><button type="button" data-owned-key="${esc(ownedKey(c))}" data-owned-name="${esc(cm?.name||c.title)}" data-owned-set="${esc(cm?.setName||"")}" data-owned-label="${esc(cm?.cardNumber||"")}" data-owned-product="${esc(cm?.idProduct||"")}" class="${own?"active":""}" aria-pressed="${own}">${own?"📚 Äger ✓":"📚 Äger"}</button></div>`; };
  // Pilar höger/vänster direkt vid annonsbilden (Robin 2026-12-19).
  const gallerySlides=(c,img)=>{
    // Bara säljarbilder, ingen kortbild (Robin 2026-12-19).
    const photos=sellerPhotos(c).filter(u=>u!==c.cardImage);
    const slides=photos.map((u,i)=>({src:u,seller:true,
           label:photos.length>1?`Säljarens foto ${i+1} av ${photos.length}`:"Säljarens foto"}));
    return slides.length?slides:(img&&img!==c.cardImage?[{src:img,label:"Säljarens foto",seller:true}]:[]); };
  const galleryAttrs=(c,img)=>{
    const slides=gallerySlides(c,img);
    return slides.length?` data-gallery-slides="${esc(encodeURIComponent(JSON.stringify(slides)))}" data-gallery-index="0"`:""; };
  const galleryArrows=(c,img)=>{
    const slides=gallerySlides(c,img);
    return slides.length<2?"":`<button type="button" class="gallery-arrow prev" data-gallery-prev aria-label="Föregående bild">‹</button><button type="button" class="gallery-arrow next" data-gallery-next aria-label="Nästa bild">›</button><span class="gallery-count" data-gallery-count>1/${slides.length} · ${esc(slides[0].label)}</span>`; };
  const sellerKey=c=>c.sellerId!=null?"id:"+c.sellerId:
    c.seller?"name:"+c.seller.trim().toLowerCase():"";
  let sellerRemainingMap=new Map();
  const sellerRemainingCount=c=>sellerRemainingMap.get(sellerKey(c))||0;
  function fillSellers(){
    const counts=new Map();
    for(const c of cards){const k=sellerKey(c); if(!k)continue;
      const e=counts.get(k)||{name:c.seller||("Säljare "+c.sellerId),n:0}; e.n++; counts.set(k,e);}
    const opts=[...counts.entries()].filter(([,e])=>e.n>=2)
      .sort((a,b)=>b[1].n-a[1].n||a[1].name.localeCompare(b[1].name,"sv"));
    $("seller").innerHTML=`<option value="">Alla säljare (${counts.size})</option>`+
      opts.map(([k,e])=>`<option value="${esc(k)}">${esc(e.name)} (${e.n} st)</option>`).join("");
    sellerRemainingMap=new Map([...counts.entries()].map(([k,e])=>[k,e.n]));
    $("seller").disabled=!counts.size;
  }
  // Säljarvy (Robin 2026-12-20): alla säljarens kvarvarande
  // annonser samlade, andra filter får inte gömma några.
  function sellerRemainingPanel(list,name){
    return `<div class="panel seller-panel"><strong>👤 ${esc(name)} · Vinted</strong>`+
      `<div class="small">${list.length} kvarvarande annonser samlade.</div>`+
      `<button type="button" data-clear-seller>Visa alla säljare</button></div>`; }
  function filterSeller(key){
    const sel=$("seller");
    if(key&&![...sel.options].some(o=>o.value===key)){
      const c=cards.find(x=>sellerKey(x)===key), o=document.createElement("option");
      o.value=key; o.textContent=`${c?.seller||"Säljare"} (${c?sellerRemainingCount(c):1} kvar)`; sel.appendChild(o);}
    sel.value=key; view="all";
    document.querySelectorAll("[data-view]").forEach(x=>
      x.classList.toggle("active",x.dataset.view==="all"));
    for(const id of ["q","kind","condition"])if($(id))$(id).value="";
    for(const id of ["onlyMatched","hideOverMaxbid","profitFirst",
        "quickBuy","dupCheapest","hideOwned"])if($(id))$(id).checked=false;
    shown=Math.max(PAGE,cards.filter(c=>sellerKey(c)===key).length);
    render(); window.scrollTo({top:0,behavior:"smooth"});
  }
  window.PokeFilterSeller=filterSeller;
  // Bara säljarbilder visas (ingen kortbild, Robin 2026-12-19).
  window.imgFallbackVinted=function(img){
    if(img.dataset.sellerImg&&img.src!==img.dataset.sellerImg&&!img.dataset.triedSeller){img.dataset.triedSeller="1";
      img.classList.add("sellerimg"); img.src=img.dataset.sellerImg; return;}
    // Pröva övriga säljarfoton innan platshållaren
    // (Vinted-bilder, Robin 2026-12-20).
    try{
      const wrap=img.closest(".imgwrap");
      const slides=JSON.parse(decodeURIComponent(
        wrap?.dataset.gallerySlides||"[]"));
      const tried=new Set((img.dataset.triedSlides||"")
        .split("\n").filter(Boolean));
      tried.add(img.src);
      const next=slides.map(s=>s.src).find(u=>u&&!tried.has(u));
      if(next){img.dataset.triedSlides=[...tried].join("\n");
        img.src=next; return;}
    }catch{}
    img.outerHTML=`<div class="noimg"><span>🃏</span><small>Säljarfoto saknas</small></div>`;
  };
  let setdbCache=null,manualIndexCache=null;
  const lidKey=lid=>{const l=normText(lid).replace(/ /g,"");
    const m=/^([a-z]*)0*(\d+)$/.exec(l); return m?m[1]+m[2]:l;};
  async function loadManualData(){
    if(!setdbCache){
      const [a,b]=await Promise.all([
        fetch("data/setdb.json").then(r=>{if(!r.ok)throw new Error(r.status);return r.json();}),
        fetch("data/manual_index.json").then(r=>{if(!r.ok)throw new Error(r.status);return r.json();})]);
      setdbCache=a.sets; manualIndexCache=b.cards;}
    return [setdbCache,manualIndexCache];
  }
  function resolveManualInput(input,sets){
    const text=" "+normText(input)+" ",hits=[];
    const add=(s,lid,name)=>{if(!hits.some(h=>h.set.id===s.id&&lidKey(h.lid)===lidKey(lid)))hits.push({set:s,lid,name});};
    const promoSets={svp:"svp",mep:"mep",swsh:"swshp",sm:"smp",xy:"xyp",bw:"bwp",dp:"dpp",hgss:"hgssp"};
    const pm=/\b(svp|mep|swsh|hgss|sm|xy|bw|dp)\s?-?\s?0*(\d{1,3})\b/i.exec(input)
            ||/\b0*(\d{1,3})\s?(svp|mep)\b/i.exec(input);
    if(pm){const code=(isNaN(pm[1])?pm[1]:pm[2]).toLowerCase(),num=isNaN(pm[1])?pm[2]:pm[1];
      const s=sets.find(x=>x.id===promoSets[code]);
      if(s)for(const [lid,name] of s.cards)
        if(lidKey(lid)===lidKey(num)||lidKey(lid)===lidKey(code+num))add(s,lid,name);
      if(hits.length)return hits;}
    // Classic-nytryck: "203/193 30th" räcker (Robin 2026-12-18)
    // — Magikarp 030/30, inte Paldea Evolved-originalet.
    const nt=normText(input);
    const classicTargets=/\b(30th|30 (arsjubileum|ars|ar|anniversary))\b/.test(nt)?["30th-c"]
      :/\bcelebrations\b/.test(nt)?["cel25cc"]
      :nt.includes("classic collection")?["30th-c","cel25cc"]:null;
    if(classicTargets&&window.classicPrintedNum){
      const cfm=/\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*(\d{2,3})\b/.exec(input);
      if(!(cfm&&classicTargets[0]==="30th-c"&&Number(cfm[2])===128)){
        for(const s of sets){if(!classicTargets.includes(s.id))continue;
          for(const [lid,name] of s.cards){
            const printed=window.classicPrintedNum(s.id,lid);
            const byFrac=cfm&&(printed===parseInt(cfm[1],10)||
              (Number(cfm[2])===s.official&&lidKey(lid)===lidKey(cfm[1])));
            const byName=!cfm&&text.includes(" "+normText(name)+" ");
            const bare=!cfm&&!byName&&printed!=null&&
              new RegExp("\\b0*"+printed+"\\b").test(nt.replace(/\b30th\b/g," "));
            if(byFrac||byName||bare)add(s,lid,name);}}
        const cscore=h=>text.includes(" "+normText(h.name)+" ")?1:0;
        return hits.sort((a,b)=>cscore(b)-cscore(a));}}
    const fm=/\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*(\d{2,3})\b/.exec(input);
    if(fm){
      // Angivet set vinner över nämnaren (Robin 2026-12-20):
      // "Charizard 4/102 Base Set 2" = Base Set 2 (4/130), utan
      // setangivelse är 4/102 Base Set. Längsta setnamnet räknas.
      const stated=sets.filter(s=>normText(s.name).length>=5&&
        text.includes(" "+normText(s.name)+" "));
      const longest=stated.length?Math.max(...stated.map(s=>normText(s.name).length)):0;
      const statedIds=new Set(stated.filter(s=>normText(s.name).length===longest).map(s=>s.id));
      for(const s of sets){if(!statedIds.has(s.id))continue;
        for(const [lid,name] of s.cards)
          if(lidKey(lid)===lidKey(fm[1])&&text.includes(" "+normText(name)+" "))add(s,lid,name);}
      for(const s of sets){if(s.official!==Number(fm[2]))continue;
        for(const [lid,name] of s.cards)if(lidKey(lid)===lidKey(fm[1]))add(s,lid,name);}
      const score=h=>(statedIds.has(h.set.id)?2:0)+
        (text.includes(" "+normText(h.name)+" ")?1:0);
      return hits.sort((a,b)=>score(b)-score(a));}
    for(const s of [...sets].sort((a,b)=>normText(b.name).length-normText(a.name).length)){
      const sn=normText(s.name);
      if(sn.length<4||!text.includes(" "+sn+" "))continue;
      const nums=(text.replace(" "+sn+" "," ").match(/\b[a-z]{0,4}\d{1,3}\b/g)||[]);
      for(const [lid,name] of s.cards)if(nums.some(n=>lidKey(n)===lidKey(lid)))add(s,lid,name);
      if(hits.length)return hits;
      // Setnamn + kortnamn: alla kort med namnet i setet listas.
      for(const [lid,name] of s.cards)
        if(text.includes(" "+normText(name)+" "))add(s,lid,name);
      return hits;}
    return hits;
  }
  // Sista reserv: alla kort med exakt samma namn i alla set (Pikachu
  // 150 st) — visas numrerade upp till taket, med totalantal.
  function nameCandidates(name,sets,title){
    const target=normText(name); if(!target)return [];
    const text=" "+normText(title)+" ",hits=[];
    for(const s of sets)for(const [lid,n] of s.cards)
      if(normText(n)===target)hits.push({set:s,lid,name:n});
    const score=h=>text.includes(" "+normText(h.set.name)+" ")?1:0;
    return hits.sort((a,b)=>score(b)-score(a));
  }
  // Setbyte: bara registrerade set där BÅDE namn och tryckt
  // nummer stämmer (Classic räknas på originalets nummer).
  function setSwitchCandidates(c,sets){
    const cm=c.cardmarket||{},name=normText(cm.name||"");
    const frac=/\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*\d{2,3}\b/.exec(cm.cardNumber||c.title||"");
    const num=frac?lidKey(frac[1]):lidKey(cm.cardNumber||"");
    if(!name||!num)return[];
    const hits=[];
    for(const s of sets)for(const[lid,n]of s.cards){
      if(normText(n)!==name)continue;
      const printed=window.classicPrintedNum?window.classicPrintedNum(s.id,lid):null;
      if(lidKey(lid)===num||(printed!=null&&lidKey(String(printed))===num))
        hits.push({set:s,lid,name:n});}
    const cur=normText(cm.setName||"");
    return hits.sort((a,b)=>(normText(b.set.name)===cur)-(normText(a.set.name)===cur)||
      a.set.name.localeCompare(b.set.name,"sv"));
  }
  async function manualMatchPrompt(c,setSwitch=false){
    const existing=manualOf(c), key=cardKey(c);
    let sets,index;
    try{[sets,index]=await loadManualData();}
    catch(e){alert("Kunde inte ladda setdatabasen ("+e.message+").");return;}
    // Direkt till alternativlistan från annonsens titel/matchning —
    // ingen första tom prompt-ruta. Bara numret (1, 2, ...) räcker.
    const cm=c.cardmarket||{};
    const seeds=[existing?.input,c.title,
      [cm.name,cm.cardNumber,cm.setName].filter(Boolean).join(" "),
      [cm.cardNumber,cm.setName].filter(Boolean).join(" ")];
    let hits=[],input=c.title||"";
    if(setSwitch){hits=setSwitchCandidates(c,sets);
      input=[cm.name,cm.cardNumber].filter(Boolean).join(" ");
      if(!hits.length){alert("Inget registrerat set har både namnet "+(cm.name||"?")+
        " och numret "+(cm.cardNumber||"?")+". Setbyte kräver att namn och nummer "+
        "stämmer — flagga matchningen eller rätta via ⚠️ i stället.");return;}}
    for(const seed of setSwitch?[]:seeds){if(!seed)continue;
      hits=resolveManualInput(seed,sets);
      if(hits.length){input=seed;break;}}
    if(!setSwitch&&!hits.length){
      const fm=/\b[A-Za-z]{0,4}\d{1,3}\s*\/\s*\d{2,3}\b/.exec(c.title||"");
      if(fm){hits=resolveManualInput(fm[0],sets);input=fm[0];}}
    if(!setSwitch&&!hits.length&&cm.name){hits=nameCandidates(cm.name,sets,c.title);
      if(hits.length)input=cm.name;}
    if(!setSwitch&&cm.name)for(const h of nameCandidates(cm.name,sets,c.title))
      if(!hits.some(x=>x.set.id===h.set.id&&lidKey(x.lid)===lidKey(h.lid)))hits.push(h);
    const removeNote=existing?`\nNuvarande manuell matchning: ${existing.name} · ${existing.setName} ${existing.label}. Skriv "ta bort" för att ta bort den.`:"";
    let picked=null;
    while(!picked){
      if(!hits.length){
        const typed=prompt("Hittade inga alternativ från annonsen. Skriv kortnummer/set för rätt kort, t.ex. 4/102, 203/193 30th eller SVP 85."+removeNote,"");
        if(typed==null)return;
        if(/^ta bort$/i.test(typed.trim())&&existing){
          delete manualMatches[key];tombstones.manual.add(key);saveManual();location.reload();return;}
        hits=resolveManualInput(typed,sets);input=typed;
        if(!hits.length)alert(`Hittade inget kort för "${typed}". Prova t.ex. 4/102 eller Base Set 4.`);
        continue;}
      // Alla alternativ numrerade, upp till 20 åt gången; fler än så
      // visar totalantal och smalnas av med eget kortnummer/set.
      const shownHits=hits.slice(0,20);
      const list=shownHits.map((h,i)=>`${i+1}. ${h.set.name} · ${h.name} ${h.lid}/${h.set.official??"?"}`+
        (setSwitch&&normText(h.set.name)===normText(cm.setName||"")?" (nuvarande)":"")).join("\n");
      const moreNote=hits.length>shownHits.length?`\nVisar ${shownHits.length} av ${hits.length} alternativ — skriv kortnummer/set för att smalna av.`:"";
      const choice=prompt(setSwitch
        ?`Byt set för ${cm.name||"kortet"} ${cm.cardNumber||""} — bara registrerade set där namn och nummer stämmer. Skriv bara numret (1–${shownHits.length}):\n${list}`+moreNote+`\n\nBytet gäller direkt för alla — ingen acceptans behövs. Det delas med ditt namn (admin ser vem som bytt).`
        :`Lägg till set / välj rätt kort — set som passar, exakt först. Skriv bara numret (1–${shownHits.length}), t.ex. 1:\n${list}`+moreNote+`\n\nSaknas rätt kort? Skriv eget kortnummer/set, t.ex. 4/102 eller 203/193 30th.`+removeNote,"1");
      if(choice==null)return;
      const t=choice.trim();
      if(/^ta bort$/i.test(t)&&existing){
        delete manualMatches[key];tombstones.manual.add(key);saveManual();location.reload();return;}
      const pure=/^(\d{1,3})\.?$/.exec(t)||/^(\d{1,3})\.\s+\S/.exec(t);
      if(pure&&shownHits[Number(pure[1])-1]){picked=shownHits[Number(pure[1])-1];break;}
      const nt=normText(t);
      const named=shownHits.filter(h=>nt&&nt.includes(normText(h.name))&&nt.includes(normText(h.set.name)));
      if(named.length===1){picked=named[0];break;}
      if(setSwitch){alert(`Skriv bara numret 1–${shownHits.length} ur listan. Setbyte tillåter bara set där namn och nummer stämmer.`);continue;}
      const next=resolveManualInput(t,sets);
      if(next.length){hits=next;input=t;}
      else alert(`Skriv bara numret 1–${shownHits.length}, t.ex. 1 — eller ett kortnummer/set som 4/102.`);
    }
    const h=picked,entry=index[`${h.set.id}|${lidKey(h.lid)}`];
    if(!entry){alert(`${h.name} · ${h.set.name} ${h.lid} hittades, men saknar Cardmarket-pris i indexet.`);return;}
    const [name,setName,label,idProduct,trendEur,avg30Eur,trendHoloEur,avg30HoloEur,cardImage,cardImageStandard]=entry;
    tombstones.manual.delete(key);
    manualMatches[key]={input:setSwitch?`setbyte: ${cm.setName||"saknas"} ${cm.cardNumber||""} → ${setName} ${label}`.slice(0,100):String(input).trim().replace(/^setbyte:/i,"manuell:"),name,setName,setId:h.set.id,label,idProduct,
      trendEur,avg30Eur,trendHoloEur,avg30HoloEur,cardImage,cardImageStandard,card:{...c,suspect:c.suspect}};
    saveManual();
    if(window.PokeCorrections)
      window.PokeCorrections.publish("vinted",c,manualMatches[key])
        .catch(err=>alert("Rättningen sparades hos dig, men kunde inte delas med andra: "+
          (err.message||err)+". Firestore-reglerna för rättningar kan behöva publiceras (se firestore.rules i repot)."));
    applyManual(c);
    if(markedCards[key]){markedCards[key]=c;saveMarks();}
    render();
  }
  function setMark(c,mark){
    const k=cardKey(c);
    if(marks[k]===mark){delete marks[k];delete markedCards[k];
      tombstones.marks.add(k);tombstones.markedCards.add(k);}
    else{tombstones.marks.delete(k);tombstones.markedCards.delete(k);
      marks[k]=mark;markedCards[k]=c;}
    saveMarks();render(k);
  }
  // ♥ intresse i annonsprofilen (Robin 2026-12-21), se app.js.
  window.PokeInterested={toggleByKey(key){
    const c=visibleCards().find(x=>cardKey(x)===key);
    if(!c)return null;
    setMark(c,"interested");
    return marks[key]==="interested";}};
  function updateCounts(){
    let ni=0,nu=0,nm=0;
    for(const c of visibleCards()){
      if(c.suspect||manualOf(c))nm++;
      if(markOf(c)==="interested")ni++; else if(markOf(c)==="uninterested")nu++;}
    $("nInterested").textContent=ni;$("nUninterested").textContent=nu;
    $("nMismatched").textContent=nm;$("nFavorites").textContent=favorites.length;
  }
  function captureAnchor(keepKey){
    if(window.scrollY<10)return null;
    const cards=[...document.querySelectorAll("#grid article.card[data-key]")];
    const ki=keepKey?cards.findIndex(c=>c.dataset.key===keepKey):-1;
    if(ki>=0)return{keys:cards.slice(ki,ki+6).map(c=>c.dataset.key),
      top:cards[ki].getBoundingClientRect().top};
    for(let i=0;i<cards.length;i++){const r=cards[i].getBoundingClientRect();
      if(r.bottom>90)return{keys:cards.slice(i,i+6).map(c=>c.dataset.key),top:r.top};}
    return null;
  }
  function restoreAnchor(a){
    if(!a)return;
    for(const k of a.keys){
      const el=document.querySelector(`#grid article.card[data-key="${CSS.escape(k)}"]`);
      if(el){window.scrollBy(0,el.getBoundingClientRect().top-a.top);return;}
    }
  }
  // Kortets HTML (utbruten ur render 2026-12-20, se app.js).
  function cardHtml(c,dupGroups){
      const cm=c.cardmarket,show=isMatched(c),cond=conditionOf(c),
        eff=effectivePriceSek(c),diffPct=effDiffPct(c),tot=totalSek(c),mp=maxPriceSek(c);
      const diff=(!show||diffPct==null)?"":
        `<span class="diff ${diffPct<0?"good":"bad"}">${diffPct>0?"+":""}${diffPct}%</span>`;
      const reason=cm&&cm.method?` · matchad via ${METHOD[cm.method]||cm.method}${cm.cardNumber?` ${esc(cm.cardNumber)}`:""}`:"";
      const cmLine=cm&&!isNonSingle(c)?`<div class="small">Cardmarket: ${esc(cm.name)}`+
        (cm.setName?` · ${esc(cm.setName)}`:"")+reason+
        ((show||c.priceUncertain)&&cm.trendEur!=null?` · trend ${esc(cm.trendEur)} €`:"")+
        ((show||c.priceUncertain)&&cm.avg30Eur!=null?` · 30d ${esc(cm.avg30Eur)} €`:"")+
        (c.priceUncertain?` · ⚠️ osäkert pris (trend/30d avviker >10×) — inget diff/maxpris`:"")+
        (window.pcVariantExact&&window.pcVariantExact(c)
          ?` · ${esc(window.pcPrintVariant(c))} — eget variantpris från PriceCharting, Cardmarket-länken söker varianten`
          :cm.confidence!=="exact"||(cm.candidates>1&&cm.productMatch!=="verified-id"&&cm.productMatch!=="manual")
          ?` · ⚠️ osäker matchning (${esc(cm.reason||`${cm.candidates} varianter`)}) — inget jämförelsepris`:"")+
        (c.suspect?` · ⚠️ misstänkt felmatchning (${esc(c.suspect)})`:"")+`</div>`:"";
      // PriceCharting-pris utskrivet likt sökfunktionen (Robin
      // 2026-12-19), bara vid exakt matchning — graderat exakt
      // får också raden (Grade 9/PSA 10 är relevanta där).
      const pcShow=show||(c.kind==="graded"&&!isNonSingle(c)&&!c.suspect&&
        ((!!cm&&cm.confidence==="exact"&&
        Number.isInteger(cm.idProduct)&&
        (cm.candidates===1||cm.productMatch==="verified-id"||
         cm.productMatch==="manual"))||
         (window.pcIsJapanese&&window.pcIsJapanese(c))));
      const pcLine=window.pcPriceLine?window.pcPriceLine(c,pcShow):"";
      // Sålda-snitt (Tradera-arkivet) likt Cardmarket/PriceCharting.
      const soldLine=window.SoldArchive?.avgLine?window.SoldArchive.avgLine(c,show):"";
      const blend=show&&window.blendedValueSek?window.blendedValueSek(c):null;
      const sellerUrl=sellerCardsUrl(c);
      // Säljarens namn + antal annonser under raden
      // ograderat/Fast pris/Följer (Robin 2026-12-19 19:00).
      // Set synligt direkt på annonsen (Robin 2026-12-20).
      // Varianten (shadowless m.fl.) bredvid setet (Robin
      // 2026-12-20). Tryck på setet byter set på plats: bara
      // set där namn + tryckt nummer stämmer listas.
      const variantLabel=c.variantNote
        ?c.variantNote.charAt(0).toUpperCase()+c.variantNote.slice(1):"";
      const variantPart=variantLabel?` · <strong>${esc(variantLabel)}</strong>`:"";
      const setRow=isNonSingle(c)?""
        :cm&&cm.setName
          ?`<button type="button" class="small set-row set-switch" data-manual="${esc(cardKey(c))}" data-set-switch="1" title="Tryck för att byta set — bara set där namn och nummer stämmer listas">Set: <strong>${esc(cm.setName)}</strong>${variantPart}${cm.cardNumber?` · ${esc(cm.cardNumber)}`:""}${cm.confidence!=="exact"?" · osäker matchning":""} · byt set ▾</button>`
          :cm&&(cm.name||cm.cardNumber)
            ?`<button type="button" class="small set-row set-missing" data-manual="${esc(cardKey(c))}" data-set-switch="1" title="Tryck för att lägga till set ur listan med passande set">Set: saknas${variantPart} — tryck för att lägga till set</button>`
            :"";
      const sellerRow=c.seller
        ?`<div class="small seller seller-row">👤 <button type="button" data-seller="${esc(sellerKey(c))}" title="Visa bara den här säljarens annonser här">${esc(c.seller)}</button>`+
          (sellerRemainingCount(c)>1?` · ${sellerRemainingCount(c)} kvar · visa alla`:` · 1 annons`)+
          (sellerUrl?` · <a href="${esc(sellerUrl)}" aria-label="Alla säljarens Pokémonkort på Vinted">alla ↗</a>`:"")+`</div>`
        :sellerUrl?`<div class="small seller seller-row">👤 <a href="${esc(sellerUrl)}">alla säljarens Pokémonkort på Vinted ↗</a></div>`:"";
      // Graderat värde (Robin 2026-12-20): exakt graderat får
      // värde/maxpris/vinst från PriceChartings pris för betyget,
      // aldrig mot löst pris. Maxpris/vinst skrivs ut även när
      // priset redan är över maxpriset.
      const graded=!show&&pcShow&&!flagBlocked(c)&&window.pcGradedSek
        ?window.pcGradedSek(c):null;
      const dispValue=show?eff:graded?graded.value:null;
      const dispMp=mp!=null?mp
        :dispValue!=null?Math.floor(dispValue/1.35):null;
      const nowPrice=tot??c.currentPriceSek;
      // Under/över maxpris avgörs mot total inkl. avgift; okänd
      // total = neutralt, aldrig "under" på annonspriset ensamt.
      const underMax=dispMp!=null&&dispMp>0&&tot!=null&&nowPrice<=dispMp;
      const gradedDiff=graded&&tot!=null
        ?Math.round((nowPrice/graded.value-1)*100):null;
      const dispDiff=show?diff
        :gradedDiff!=null
          ?`<span class="diff ${gradedDiff<0?"good":"bad"}">${gradedDiff>0?"+":""}${gradedDiff}%</span>`
          :"";
      // Tomma boxar döljs (Robin 2026-12-20): box med bara "–"
      // renderas inte — bara siffror som finns visas.
      // Stor PC/CM-skillnad: maxpris + vinst på båda (Robin 2026-12-20).
      const srcFactor=cond?CONDITION_FACTOR[cond]:1;
      const srcRows=blend&&blend.bigGap&&blend.cmSek&&blend.pcSek
        ?[["CM",blend.cmSek],["PC",blend.pcSek]].map(([n,v])=>{
            const val=Math.round(v*srcFactor);
            return{n,mb:Math.floor(val/1.35),out:outcomeAtPrice(val,nowPrice)};}):null;
      const srcMbLine=srcRows?`<small>${srcRows.map(r=>`${r.n} maxpris ${kr(r.mb)}`).join(" · ")}</small>`:"";
      const srcOutLine=srcRows&&nowPrice!=null?`<small>${srcRows.map(r=>`${r.n} ${r.out.amount<0?"förlust":"vinst"} ${outcomeText(r.out)}`).join(" · ")}</small>`:"";
      const quickCells=[];
      if(nowPrice!=null)quickCells.push(
        `<div class="${dispMp!=null?(underMax?"q-good":"q-bad"):""}"><span>${tot!=null?"Pris inkl. avgift":"Annonspris"}</span><strong>${format(nowPrice)}</strong>`+
        (c.currency==="EUR"?`<small>${format(tot!=null?c.catalogTotal:c.price,"EUR")}</small>`:"")+`</div>`);
      if(dispValue!=null)quickCells.push(
        `<div><span>Värde${graded?` (graderat ${esc(graded.gradeLabel)})`:cond?" (skickpris)":blend?` (${blend.label})`:""}</span><strong>${kr(dispValue)}</strong>`+
        (graded?`<small>${esc(graded.detail)}${graded.date?` · hämtat ${esc(graded.date)}`:""}</small>`
          :blend&&show?`<small>${blend.detail}</small>`:"")+
        (dispDiff?`<small>${dispDiff} mot värde</small>`:"")+`</div>`);
      if(dispMp!=null)quickCells.push(
        `<div class="${underMax?"q-good":"q-bad"}"><span>Maxpris 35% EXKL. FRAKT</span><strong>${kr(dispMp)}</strong>`+
        `<small>${tot==null?"avgift okänd — maxpriset gäller totalen":underMax?"priset under maxpriset ✓":"priset redan över ✕"}</small>${srcMbLine}</div>`);
      const outcome=dispMp!=null?outcomeAtPrice(dispValue,nowPrice):null;
      if(outcome)quickCells.push(
        `<div class="${outcome.amount<0?"q-bad":outcome.amount>0?"q-good":""}"><span>${outcome.amount<0?"Potentiell förlust":"Potentiell vinst"}</span><strong>${outcomeText(outcome)}</strong><small>${outcomePctText(outcome)} · vid priset ${tot==null?"före avgift/frakt":"före frakt"}</small>${srcOutLine}</div>`);
      const quickGrid=quickCells.length
        ?`<div class="quick${quickCells.length===1?" quick-one":""}">${quickCells.join("")}</div>`:"";
      const gradedExplain=graded&&graded.explain
        ?`<div class="small">🏷️ ${esc(graded.explain)}</div>`:"";
      const quickNote=(dispMp!=null?`<div class="small">Maxpris = ${graded?`graderat värde (${esc(graded.detail)})`:cond?"skickpris":blend?"snittpris":"standardpris"}/1,35 utan fraktavdrag — frakten okänd, dra av den själv. Gäller total inkl. Vinted-avgift.</div>`
           :isNonSingle(c)?`<div class="small">💡 Inget maxpris: ${kindLabel(c)} — inget uppskattat värde för icke-singel.</div>`
           :flagBlocked(c)?`<div class="small">💡 Inget maxpris: felaktig matchning godkänd av admin — tryck ⚠️ för att rätta.</div>`
           :c.kind==="graded"?`<div class="small">💡 Inget maxpris: graderat — inget hämtat pris ännu (betygstabellen hämtas vid nästa uppdatering).</div>`
           :`<div class="small">💡 Inget maxpris: osäker/felaktig matchning eller förseglat/lot — tryck ⚠️ för att rätta.</div>`);
      const mark=markOf(c);
      const markBadge=mark==="uninterested"?'<span class="badge uninterested">🚫 ointressant</span>':"";
      const markStar=`<button type="button" class="badge mark-star${mark==="interested"?" active":""}" data-mark="interested" data-key="${esc(cardKey(c))}" aria-pressed="${mark==="interested"}" aria-label="${mark==="interested"?"Ta bort intresse":"Markera intresse"}" title="${mark==="interested"?"Intresserad — tryck för att ta bort":"Markera intresse"}"><span class="heart" aria-hidden="true">♥</span></button>`;
      const condBadge=cond?`<span class="badge condition condition-${cond}">Skick: ${CONDITION_LABEL[cond]} · ${Math.round(CONDITION_FACTOR[cond]*100)}% av standardpris</span>`:"";
      const dupGroup=show&&cm?.idProduct?dupGroups.get(cm.idProduct):null;
      const dupBadge=dupGroup&&dupGroup.length>1?`<span class="badge dup">🔁 ${dupGroup.length} annonser · ${dupGroup[0]===c?"billigast här ✓":"billigast "+kr(totalSek(dupGroup[0])??dupGroup[0].currentPriceSek)}</span>`:"";
      const alarmBadge=isFavorite(c)&&dispMp!=null&&underMax?`<span class="badge alarm">🔔 favorit under maxpris</span>`:"";
      const ownedBadge=isOwned(c)?`<span class="badge owned">📚 äger</span>`:"";
      const corrBadge=correctionBadge(c),flgBadge=flagBadge(c);
      const flagReview=window.PokeCorrections?.flagReviewFor("vinted",c.id)||"";
      const sellerImg=sellerImageUrl(c.sellerImage),
        slides0=gallerySlides(c,sellerImg), img=slides0[0]?.src||null,
        sellerFirst=!!slides0[0]?.seller;
      const soldExact=cm&&cm.confidence==="exact"&&Number.isInteger(cm.idProduct)&&cm.name&&(cm.candidates===1||cm.productMatch==="verified-id"||cm.productMatch==="manual");
      return `<article class="card${mark?" marked-"+mark:""}" data-key="${esc(cardKey(c))}" data-condition-value="${cond}"${isNonSingle(c)?"":' data-condition-eligible="1"'}${soldExact?` data-sold-id="${cm.idProduct}" data-sold-name="${esc(cm.name)}" data-sold-label="${esc(cm.cardNumber||"")}" data-sold-set="${esc(cm.setId||"")}" data-sold-set-name="${esc(cm.setName||"")}" data-sold-variant="${esc(window.PokeCorrections?.variantFromTitle?.(c.title)||"")}" data-sold-grade="${esc(window.PokeCorrections?.normalizeGradeLabel?.(c.grade||"")||window.PokeCorrections?.gradeFromTitle?.(c.title)?.label||"")}"`:""}>
        <div class="title card-title-top"><a href="${esc(c.url)}" title="${esc(c.title)}">${esc(c.title)}</a></div><div class="imgwrap"${galleryAttrs(c,img)}>${img?`<img loading="lazy" class="cardimg${sellerFirst?" sellerimg":""}" src="${esc(img)}" data-seller-img="${esc(sellerImg||"")}" onerror="imgFallbackVinted(this)" alt="${esc(cm?cm.name:c.title)}">`:`<div class="noimg"><span>🃏</span><small>Säljarfoto saknas</small></div>`}<button type="button" class="star${isFavorite(c)?" active":""}" data-star="${esc(cardKey(c))}" title="${isFavorite(c)?"Ta bort från favoriter":"Lägg kortet som favoritsökord — notis när nytt sånt kort läggs upp"}" aria-label="Favorit" aria-pressed="${isFavorite(c)}">★</button>${galleryArrows(c,img)}${sellerFirst?`<div class="small imgcredit imgcredit-overlay">Säljarens foto · <a href="${esc(c.url)}" aria-label="Öppna annonsen på Vinted">öppna ↗</a></div>`:""}</div>
        ${c.variantNote&&!setRow?`<div class="small">⚠️ Variant enligt annonsen: <strong>${esc(c.variantNote)}</strong></div>`:""}
        <div class="body">
          <div class="badge-row-primary"><span class="badge badge-kind ${c.kind}">${kindLabel(c)}${c.grade?" · "+esc(c.grade):""}</span><span class="badge time-badge">Fast pris</span>${markStar}${flgBadge}</div>
          ${sellerRow}
          ${setRow}
          ${markBadge||condBadge||dupBadge||alarmBadge||ownedBadge||corrBadge||flagReview||c.suspect||manualOf(c)||flagBlocked(c)||(cm&&(cm.confidence!=="exact"||(cm.candidates>1&&cm.productMatch!=="verified-id"&&cm.productMatch!=="manual")))?`<div class="badge-row-secondary">${corrBadge}${flagReview}${markBadge}${condBadge}${dupBadge}${alarmBadge}${ownedBadge}${c.suspect?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ misstänkt felmatchning — tryck för att rätta</button>`:manualOf(c)?`<button type="button" class="badge manual" data-manual="${esc(cardKey(c))}" title="Manuellt matchad av dig — tryck för att ändra/ta bort">✏️ manuellt matchad: ${esc(manualOf(c).label)}</button>`:flagBlocked(c)?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Matchningen är godkänt felaktig av admin — tryck för att skriva in rätt kortnummer/set; en annan medlem accepterar den nya matchningen">⚠️ rätta matchningen</button>`:cm&&(cm.confidence!=="exact"||(cm.candidates>1&&cm.productMatch!=="verified-id"&&cm.productMatch!=="manual"))?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ osäker matchning — tryck för att rätta</button>`:""}</div>`:""}
          ${c.titleSource==="url"?`<div class="small">Rubrik från annonslänken – kontrollera kortnummer och variant på Vinted</div>`:""}
          ${quickGrid}
          <div class="links">${dispMp!=null&&underMax?`<a class="bid-btn" href="${esc(c.url)}">Till annonsen · max ${kr(dispMp)} ↗</a>`:`<a href="${esc(c.url)}">Vinted ↗</a>`}
</div>
          <button type="button" class="card-more-btn" data-card-more="${esc(cardKey(c))}" aria-expanded="${expandedCards.has(cardKey(c))}">${expandedCards.has(cardKey(c))?"Visa mindre ⌃":"Visa mer ⌄"}</button>
          <div class="card-details"${expandedCards.has(cardKey(c))?"":" hidden"}>
          ${quickNote}${gradedExplain}
          ${priceTrendLine(c)}
          ${cmLine}${pcLine}${soldLine}${window.sellerFeedbackLine?window.sellerFeedbackLine(c):""}${window.sellerRiskLine?window.sellerRiskLine(c):""}
          <div class="small">🚚 Frakt: okänd — se annonsen</div>
          ${tot!=null?`<div class="small">Annonspris: ${format(c.currentPriceSek)} · Vinted-avgift: ${format(c.buyerProtectionSek)}</div>`:""}
          <div class="marks">
            <button type="button" data-mark="uninterested" data-key="${esc(cardKey(c))}" class="${mark==="uninterested"?"active":""}" aria-pressed="${mark==="uninterested"}">🚫 Ointressant</button>
          </div>
          ${upgradeActions(c)}
          ${cond&&show&&basePriceSek(c)!=null?`<div class="small">Skickpris: ${CONDITION_LABEL[cond]} ${Math.round(CONDITION_FACTOR[cond]*100)}% av ${kr(basePriceSek(c))} = <strong>${kr(eff)}</strong> — maxpris räknat på skickpriset</div>`:""}
          <div class="links"><a href="${esc(priceChartingUrl(c))}" target="_blank" rel="noopener">PriceCharting ↗</a>
          <a href="${esc(cardmarketUrl(c))}" target="_blank" rel="noopener">Cardmarket ↗</a></div>
          </div>
        </div></article>`;
  }
  // Notislänk -> annonsprofil (se app.js PokeListingCardByUrl).
  window.PokeListingCardByUrl=function(url){
    try{
      const u=new URL(url),path=u.pathname.replace(/\/+$/ ,"");
      const id=(path.match(/\/items\/(\d+)/)||[])[1];
      const c=visibleCards().find(x=>(id&&String(x.id)===id)||
        (()=>{try{return new URL(x.url).pathname.replace(/\/+$/ ,"")===path;}catch{return false;}})());
      if(!c)return null;
      const t=document.createElement("template");
      t.innerHTML=cardHtml(c,new Map()).trim();
      return t.content.firstElementChild;
    }catch{return null;}
  };
  function render(keepKey){
    const anchor=captureAnchor(keepKey);
    const q=$("q").value.toLowerCase(),kind=$("kind").value,only=$("onlyMatched").checked,
      sort=$("sort").value,hideOver=$("hideOverMaxbid").checked,
      profitFirst=$("profitFirst").checked,
      seller=$("seller").value,condition=$("condition").value,
      quickBuy=$("quickBuy")?.checked,dupCheapest=$("dupCheapest")?.checked,
      hideOwned=$("hideOwned")?.checked;
    updateCounts();
    let list=visibleCards().filter(c=>
      (view==="all"?(seller||markOf(c)!=="uninterested")
        :view==="mismatched"?!!(c.suspect||manualOf(c)||window.PokeCorrections?.flagFor("vinted",c.id))
        :view==="favorites"?isFavorite(c)
        :markOf(c)===view)&&
      (!q||c.title.toLowerCase().includes(q)||(c.seller||"").toLowerCase().includes(q)||
        normText([c.cardmarket?.name,c.cardmarket?.setName].filter(Boolean).join(" ")).includes(normText(q)))&&
      (!kind||(kind==="nonsingle"?isNonSingle(c):kind==="lot"?c.kind==="lot":catOf(c)===kind||c.kind===kind))&&(!seller||sellerKey(c)===seller)&&
      (!condition||(condition==="unrated"?!conditionOf(c):conditionOf(c)===condition))&&
      (!only||isMatched(c))&&
      (!hideOver||!(maxPriceSek(c)!=null&&totalSek(c)!=null&&totalSek(c)>maxPriceSek(c)))&&
      (!quickBuy||(priceRatio(c)!=null&&priceRatio(c)<0.5))&&
      (!hideOwned||!isOwned(c)));
    const by={
      deal:(a,b)=>{const da=isMatched(a)?effDiffPct(a):null,db=isMatched(b)?effDiffPct(b):null;
        if(da==null&&db==null)return 0; if(da==null)return 1; if(db==null)return -1;
        return da-db||(potentialProfitSek(b)??-Infinity)-(potentialProfitSek(a)??-Infinity);},
      priceAsc:(a,b)=>(totalSek(a)??a.currentPriceSek??1e12)-(totalSek(b)??b.currentPriceSek??1e12),
      priceDesc:(a,b)=>(totalSek(b)??b.currentPriceSek??-1)-(totalSek(a)??a.currentPriceSek??-1),
      // Maxpris/värde (Robin 2026-12-20, sorteringsikonen): samma
      // siffror som kortet visar; kort utan siffra sist åt båda håll.
      maxBidDesc:(a,b)=>(displayMaxSek(b)??-Infinity)-(displayMaxSek(a)??-Infinity),
      maxBidAsc:(a,b)=>{const ma=displayMaxSek(a),mb=displayMaxSek(b);
        if(ma==null&&mb==null)return 0; if(ma==null)return 1;
        if(mb==null)return -1; return ma-mb;},
      valueDesc:(a,b)=>(displayValueSek(b)??-Infinity)-(displayValueSek(a)??-Infinity),
      valueAsc:(a,b)=>{const va=displayValueSek(a),vb=displayValueSek(b);
        if(va==null&&vb==null)return 0; if(va==null)return 1;
        if(vb==null)return -1; return va-vb;},
      seller:(a,b)=>(sellerRemainingCount(b)-sellerRemainingCount(a))||
        (a.seller||"￿").localeCompare(b.seller||"￿","sv")};
    // "Högst potentiell vinst först": samma vinstsiffra som kortet
    // visar, högst först; kort utan vinst sist. Vinner över sortvalet.
    by.profit=(a,b)=>((potentialProfitSek(b)??-Infinity)-
      (potentialProfitSek(a)??-Infinity))||by.deal(a,b);
    by.profitAsc=(a,b)=>{const pa=potentialProfitSek(a),pb=potentialProfitSek(b);
      if(pa==null&&pb==null)return by.deal(a,b);
      if(pa==null)return 1; if(pb==null)return -1; return pa-pb;};
    const dupGroups=new Map();
    for(const c of list){ if(!isMatched(c)||!c.cardmarket?.idProduct)continue;
      const k=c.cardmarket.idProduct;
      if(!dupGroups.has(k))dupGroups.set(k,[]); dupGroups.get(k).push(c); }
    for(const g of dupGroups.values())
      g.sort((a,b)=>(totalSek(a)??a.currentPriceSek??1e12)-(totalSek(b)??b.currentPriceSek??1e12));
    if(dupCheapest)list=list.filter(c=>!isMatched(c)||!c.cardmarket?.idProduct||
      dupGroups.get(c.cardmarket.idProduct)[0]===c);
    by.quick=(a,b)=>((priceRatio(a)??9)-(priceRatio(b)??9))||by.deal(a,b);
    list.sort(quickBuy?by.quick:profitFirst?by.profit:(by[sort]||by.deal));
    let panels="";
    if(seller&&view==="all"){const name=list.find(c=>c.seller)?.seller||
        cards.find(c=>sellerKey(c)===seller)?.seller||"vald säljare";
      panels+=sellerRemainingPanel(list,name);
      if(list.length)panels+=combinedPanel(list,name,true);}
    else if(view==="interested"){ const bySeller=new Map();
      for(const c of list){ const k=sellerKey(c); if(!k)continue;
        if(!bySeller.has(k))bySeller.set(k,[]); bySeller.get(k).push(c); }
      for(const g of bySeller.values())if(g.length>=2)
        panels+=combinedPanel(g,g.find(c=>c.seller)?.seller||"säljare"); }
    const total=list.length; list=list.slice(0,shown);
    const favChips=view==="favorites"
      ?`<div class="fav-chips"><strong>Favoritsökord:</strong> `+
        (favorites.length?favorites.map((f,i)=>
          `<button type="button" class="chip" data-fav-remove="${i}" title="Ta bort sökordet">★ ${esc(f.keyword)} ✕</button>`).join("")
          :"inga än — tryck på stjärnan på en annonsbild")+`</div>`:"";
    $("grid").innerHTML=panels+favChips+(total?list.map(c=>cardHtml(c,dupGroups)).join("")+(total>list.length
      ?`<div class="empty">Visar ${list.length} av ${total} kort<br><button id="more" type="button">Visa fler</button></div>`:"")
    :`<div class="empty">${view==="interested"?"Inga intressanta kort än — tryck ♥ på ett kort så hamnar det här."
        :view==="uninterested"?"Inga ointressanta kort — kort du märker 🚫 Ointressant döljs ur huvudlistan och hamnar här."
        :view==="mismatched"?"Inga felmatchade kort — misstänkta felmatchningar och manuellt korrigerade kort hamnar här."
        :view==="favorites"?"Inga annonser matchar dina favoritsökord just nu."
        :cards.length?"Inga kort matchar filtret.":"Inga Vinted-annonser har hämtats ännu."}</div>`);
    const more=$("more"); if(more)more.addEventListener("click",()=>{shown+=PAGE;render();});
    document.querySelectorAll("[data-card-more]").forEach(b=>b.addEventListener("click",()=>{
      const details=b.parentElement.querySelector(".card-details"),open=details.hidden;
      details.hidden=!open;b.setAttribute("aria-expanded",String(open));
      b.textContent=open?"Visa mindre ⌃":"Visa mer ⌄";
      if(open)expandedCards.add(b.dataset.cardMore);else expandedCards.delete(b.dataset.cardMore);}));
    restoreAnchor(anchor);
    const find=k=>visibleCards().find(x=>cardKey(x)===k);
    document.querySelectorAll("button[data-seller]").forEach(b=>b.addEventListener("click",()=>filterSeller(b.dataset.seller)));
    document.querySelectorAll("[data-clear-seller]").forEach(b=>b.addEventListener("click",()=>{
      $("seller").value="";shown=PAGE;render();window.scrollTo({top:0,behavior:"smooth"});}));
    document.querySelectorAll("[data-mark]").forEach(b=>b.addEventListener("click",()=>{
      const c=find(b.dataset.key); if(c)setMark(c,b.dataset.mark);}));
    document.querySelectorAll("[data-manual]").forEach(b=>b.addEventListener("click",()=>{
      const c=find(b.dataset.manual); if(c)manualMatchPrompt(c,b.dataset.setSwitch==="1");}));
    document.querySelectorAll("[data-star]").forEach(b=>b.addEventListener("click",()=>{
      const c=find(b.dataset.star); if(c)toggleFavorite(c);}));
    document.querySelectorAll("[data-fav-remove]").forEach(b=>b.addEventListener("click",()=>{
      const removed=favorites.splice(Number(b.dataset.favRemove),1)[0];
      if(removed)tombstones.favorites.add(normText(removed.keyword));
      saveFavorites();render();}));
  }
  document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>{
    view=b.dataset.view;shown=PAGE;
    document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("active",x===b));
    render();}));
  for(const id of ["q","kind","sort","onlyMatched","hideOverMaxbid","profitFirst","condition","quickBuy","dupCheapest","hideOwned"])
    $(id).addEventListener("input",()=>{const sel=$("seller").value;
      shown=sel&&view==="all"?Math.max(PAGE,cards.filter(c=>sellerKey(c)===sel).length):PAGE;render();});
  // Säljare vald i menyn = samma säljarvy som tryck på namnet.
  $("seller").addEventListener("input",()=>{const key=$("seller").value;
    if(key)filterSeller(key);else{shown=PAGE;render();}});
  // Extern ändring: ersätt minnet med lagringen (union skulle
  // återuppliva avmarkeringar från andra vyn). Lokala ändringar
  // sparas alltid direkt, så inget osparat tappas.
  function reloadStoresFromStorage(){
    for(const set of Object.values(tombstones))set.clear();
    marks=store(MARKS_KEY,{});markedCards=store(MARKED_KEY,{});
    conditions=store(CONDITIONS_KEY,{});manualMatches=store(MANUAL_KEY,{});
    favorites=store(FAV_KEY,[]);
  }
  window.addEventListener("storage",e=>{
    if(!e.key||e.key.startsWith("pokemon-")){
      reloadStoresFromStorage();render();}});
  window.addEventListener("focus",()=>{reloadStoresFromStorage();render();});
  function loadVinted(){
  reloadStoresFromStorage();
  return fetch("data/vinted.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("HTTP "+r.status);return r.json();})
  .then(async d=>{
    // PC-priser + sålda-arkivet före render: snitt CM+PC+sålda direkt.
    await Promise.all([refreshManualPrices(),
      window.SoldArchive?window.SoldArchive.ensureNewest().catch(()=>{}):null]);
    eurSek=Number(d.eurSek)||eurSek;
    cards=Array.isArray(d.cards)?d.cards.filter(c=>c&&typeof c.title==="string"&&Number.isFinite(c.currentPriceSek)&&safeUrl(c.url,vintedHosts)):[];
    refreshManualSnapshots();
    for(const c of cards)applyManual(c);
    for(const c of Object.values(markedCards))if(c)applyManual(c);
    for(const c of [...cards,...Object.values(markedCards)]){
      if(!c||manualOf(c))continue; const cm=c.cardmarket;
      if(cm&&priceBasisEur(cm.trendEur,cm.avg30Eur).uncertain){
        c.priceUncertain=true; cm.priceUncertain=true;
        c.normalPriceSek=null; c.diffPct=null;}}
    checkNewDealNotifications(checkFavoriteNotifications());
    checkPriceAlarms();
    if(cards.length){
      for(const c of cards)if(markOf(c))markedCards[cardKey(c)]=c;
      // Rensa ALDRIG märkning/skick för att annonsen lämnat
      // katalogen — den roterar, och det raderade Robins skick.
      saveMarks();
    }
    fillSellers();
    if(d.status==="disabled")$("status").textContent="Automatisk Vinted-hämtning är ännu inte aktiverad. Vinted-tillstånd krävs; du kan fortfarande söka direkt på Vinted.";
    else if(d.status==="paused")$("status").textContent="Automatisk hämtning pausad. "+(d.message||"")+(d.pauseUntil?" Tidigaste nästa försök: "+new Date(d.pauseUntil).toLocaleString("sv-SE"):" Kräver kontroll innan återstart.")+(cards.length?" Visar tidigare hämtade annonser.":"");
    else if(d.status==="partial")$("status").textContent=(d.message||"Hämtningen avslutades före sidgränsen.")+(d.cardmarketAvailable===false?" Cardmarket kunde inte hämtas.":"");
    else if(d.status==="error")$("status").textContent="Senaste hämtningen misslyckades. "+(cards.length?"Visar äldre data, inte livepriser. ":"")+(d.message||"");
    else if(d.cardmarketAvailable===false)$("status").textContent="Cardmarket kunde inte hämtas – annonspriser visas utan jämförelse.";
    else if(d.source==="lokal HTML")$("status").textContent="Annonser importerade från lokalt sparad HTML; tillgängligheten är inte liveverifierad.";
    else if(d.generatedAt&&Date.now()-new Date(d.generatedAt).getTime()>2*60*60*1000)
      $("status").textContent="Annonserna är äldre än två timmar. Kontrollera aktuellt pris och tillgänglighet på Vinted.";
    if(d.status==="partial"&&d.generatedAt&&Date.now()-new Date(d.generatedAt).getTime()>2*60*60*1000)
      $("status").textContent+=" Annonserna är äldre än två timmar.";
    render();
    window.dispatchEvent(new Event("poke-data-ready"));
  }).catch(()=>{
    // Misslyckad uppdatering behåller listan/scrollen, varnar diskret.
    if(cards.length){$("status").textContent="⚠️ Kunde inte hämta ny Vinted-data — visar tidigare hämtade annonser.";window.dispatchEvent(new Event("poke-data-ready"));return;}
    $("status").textContent="Vinted-data kunde inte laddas. Försök ladda om sidan eller öppna Vinted direkt.";render();window.dispatchEvent(new Event("poke-data-ready"));});
  }
  // Rättningssystemet: nya/godkända rättningar ritar om listan,
  // Ändra öppnar rätta-rutan.
  document.addEventListener("poketradera-corrections",()=>{
    if(cards.length){for(const c of cards)applyManual(c);
      for(const c of Object.values(markedCards))if(c)applyManual(c);render();}});
  document.addEventListener("poketradera-correction-change",e=>{
    const c=visibleCards().find(x=>cardKey(x)===e.detail.key);
    if(c)manualMatchPrompt(c);});
  // Snabbare hämtning (Robin 2026-12-20, som Tradera): var 2:a
  // minut, dold flik hämtar inte, direkt vid återkomst om >2 min.
  let loadVintedRunning=false,lastLoadVintedAt=0;
  const loadVintedGuarded=()=>{
    if(loadVintedRunning)return;
    loadVintedRunning=true;lastLoadVintedAt=Date.now();
    Promise.resolve(loadVinted()).catch(()=>{})
      .finally(()=>{loadVintedRunning=false;});
  };
  loadVintedGuarded();
  setInterval(()=>{if(!document.hidden)loadVintedGuarded();},2*60*1000);
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden&&Date.now()-lastLoadVintedAt>2*60*1000)
      loadVintedGuarded();
  });
})();
