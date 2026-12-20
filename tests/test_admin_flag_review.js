const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
(async()=>{
  let user={uid:"a",displayName:"a"},role="member",seq=0;
  let records={}, flagListener,noticeListener,notices=[],subs={},storage={};
  const get=(id)=>({exists:()=>Object.hasOwn(records,id),data:()=>JSON.parse(JSON.stringify(records[id]))});
  const list=(prefix,filter=()=>true)=>Object.entries(records).filter(([id,data])=>id.startsWith(prefix+"/")&&filter(data)).map(([id,data])=>({id:id.split("/")[1],data:()=>data}));
  const notify=()=>{flagListener?.({docs:list("matchFlags")});noticeListener?.({docs:list("matchFlagReviews",d=>d.recipients.includes(user.uid))});};
  const fb={
    collection:(_db,c)=>c,doc:(...args)=>args.length===1?{id:"event"+(++seq),path:args[0]+"/event"+seq}:{id:args[2],path:args[1]+"/"+args[2]},
    query:c=>c,limit:()=>1000,where:()=>0,orderBy:()=>0,
    onSnapshot:(c,cb)=>{if(c==="matchFlags")flagListener=cb;else if(c==="matchFlagReviews")noticeListener=cb;else cb({docs:[]});notify();return()=>{};},
    getDocs:async()=>({docs:list("matchFlagReviews")}),serverTimestamp:()=>1,
    runTransaction:async(_db,fn)=>{const writes=[];await fn({get:async ref=>get(ref.path),set:(ref,data)=>writes.push(()=>{records[ref.path]=data;}),update:(ref,data)=>writes.push(()=>{records[ref.path]={...records[ref.path],...data};})});writes.forEach(f=>f());notify();}
  };
  const window={poketraderaFirebase:()=>({db:{},fb,user}),poketraderaMembership:()=>({verified:true,profile:{role}}),PokeNotices:{add:(title,body,url)=>notices.push({title,body,url,uid:user.uid})}};
  const document={addEventListener:(type,fn)=>{subs[type]=fn},dispatchEvent:()=>{}};
  vm.runInNewContext(fs.readFileSync(require.resolve("../assets/corrections.js"),"utf8"),{window,document,CustomEvent:class{},localStorage:{getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v}});
  const C=window.PokeCorrections;
  const switchUser=(uid,r="member")=>{user={uid,displayName:uid};role=r;subs["poketradera-auth"]();};
  const card={source:"tradera",id:"123",title:"Test",url:"https://www.tradera.com/item/123",matchName:"Test",matchLabel:"1/2"};
  const correction={name:"Rätt",setName:"Set",label:"2/2",setId:"set",idProduct:2,trendEur:2,avg30Eur:2,trendHoloEur:null,avg30HoloEur:null,cardImage:null,cardImageStandard:false};
  const f=()=>records["matchFlags/tradera_123"];
  await C.flag(card,true);switchUser("b");await C.flag(card,true);
  assert.equal(C.priorityOf(2),"medium");assert.equal(C.priorityOf(5),"high");
  await assert.rejects(C.reviewFlag("tradera_123","accepted"),/admin/);
  switchUser("admin","admin");await C.reviewFlag("tradera_123","corrected",correction);
  assert.equal(f().status,"corrected");assert.equal(C.adminEntry("tradera","123").idProduct,2);
  assert.equal(C.pendingFlags().length,0);assert.equal(C.voterUids(f()).length,0);
  assert.equal((await C.reviewHistory()).length,1);
  switchUser("a");assert.equal(notices.filter(n=>n.uid==="a").length,1);notify();
  assert.equal(notices.filter(n=>n.uid==="a").length,1);
  switchUser("stranger");assert.equal(notices.filter(n=>n.uid==="stranger").length,0);
  switchUser("admin","admin");await C.reviewFlag("tradera_123","undo");
  assert.equal(f().status,"pending");assert.equal(C.adminEntry("tradera","123"),null);
  assert.equal(C.pendingFlags().length,1);
  await C.reviewFlag("tradera_123","accepted");
  assert.equal(C.flagBlocksCard("tradera","123",{name:"Test",cardNumber:"1/2"}),true);
  await C.reviewFlag("tradera_123","rejected");assert.equal(C.pendingFlags().length,0);
  await C.reviewFlag("tradera_123","undo");assert.equal(f().status,"accepted");
  await assert.rejects(C.reviewFlag("tradera_123","undo"),/återställt/);
  await C.reviewFlag("tradera_123","corrected",correction);
  switchUser("c");await C.flag({...card,matchName:"Rätt",matchLabel:"2/2"},true);assert.equal(f().status,"pending");
  assert.equal(C.adminEntry("tradera","123").idProduct,2);
  assert.equal(C.voterUids(f()).join(),"c");
  console.log("Admin review, correction, undo and notices OK");
})().catch(err=>{console.error(err);process.exit(1)});
