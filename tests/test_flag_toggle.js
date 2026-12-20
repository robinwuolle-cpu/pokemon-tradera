const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
(async () => {
  let user = {uid:"a",displayName:"A"};
  let data;
  let listen;
  const callbacks={};
  const notify=()=>listen?.({docs:data ? [{id:"tradera_123",data:()=>data}] : []});
  const win={poketraderaFirebase:()=>({db:{},user,fb:{
    collection:(_db,c)=>c,query:c=>c,limit:()=>1000,
    doc:(_db,c,id)=>id,serverTimestamp:()=>1,
    onSnapshot:(c,cb)=>{if(c==="matchFlags"){listen=cb;notify();}else cb({docs:[]});return()=>{};},
    runTransaction:async(_db,fn)=>{await fn({
      get:async()=>({exists:()=>!!data,data:()=>data}),
      set:(_id,d)=>{data=d},update:(_id,d)=>{data={...data,...d}}
    });notify();}
  }})};
  const document={addEventListener:(type,fn)=>{callbacks[type]=fn},dispatchEvent:()=>{}};
  vm.runInNewContext(fs.readFileSync(require.resolve("../assets/corrections.js"),"utf8"),
    {window:win,document,CustomEvent:class{}});
  const api=win.PokeCorrections;
  const card={source:"tradera",id:"123",title:"Test",matchName:"Test",matchLabel:"1/2"};
  const votes=()=>Array.from(data.voterUids);
  const switchUser=uid=>{user={uid,displayName:uid};callbacks["poketradera-auth"]();};
  await api.flag(card,true);assert.deepEqual(votes(),["a"]);
  await api.flag(card,true);assert.deepEqual(votes(),["a"]);
  switchUser("b");await api.flag(card,true);assert.deepEqual(votes(),["a","b"]);
  assert.equal(api.pendingFlags().length,1);
  await api.flag(card,false);assert.deepEqual(votes(),["a"]);
  switchUser("a");await api.flag(card,false);assert.deepEqual(votes(),[]);
  assert.equal(api.pendingFlags().length,0);
  assert.equal(api.flagFor("tradera","123"),null);
  switchUser("c");await api.flag(card,true);assert.deepEqual(votes(),["c"]);
  data={...data,status:"accepted"};notify();
  await api.flag(card,false);assert.deepEqual(votes(),[]);
  assert.equal(api.flagBlocksCard("tradera","123",{name:"Test",cardNumber:"1/2"}),true);
  data={...data,status:"pending",flaggedByUid:"legacy"};delete data.voterUids;notify();
  switchUser("new");await api.flag(card,true);assert.deepEqual(votes(),["legacy","new"]);
  switchUser("legacy");await api.flag(card,false);assert.deepEqual(votes(),["new"]);
  data={...data,status:"rejected"};notify();
  await api.flag(card,true);assert.deepEqual(votes(),["legacy"]);assert.equal(data.status,"pending");
  console.log("Flag toggle OK");
})().catch(err=>{console.error(err);process.exit(1)});
