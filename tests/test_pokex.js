const assert=require("node:assert/strict"), fs=require("node:fs"), vm=require("node:vm");
const root=__dirname+"/..";
const sandbox={window:{},console,fetch:()=>Promise.reject(Error("offline"))};
vm.createContext(sandbox);
for (const name of ["sold","pokex"]) vm.runInContext(fs.readFileSync(root+"/assets/"+name+".js","utf8"),sandbox);
const {PokeX:X,SoldArchive:S}=sandbox.window;
const stamp="2026-12-20T07:13:21+01:00";
let id=0;
const row=(date,price,extra={})=>({id:++id,title:"Pikachu",kind:"ungraded",category:"single",
  endDate:date+"T12:00:00+01:00",normalPriceSek:100,finalPriceSek:price,
  finalBidCount:2,maxBidSek:74,shippingSek:0,finalVerified:true,
  cardmarket:{idProduct:1,confidence:"exact",candidates:1,finish:"standardtryck"},...extra});
const rows=[row("2026-12-18",70),row("2026-12-19",90,{normalPriceSek:200,maxBidSek:{low:100},shippingSek:null}),
  row("2026-12-19",30,{maxBidSek:null}),row("2026-12-19",40,{finalFlag:"fel"}),
  row("2026-12-19",42,{source:"vinted"}),row("2026-12-19",50,{normalPriceSek:0}),
  row("2026-12-19",0),row("2026-12-19",50,{kind:"graded"}),row("2026-12-21",10),
  row("2026-11-18",50),row("2026-12-19",60,{cardmarket:{idProduct:2,confidence:"uncertain"}})];
rows.push(rows[0]);
const m=X.calculate(rows,stamp,S.isVerified);
assert.equal(m.count,3); assert.equal(m.index,47.5);assert.equal(m.discount,52.5);
assert.equal(m.hits,2);assert.equal(m.maxCount,2);assert.equal(m.unknownShipping,1);
assert.equal(m.trend,"Ej fastställd");assert.equal(m.history.length,0);
assert.equal(X.calculate([],stamp,S.isVerified).index,null);
assert.equal(X.calculate(rows,"broken",S.isVerified),null);
const sample=(rates,products=10)=>{
  const all=[];
  for(let week=0;week<rates.length;week++) for(let d=0;d<7;d++) for(let p=0;p<products;p++){
    const date=new Date(Date.UTC(2026,11,20-rates.length*7+week*7+d)).toISOString().slice(0,10);
    all.push(row(date,rates[week],{cardmarket:{idProduct:p+1,confidence:"exact",candidates:1,finish:"standardtryck"}}));
  }
  return all;
};
for(const [rates,trend] of [[[100,120],"Bull market"],[[100,80],"Bear market"],[[100,102],"Neutral"],[[100,80,100],"Återhämtning"]]){
 const r=X.calculate(sample(rates),stamp,S.isVerified);assert.equal(r.trend,trend);assert.equal(r.recent.products,10);
}
assert.equal(X.calculate(sample([100,120],9),stamp,S.isVerified).trend,"Ej fastställd");
const split=sample([100,120]);split.slice(70).forEach(r=>r.cardmarket.finish="reverse holo");
assert.equal(X.calculate(split,stamp,S.isVerified).trend,"Ej fastställd");
const hot=sample([100,120]);
const html=X.panel(hot,{generatedAt:stamp,months:[{month:"2026-12"}]},S.isVerified,new Set(["2026-12"]));
assert.match(html,/POKÉX/);assert.match(html,/Bull market/);assert.match(html,/Historik/);assert.match(html,/20,0 %/);
assert.match(X.panel([],{generatedAt:stamp},S.isVerified,new Set()),/Inväntar/);
// Statistik har egen sida (Robin 2026-12-20): POKÉX-panelen bor
// på statistik.html, inte längre överst i Avslutade.
{
 const html=fs.readFileSync(root+"/statistik.html","utf8");
 assert.ok(html.indexOf("assets/pokex.js")<html.indexOf("assets/statistik.js"));
}
assert.match(fs.readFileSync(root+"/assets/statistik.js","utf8"),/window\.PokeX\.panel\(records, index, SA\.isVerified, SA\.loadedMonths\)/);
assert.doesNotMatch(fs.readFileSync(root+"/assets/app.js","utf8"),/PokeX\.panel/);
assert.match(fs.readFileSync(root+"/sw.js","utf8"),/"assets\/pokex.js"/);

 // Säljtryck: två fulla veckor efter arkivets startdag. Jämför
 // volym för exakt samma produkt/finish; nya produkter och pågående
 // dag får inte skapa falskt säljtryck.
const seed=row("2026-12-05",100);
const pressureSample=(prices,extraCopies=0)=>{
 const rs=[seed,...sample(prices)];
 const newest=rs.filter(r=>r.endDate>="2026-12-13");
 for(let i=0;i<extraCopies;i++)for(const r of newest)
   rs.push({...r,id:++id});
 return rs;
};
const fall=X.calculate(pressureSample([100,90],1),stamp,S.isVerified).pressure;
assert.equal(fall.signal,"Ökat säljtryck");
assert.equal(fall.score,75);assert.equal(fall.volume,100);
assert.equal(fall.previousCount,70);assert.equal(fall.recentCount,140);
const rise=X.calculate(pressureSample([100,110],1),stamp,S.isVerified).pressure;
assert.equal(rise.signal,"Ökat köptryck");assert.equal(rise.score,25);
assert.equal(X.calculate(pressureSample([100,100],2),stamp,S.isVerified).pressure.score,50);
assert.equal(X.calculate(sample([100,90]),stamp,S.isVerified).pressure,null,"arkivets startdag ska inte ingå");
assert.equal(X.calculate(pressureSample([100,90]).filter(r=>!r.endDate.startsWith("2026-12-15")),stamp,S.isVerified).pressure,null,"saknad dag");
const other=pressureSample([100,90]);
for(let i=0;i<50;i++)other.push(row("2026-12-18",5,{cardmarket:{idProduct:999,confidence:"exact",candidates:1,finish:"standardtryck"}}));
other.push(row("2026-12-20",999,{endDate:"2026-12-20T01:00:00+01:00"}));
const normal=X.calculate(other,stamp,S.isVerified).pressure;
assert.equal(normal.volume,0);assert.equal(normal.recentCount,70);assert.equal(normal.score,67);
assert.equal(X.sellingPressure({change:-10,previousCount:70,recentCount:35,previousDays:7,recentDays:7,products:10},1,20).signal,"Prispress · lägre aktivitet");
assert.equal(X.sellingPressure({change:50,previousCount:70,recentCount:140,previousDays:7,recentDays:7,products:10},1,20).score,0);
const pHtml=X.panel(pressureSample([100,90],1),{generatedAt:stamp,months:[{month:"2026-12"}]},S.isVerified,new Set(["2026-12"]));
assert.match(pHtml,/Säljtrycksindex/);assert.match(pHtml,/75 \/ 100/);assert.match(pHtml,/Ökat säljtryck/);
assert.match(X.panel(pressureSample([100,90],1),{generatedAt:stamp,months:[{month:"2026-12"}]},S.isVerified,new Set()),/Ingen signal ännu/);
assert.match(X.panel(rows,{generatedAt:stamp},S.isVerified,new Set()),/Inväntar jämförbart underlag/);

console.log("POKÉX OK");

// Uppdatering av delat arkiv: två månader laddas, ny generation ersätter
// tidigare rader och nätfel behåller senast giltiga data.
(async()=>{
 let now=Date.parse(stamp), generation="2026-12-01T12:00:00+01:00", failure=false;
 const files={"data/nov.json":{cards:[row("2026-11-29",70)]},
 "data/dec.json":{cards:[row("2026-12-01",50)]}};
 let calls=0;
 const sb={window:{},console,Date:class extends Date {static now(){return now;}},
 fetch:async url=>{
   calls++;
   if(failure) throw Error("offline");
   return {ok:true,json:async()=>url==="data/sold.json"?
     {generatedAt:generation,months:[{month:"2026-12",file:"data/dec.json"},{month:"2026-11",file:"data/nov.json"}]}:files[url]};
 }};
 vm.createContext(sb);vm.runInContext(fs.readFileSync(root+"/assets/sold.js","utf8"),sb);
 const sa=sb.window.SoldArchive;
 await sa.refreshMarket();assert.equal(sa.records().length,2);assert.equal(calls,3);
 await sa.refreshMarket();assert.equal(calls,3);
 now+=300001;generation="2026-12-01T13:00:00+01:00";
 files["data/dec.json"]={cards:[row("2026-12-01",90)]};
 await sa.refreshMarket();assert.equal(sa.records().length,2);assert.ok(sa.records().some(r=>r.finalPriceSek===90));
 now+=300001;failure=true;await sa.refreshMarket();assert.equal(sa.records().length,2);assert.equal(sa.index.generatedAt,generation);
 console.log("POKÉX archive refresh OK");
})().catch(err=>{console.error(err);process.exitCode=1;});
