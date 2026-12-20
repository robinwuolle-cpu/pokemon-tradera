const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const M = require("../assets/members.js");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root,f),"utf8");
const actor = (uid,role,status="active") => ({uid,role,status});
const owner=actor("o","owner"), admin=actor("a","admin"), member=actor("m","member"), premium=actor("p","premium"), suspended=actor("s","member","suspended");
assert.equal(M.roleOf({}),"member");
assert.equal(M.statusOf({}),"active");
assert.equal(M.isStaff(owner),true);
assert.equal(M.isStaff(admin),true);
assert.equal(M.isStaff(actor("s","admin","suspended")),false);
assert.equal(M.isStaff(member),false);
assert.equal(M.isStaff(premium),false);
assert.equal(M.canEdit(owner,admin),true);
assert.equal(M.canEdit(admin,member),true);
assert.equal(M.canEdit(admin,owner),false);
assert.equal(M.canEdit(owner,owner),false);
assert.equal(M.canEdit(admin,actor("a2","admin")),false);
assert.equal(M.canEdit(member,premium),false);
assert.equal(M.canEdit(suspended,member),false);
assert.equal(M.canChange(owner,member,"admin","active"),true);
assert.equal(M.canChange(admin,member,"admin","active"),false);
assert.equal(M.canChange(owner,member,"owner","active"),false);
assert.equal(M.canChange(admin,member,"premium","active"),true);
assert.equal(M.canChange(admin,member,"member","active"),false);
assert.equal(M.canChange(admin,member,"member","suspended"),true);
assert.equal(M.canChange(admin,suspended,"member","active"),true);
assert.equal(M.canChange(owner,member,"admin","invalid"),false);
for(const page of ["index.html","vinted.html","mix.html"]){
  const html=read(page);
  assert.match(html,/assets\/members\.css\?v=20261220account/);
  assert.match(html,/assets\/members\.js\?v=20261220account/);
  assert.match(html,/assets\/auth-chat\.js\?v=20261220account/);
}
const rules=read("firestore.rules");
assert.match(rules,/allow create: if signedIn\(\) && request.auth.uid == uid\s+&& request.resource.data.keys\(\).hasOnly\(\['name', 'photo', 'lastSeen', 'firstSeen'\]\)/);
assert.match(rules,/hasOnly\(\['name', 'photo', 'lastSeen'\]\)/);
assert.match(rules,/before.get\('role', 'member'\) != 'owner'/);
assert.match(rules,/\(owner\(\) \|\| after.role != 'admin'\)/);
assert.match(rules,/getAfter\(auditPath\(after.lastAdminAction\)\)/);
assert.match(rules,/match \/memberAudit\/\{id\}/);
assert.match(rules,/match \/systemNotices\/current/);
assert.match(rules,/allow get: if activeMember\(\)/);
assert.match(read("assets/auth-chat.js"),/membershipBlocked \? null : user/);
assert.match(read("sw.js"),/assets\/members\.js/);
assert.match(read("assets/auth-chat.js"),/window\.poketraderaSignOut = signOutAccount/);
assert.match(read("assets/auth-chat.js"),/await fb\.signOut\(auth\)/);
assert.match(read("assets/members.js"),/await window\.poketraderaSignOut\(\)/);
assert.match(read("assets/members.js"),/logout\.disabled = logoutPending/);
// Premium-förmån, statistik, mute
assert.equal(M.isPremium(premium),true);
assert.equal(M.isPremium(member),false);
assert.equal(M.isPremium(owner),true);
assert.equal(M.watchLimit(member),3);
assert.equal(M.watchLimit(premium),50);
const now=Date.now(), ts=ms=>({toMillis:()=>ms});
assert.equal(M.isMuted({mutedUntil:ts(now+1000)},now),true);
assert.equal(M.isMuted({mutedUntil:ts(now-1000)},now),false);
assert.equal(M.isMuted(null,now),false);
const st=M.memberStats([
  {uid:"1",role:"owner",status:"active",lastSeen:ts(now-1000),firstSeen:ts(now-1000)},
  {uid:"2",role:"premium",status:"active",lastSeen:ts(now-3600000),firstSeen:ts(now-30*86400000)},
  {uid:"3",role:"member",status:"suspended",lastSeen:ts(now-30*86400000),firstSeen:ts(now-1000)},
],{"2":{warningCount:2,mutedUntil:ts(now+1000)}},now);
assert.deepEqual([st.total,st.online,st.active24h,st.new7d,st.premium,st.warned,st.muted,st.suspended],[3,1,2,2,1,1,1,1]);
assert.match(rules,/match \/moderation\/\{uid\}/);
assert.match(rules,/notMuted\(\)/);
assert.match(read("assets/upgrades10.js"),/Premium ger upp till 50/);
console.log("test_members OK (client permissions and wiring; rules require emulator)");
