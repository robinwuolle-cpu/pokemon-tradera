// POKÉX: arkiverade Tradera-slutpriser, oberoende av lokala filter,
// skickjusteringar och dagens blandade värdering. Inga nya API-anrop.
(() => {
  "use strict";
  const DAY = 864e5;
  const dayFmt = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Stockholm",
    year:"numeric", month:"2-digit", day:"2-digit"});
  const day = t => Date.parse(dayFmt.format(t) + "T00:00:00Z") / DAY;
  const label = d => new Date(d * DAY).toISOString().slice(0,10);
  const pos = n => Number.isFinite(n) && n > 0;
  const median = a => {
    const s = [...a].sort((a,b)=>a-b), i = Math.floor(s.length/2);
    return s.length % 2 ? s[i] : (s[i-1]+s[i])/2;
  };
  const blank = {index:null, discount:null, count:0, hits:0, maxCount:0, unknownShipping:0};
  function metrics(rows) {
    if (!rows.length) return {...blank};
    const value = rows.reduce((s,r)=>s+r.normalPriceSek,0);
    const final = rows.reduce((s,r)=>s+r.finalPriceSek,0);
    // Maxbud lagrat vid avslut; okänd frakt märks separat.
    const priced = rows.map(r=>({r, max:typeof r.maxBidSek === "object"
      ? r.maxBidSek?.low : r.maxBidSek})).filter(x=>pos(x.max));
    const hits = priced.filter(x=>x.r.finalPriceSek<=x.max);
    return {index:100*final/value, discount:100*(1-final/value),
      count:rows.length, hits:hits.length, maxCount:priced.length,
      unknownShipping:hits.filter(x=>x.r.maxBidExclShipping || x.r.shippingSek == null).length};
  }
  function comparison(rows, end) {
    const a = rows.filter(r=>r.day>=end-14 && r.day<end-7);
    const b = rows.filter(r=>r.day>=end-7 && r.day<end);
    // Minst 5 observerade dagar per vecka och 30 avslut per vecka.
    if ([a,b].some(rs=>rs.length<30 || new Set(rs.map(r=>r.day)).size<5)) return null;
    const groups = rs => {
      const m = new Map();
      for (const r of rs) {
        const cm = r.cardmarket, key = cm.idProduct + "|" + cm.finish;
        if (!cm.finish) continue; // blanda aldrig okänd finish med bastryck
        if (!m.has(key)) m.set(key,[]);
        m.get(key).push(r.finalPriceSek);
      }
      return m;
    };
    const g1=groups(a), g2=groups(b), changes=[];
    let previousCount=0, recentCount=0;
    for (const [k,v] of g1) {
      const w=g2.get(k);
      if (v.length>=2 && w?.length>=2) {
        changes.push(100*(median(w)/median(v)-1));
        previousCount+=v.length; recentCount+=w.length;
      }
    }
    return changes.length>=10 ? {change:median(changes), products:changes.length,
      previousCount, recentCount, previousDays:new Set(a.map(r=>r.day)).size,
      recentDays:new Set(b.map(r=>r.day)).size} : null;
  }
  // Säljtrycksindikator: jämför samma produkt-ID + finish i båda veckorna.
  // Volym förstärker prisriktningen, men ensam kan den aldrig ange köp/sälj.
  // En observerad dag före fönstret krävs för att inte räkna arkivets startdag.
  function sellingPressure(recent, first, end) {
    if (!recent || first==null || first>=end-14 ||
        recent.previousDays!==7 || recent.recentDays!==7 ||
        recent.previousCount<30 || recent.recentCount<30) return null;
    const price=recent.change;
    const volume=100*(recent.recentCount/recent.previousCount-1);
    const activity= Math.max(.5,Math.min(1.5,1+volume/100));
    // 50 = neutral; ±5 % prisförändring neutralzon. Vid ±20 %
    // och oförändrad volym når index ytterläget. Volym är en modifierare.
    const delta=Math.sign(price)*Math.max(0,Math.abs(price)-5)/15*50*activity;
    const score=Math.round(Math.max(0,Math.min(100,50-delta)));
    const direction=price < -5 ? "fallande" : price > 5 ? "stigande" : "stabil";
    const activityLabel=volume>15?"Ökande":volume < -15?"Avtagande":"Stabil";
    const signal=direction==="fallande"
      ? (volume>15?"Ökat säljtryck":volume < -15?"Prispress · lägre aktivitet":"Prispress")
      : direction==="stigande"
        ? (volume>15?"Ökat köptryck":volume < -15?"Prislyft · lägre aktivitet":"Prislyft")
        : "Neutral prisriktning";
    return {score,price,volume,signal,direction,activityLabel,
      previousCount:recent.previousCount,recentCount:recent.recentCount,products:recent.products};
  }
  function calculate(records, generatedAt, verify) {
    const cutoff = Date.parse(generatedAt);
    if (!Number.isFinite(cutoff)) return null;
    const end = day(cutoff), seen = new Set(), rows=[];
    for (const r of records) {
      const cm=r?.cardmarket, t=Date.parse(r?.endDate);
      if (!r || r.id==null || seen.has(String(r.id)) || !Number.isFinite(t) ||
          t>cutoff || r.source==="vinted" || r.kind!=="ungraded" ||
          (r.category && r.category!=="single") || r.finalVerified===false ||
          !pos(r.finalPriceSek) || !pos(r.normalPriceSek) ||
          cm?.confidence!=="exact" || !Number.isInteger(cm.idProduct) ||
          (cm.candidates!==1 && cm.productMatch!=="verified-id" && cm.productMatch!=="manual") ||
          r.priceUncertain || cm.priceUncertain || !verify(r)) continue;
      const d=day(t);
      if (d<end-30) continue;
      seen.add(String(r.id)); rows.push({...r,day:d});
    }
    const groups=new Map();
    for (const r of rows) {
      if (!groups.has(r.day)) groups.set(r.day,[]);
      groups.get(r.day).push(r);
    }
    // Visa bara observerade dagar; dagens ofullständiga data ingår i
    // nivån men inte i historikgraf eller veckotrend.
    const history=[...groups].filter(([d,rs])=>d<end && rs.length>=5)
      .sort((a,b)=>a[0]-b[0]).map(([d,rs])=>({day:d,...metrics(rs)}));
    const recent=comparison(rows,end), previous=comparison(rows,end-7);
    let trend="Ej fastställd";
    if (recent) trend=recent.change>5
      ? (previous && previous.change < -5 ? "Återhämtning" : "Bull market")
      : recent.change < -5 ? "Bear market" : "Neutral";
    const first=rows.length ? Math.min(...groups.keys()) : null;
    const pressure=sellingPressure(recent,first,end);
    return {...metrics(rows), history, recent, trend, pressure, end,
      first,
      last:rows.length ? Math.max(...groups.keys()) : null};
  }
  const num = n=>n.toLocaleString("sv-SE",{minimumFractionDigits:1,maximumFractionDigits:1});
  const signed = n=>(n>0?"+":"")+num(n)+" %";
  function graph(history) {
    if (history.length<2) return '<div class="small">Historikgrafen visas efter minst två avslutade dagar med minst fem jämförbara försäljningar per dag.</div>';
    const W=420,H=155,L=39,R=12,T=12,B=26;
    const hi=Math.max(100,...history.map(p=>p.index)),lo=Math.min(100,...history.map(p=>p.index));
    const pad=Math.max(5,(hi-lo)*.12), min=Math.max(0,lo-pad),max=hi+pad;
    const first=history[0].day,last=history.at(-1).day;
    const x=d=>L+(W-L-R)*(d-first)/(last-first), y=v=>T+(H-T-B)*(max-v)/(max-min);
    let lines="";
    history.forEach((p,i)=>{
      const prev=history[i-1];
      if(prev && p.day===prev.day+1) lines+=`<line x1="${x(prev.day)}" y1="${y(prev.index)}" x2="${x(p.day)}" y2="${y(p.index)}" class="px-line"/>`;
      lines+=`<circle cx="${x(p.day)}" cy="${y(p.index)}" r="3" class="px-dot"><title>${label(p.day)}: ${num(p.index)} · ${p.count} sålda</title></circle>`;
    });
    return `<div class="px-history"><strong>Historik · värdeindex per dag</strong><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Värdeindex per avslutad dag, ${label(first)} till ${label(last)}. Referens 100."><line x1="${L}" y1="${y(100)}" x2="${W-R}" y2="${y(100)}" class="px-ref"/><text x="2" y="${y(100)+4}">100</text>${lines}<text x="${L}" y="${H-5}">${label(first).slice(5)}</text><text x="${W-R}" y="${H-5}" text-anchor="end">${label(last).slice(5)}</text></svg><div class="small">Varje punkt = verkliga slutpriser mot sparade referensvärden. Saknade dagar lämnas tomma.</div></div>`;
  }
  function pressureHtml(m,partial) {
    const p=partial?null:m.pressure;
    const head='<div class="px-analysis px-pressure"><strong>Säljtrycksindex</strong>';
    if(!p) return head+'<div class="small">Inväntar jämförbart underlag: två hela sjudagarsperioder efter arkivets startdag, minst 30 matchade avslut och 10 gemensamma korttyper per jämförelse. Ingen signal ännu.</div></div>';
    const color=p.direction==="fallande"?"q-bad":p.direction==="stigande"?"q-good":"";
    return head+`<div class="quick"><div class="${color}"><span>Säljtryck (50 = neutral)</span><strong>${p.score} / 100</strong><small>${p.signal}</small></div><div><span>Prisförändring</span><strong>${signed(p.price)}</strong><small>Samma kort och finish</small></div><div><span>Handelsaktivitet</span><strong>${signed(p.volume)}</strong><small>${p.activityLabel} · ${p.recentCount} mot ${p.previousCount} sålda</small></div></div><p class="small">${p.products} jämförbara korttyper · ${label(m.end-7)}–${label(m.end-1)} jämfört med ${label(m.end-14)}–${label(m.end-8)}. Högt index = fallande priser, förstärkt av ökande aktivitet; lågt = stigande priser. Indikator för appens urval, inte direkt mått på utbud/efterfrågan eller bevis för orsaken till prisrörelser.</p></div>`;
  }
  function panel(records,index,verify,loadedMonths) {
    const m=calculate(records,index?.generatedAt,verify);
    const head='<section class="panel pokex-panel" aria-label="POKÉX marknadsläge"><strong>📈 POKÉX · Marknadsläget</strong>';
    if (!m || !m.count) return head+'<div class="small">Inväntar jämförbara verifierade Tradera-slutpriser från sålda-arkivet.</div></section>';
    const stale=Date.now()-Date.parse(index.generatedAt)>6*3600e3;
    const partial=(index.months||[]).some(a=>a.month>=label(m.end-30).slice(0,7) && !loadedMonths?.has(a.month));
    const trendClass=m.trend==="Bear market"?"q-bad":m.trend==="Bull market"||m.trend==="Återhämtning"?"q-good":"";
    const cell=(title,value,detail="",cls="")=>`<div class="${cls}"><span>${title}</span><strong>${value}</strong>${detail?`<small>${detail}</small>`:""}</div>`;
    const analysis=m.index<95?`Slutpriserna ligger ${num(m.discount)} % under referensvärdet. Det kan tyda på köpläge relativt Cardmarket, inte garanterad vinst.`
      :m.index>105?`Slutpriserna ligger ${num(-m.discount)} % över referensvärdet.`:"Slutpriserna ligger nära referensvärdet.";
    return head+`<p class="small">Tradera · verifierade ograderade kort · upp till 30 dagar + pågående dag · ${label(m.first)}–${label(m.last)}</p><div class="quick">`+
      cell("Marknadsindex",num(m.index)+" / 100","100 = sparat Cardmarket-värde")+
      cell("Marknadsrabatt",signed(m.discount),m.discount<0?"Premie över referens":"Under referensvärde",m.discount>0?"q-good":m.discount<0?"q-bad":"")+
      cell("Potentiella fynd",m.maxCount?num(100*m.hits/m.maxCount)+" %":"–",`${m.hits} av ${m.maxCount} med sparat maxbud${m.unknownShipping?" · "+m.unknownShipping+" utan känd frakt":""}`)+
      cell("Försäljningar",m.count.toLocaleString("sv-SE")+" st","Med verifierat slutpris och värde")+
      cell("Marknadstrend",m.trend,m.recent?`${signed(m.recent.change)} · ${m.recent.products} jämförbara kort`:"För lite jämförbar historik",trendClass)+
      '</div><div class="px-analysis"><strong>Marknadsanalys</strong><p>'+analysis+
      (m.recent?" Trenden mäter medianförändringen för samma kort och finish mellan två hela sjudagarsperioder.":" Prisriktningen kan ännu inte fastställas.")+
      '</p></div>'+pressureHtml(m,partial)+graph(m.history)+
      `<div class="small">Arkiv uppdaterat ${new Date(index.generatedAt).toLocaleString("sv-SE",{timeZone:"Europe/Stockholm"})}.${stale?" ⚠️ Arkivet är äldre än 6 timmar.":""}${partial?" Äldre månad saknas i laddat arkiv — historiken är ofullständig.":""} Oberoende av dina filter. Slutpris exkl. frakt; skick och språk kan variera. Inga Vinted-fastpriser.</div></section>`;
  }
  window.PokeX={calculate,panel,sellingPressure};
})();
