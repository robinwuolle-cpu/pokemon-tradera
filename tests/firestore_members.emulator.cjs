// Run ONLY against a local Firestore emulator (never production).
// Requires firebase & @firebase/rules-unit-testing; instructions in ADMIN-SETUP.md.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const {initializeTestEnvironment,assertFails,assertSucceeds}=require("@firebase/rules-unit-testing");
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,query,limit,writeBatch,serverTimestamp}=require("firebase/firestore");
(async()=>{
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error("Local emulator required");
  const env=await initializeTestEnvironment({projectId:"demo-poketradera",firestore:{rules:fs.readFileSync("firestore.rules","utf8")}});
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const [uid,role] of [["owner","owner"],["admin","admin"],["member","member"],["other","member"]])
        await setDoc(doc(db,"users",uid),{name:uid,photo:"",lastSeen:serverTimestamp(),role,status:"active"});
      await setDoc(doc(db,"chatMessages","chat"),{uid:"owner",name:"owner",text:"hello",ts:serverTimestamp()});
      await setDoc(doc(db,"whispers","pm"),{fromUid:"owner",toUid:"other",participants:["owner","other"]});
    });
    const db=uid=>env.authenticatedContext(uid,{name:uid}).firestore();
    const anon=env.unauthenticatedContext().firestore();
    const change=(db,actor,target,oldRole,newRole,oldStatus,newStatus,id)=>{
      const batch=writeBatch(db);
      batch.update(doc(db,"users",target),{role:newRole,status:newStatus,lastAdminAction:id});
      batch.set(doc(db,"memberAudit",id),{actorUid:actor,targetUid:target,oldRole,newRole,oldStatus,newStatus,ts:serverTimestamp()});
      return batch.commit();
    };
    await assertFails(getDocs(query(collection(anon,"users"),limit(50))));
    await assertSucceeds(getDocs(query(collection(db("admin"),"users"),limit(50))));
    await assertFails(setDoc(doc(db("new"),"users","new"),{name:"new",photo:"",lastSeen:serverTimestamp(),role:"owner"}));
    await assertSucceeds(setDoc(doc(db("new"),"users","new"),{name:"new",photo:"",lastSeen:serverTimestamp(),firstSeen:serverTimestamp()}));
    await assertFails(updateDoc(doc(db("member"),"users","member"),{role:"admin"}));
    await assertSucceeds(updateDoc(doc(db("member"),"users","member"),{lastSeen:serverTimestamp()}));
    await assertFails(updateDoc(doc(db("admin"),"users","member"),{role:"premium",status:"active",lastAdminAction:"missing"}));
    await assertFails(change(db("admin"),"admin","member","member","admin","active","active","bad1"));
    await assertFails(change(db("admin"),"admin","owner","owner","member","active","active","bad2"));
    await assertFails(change(db("owner"),"owner","owner","owner","member","active","active","bad3"));
    await assertFails(change(db("owner"),"owner","member","member","owner","active","active","bad4"));
    await assertSucceeds(change(db("owner"),"owner","member","member","admin","active","active","good1"));
    await assertFails(change(db("admin"),"admin","member","admin","member","active","active","bad5"));
    await assertSucceeds(change(db("admin"),"admin","other","member","premium","active","active","good2"));
    await assertSucceeds(change(db("admin"),"admin","other","premium","premium","active","suspended","good3"));
    await assertSucceeds(getDoc(doc(db("other"),"users","other"))); // kan se egen status
    await assertFails(getDoc(doc(db("other"),"chatMessages","chat")));
    await assertFails(getDoc(doc(db("other"),"whispers","pm")));
    await assertFails(updateDoc(doc(db("other"),"users","other"),{lastSeen:serverTimestamp()}));
    await assertFails(getDocs(query(collection(db("new"),"memberAudit"),limit(50))));
    await assertFails(getDoc(doc(db("admin"),"whispers","pm"))); // admin kan inte läsa andras PM
    await assertSucceeds(getDoc(doc(db("owner"),"memberAudit","good1")));
    await assertFails(setDoc(doc(db("owner"),"memberAudit","fake"),{actorUid:"owner",targetUid:"member",oldRole:"member",newRole:"admin",oldStatus:"active",newStatus:"active",ts:serverTimestamp()}));
    await assertFails(updateDoc(doc(db("owner"),"memberAudit","good1"),{newRole:"owner"}));
    const data={title:"Test",body:"Info",actorUid:"admin",ts:serverTimestamp()};
    await assertFails(setDoc(doc(db("new"),"systemNotices","current"),{...data,actorUid:"new"}));
    await assertSucceeds(setDoc(doc(db("admin"),"systemNotices","current"),data));
    await assertSucceeds(getDoc(doc(db("new"),"systemNotices","current")));
    await assertFails(getDoc(doc(db("other"),"systemNotices","current")));
    await assertSucceeds(change(db("admin"),"admin","other","premium","premium","suspended","active","good4"));
    assert.equal((await getDoc(doc(db("other"),"users","other"))).data().status,"active");
    const stored={favorites:'[]',owned:'[]',watches:'[]',preferences:'{}',profile:'{}',updatedAt:serverTimestamp()};
    const account=(actor,target)=>doc(db(actor),"accountData",target);
    await assertSucceeds(setDoc(account("new","new"),stored));
    await assertSucceeds(getDoc(account("new","new")));
    await assertSucceeds(updateDoc(account("new","new"),{favorites:'[{"keyword":"Pikachu"}]',updatedAt:serverTimestamp()}));
    await assertFails(getDoc(account("admin","new")));
    await assertFails(getDoc(account("owner","new")));
    await assertFails(getDoc(doc(anon,"accountData","new")));
    await assertFails(getDocs(collection(db("new"),"accountData")));
    await assertFails(setDoc(account("new","member"),stored));
    await assertFails(updateDoc(account("new","new"),{role:"owner",updatedAt:serverTimestamp()}));
    await assertFails(updateDoc(account("new","new"),{favorites:"x".repeat(120001),updatedAt:serverTimestamp()}));
    await assertFails(updateDoc(account("new","new"),{profile:123,updatedAt:serverTimestamp()}));
    await assertFails(updateDoc(account("new","new"),{profile:"{}"}));
    await assertSucceeds(setDoc(account("other","other"),stored));
    await assertSucceeds(change(db("admin"),"admin","other","premium","premium","active","suspended","good5"));
    await assertFails(getDoc(account("other","other")));
    await assertFails(updateDoc(account("other","other"),{favorites:'[]',updatedAt:serverTimestamp()}));
    const warning={warningText:"Test",warningCount:1,mutedUntil:new Date(Date.now()+3600000),actorUid:"admin",ts:serverTimestamp()};
    const mod=(a,t)=>doc(db(a),"moderation",t);
    await assertFails(setDoc(mod("admin","owner"),warning));
    await assertFails(setDoc(mod("admin","member"),warning)); // target is admin
    await assertFails(setDoc(mod("new","admin"),{...warning,actorUid:"new"}));
    await assertSucceeds(setDoc(mod("admin","new"),warning));
    await assertSucceeds(getDoc(mod("new","new")));
    await assertFails(getDoc(mod("other","new")));
    await assertFails(setDoc(doc(db("new"),"chatMessages","muted"),{uid:"new",name:"new",text:"hello",ts:serverTimestamp()}));
    await assertFails(setDoc(doc(db("new"),"whispers","muted"),{fromUid:"new",fromName:"new",toUid:"owner",toName:"owner",participants:["new","owner"],text:"hi",ts:serverTimestamp()}));
    await assertSucceeds(updateDoc(mod("admin","new"),{mutedUntil:null,ts:serverTimestamp()}));
    await assertSucceeds(setDoc(doc(db("new"),"chatMessages","unmuted"),{uid:"new",name:"new",text:"hello",ts:serverTimestamp()}));
    const flag=(uid,id="tradera_123")=>doc(db(uid),"matchFlags",id);
    const flagData={source:"tradera",itemId:"123",title:"Test",url:"",matchName:"Test",matchLabel:"1/2",flaggedByUid:"new",flaggedByName:"new",voterUids:["new"],status:"pending",reviewedByUid:null,reviewedByName:null,ts:serverTimestamp(),reviewedTs:null};
    await assertFails(setDoc(flag("new","wrong"),flagData));
    await assertFails(setDoc(flag("new"),{...flagData,voterUids:["new","owner"]}));
    await assertSucceeds(setDoc(flag("new"),flagData));
    await assertSucceeds(updateDoc(flag("owner"),{voterUids:["new","owner"]}));
    await assertFails(updateDoc(flag("new"),{voterUids:["new"]}));
    await assertFails(updateDoc(flag("new"),{voterUids:["new","owner","new"]}));
    await assertFails(updateDoc(flag("other"),{voterUids:["new","owner","other"]})); // suspended
    await assertFails(updateDoc(flag("new"),{status:"accepted",reviewedByUid:"new",reviewedByName:"new",reviewedTs:serverTimestamp()}));
    await assertSucceeds(updateDoc(flag("new"),{voterUids:["owner"]}));
    await assertSucceeds(updateDoc(flag("owner"),{voterUids:[]}));
    await assertFails(updateDoc(flag("owner"),{status:"accepted",reviewedByUid:"owner",reviewedByName:"owner",reviewedTs:serverTimestamp()}));
    await assertSucceeds(updateDoc(flag("new"),{voterUids:["new"]}));
    const event=(uid,id)=>doc(db(uid),"matchFlagReviews",id);
    const review=(uid,eventId,action,beforeStatus,afterStatus,recipients,beforeCorrection=null,afterCorrection=null)=>{
      const batch=writeBatch(db(uid));
      batch.update(flag(uid),{status:afterStatus,adminCorrection:afterCorrection,reviewId:eventId,
        reviewedByUid:uid,reviewedByName:uid,reviewedTs:serverTimestamp()});
      batch.set(event(uid,eventId),{flagId:"tradera_123",source:"tradera",itemId:"123",
        title:"Test",url:"",matchName:"Test",matchLabel:"1/2",action,beforeStatus,afterStatus,
        beforeCorrection,afterCorrection,recipients,actorUid:uid,actorName:uid,ts:serverTimestamp()});
      return batch.commit();
    };
    await assertFails(review("new","badreview","accepted","pending","accepted",["new"]));
    await assertFails(review("owner","badrecipient","accepted","pending","accepted",["owner"]));
    await assertSucceeds(review("owner","accept","accepted","pending","accepted",["new"]));
    await assertSucceeds(getDoc(event("new","accept")));
    await assertFails(getDoc(event("other","accept")));
    await assertFails(updateDoc(event("owner","accept"),{title:"changed"}));
    const correction={name:"Rätt",setName:"Set",label:"2/2",setId:"set",idProduct:2,trendEur:2,avg30Eur:2,trendHoloEur:null,avg30HoloEur:null,cardImage:null,cardImageStandard:false};
    await assertFails(updateDoc(flag("new"),{adminCorrection:correction}));
    await assertSucceeds(review("owner","correct","corrected","accepted","corrected",["new"],null,correction));
    await assertSucceeds(review("owner","undo","undo","corrected","accepted",["new"],correction,null));
    await assertFails(review("owner","undotwice","undo","accepted","pending",["new"]));
    await assertSucceeds(updateDoc(flag("new"),{voterUids:[]}));
    assert.equal((await getDoc(flag("new"))).data().status,"accepted");
    console.log("Firestore emulator membership, moderation and private account rules OK");
  } finally {await env.cleanup();}
})().catch(err=>{console.error(err);process.exitCode=1;});
