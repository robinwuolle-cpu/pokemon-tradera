// Gratis medlemspanel: befintlig Firebase Auth + users/{uid}.
// Firestore-reglerna (inte knapparna i klienten) styr all behörighet.
(function () {
  "use strict";
  const ROLES = {owner: "Ägare", admin: "Admin", premium: "Premium", member: "Medlem"};
  const PAGE = 50;
  const roleOf = p => Object.hasOwn(ROLES, p?.role) ? p.role : "member";
  const statusOf = p => p?.status === "suspended" ? "suspended" : "active";
  const isStaff = p => statusOf(p) === "active" && ["owner", "admin"].includes(roleOf(p));
  const canEdit = (actor, target) => !!actor?.uid && !!target?.uid &&
    actor.uid !== target.uid && isStaff(actor) && roleOf(target) !== "owner" &&
    (roleOf(actor) === "owner" || roleOf(target) !== "admin");
  const allowedRoles = actor => roleOf(actor) === "owner"
    ? ["member", "premium", "admin"] : ["member", "premium"];
  const canChange = (actor, target, role, status) => canEdit(actor, target) &&
    allowedRoles(actor).includes(role) && ["active", "suspended"].includes(status) &&
    (roleOf(target) !== role || statusOf(target) !== status);
  const api = {roleOf, statusOf, isStaff, canEdit, allowedRoles, canChange};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  const menu = document.getElementById("menuPanel");
  if (!menu) return;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const ctx = () => window.poketraderaFirebase?.();
  const membership = () => window.poketraderaMembership?.() || {};
  function actor() {
    const x = ctx(), m = membership();
    return x?.user && m.verified && m.profile && !m.blocked
      ? {...m.profile, uid: x.user.uid} : null;
  }

  const accountBtn = el("button", "member-menu-link", "Mitt konto");
  const adminBtn = el("button", "member-menu-link member-menu-admin", "Adminpanel");
  for (const btn of [accountBtn, adminBtn]) { btn.type = "button"; btn.hidden = true; }
  const shortcuts = el("div", "member-menu-shortcuts");
  shortcuts.append(accountBtn, adminBtn);
  menu.querySelector(".menu-panel-head").after(shortcuts);

  const dialog = el("dialog", "member-dialog");
  dialog.setAttribute("aria-labelledby", "memberTitle");
  dialog.innerHTML = `
    <div class="member-head"><h2 id="memberTitle">Mitt konto</h2><button type="button" class="member-close" aria-label="Stäng">✕</button></div>
    <div class="member-content">
      <section id="memberAccount" class="member-card"></section>
      <section id="memberAdmin" hidden>
        <div class="member-tabs" role="group" aria-label="Adminpanelens avsnitt">
          <button type="button" data-member-tab="directory">Medlemmar</button>
          <button type="button" data-member-tab="notice">Systemnotis</button>
          <button type="button" data-member-tab="audit">Logg & drift</button>
        </div>
        <p id="memberMessage" role="status" class="member-message"></p>
        <section id="memberDirectory">
          <div class="member-kpis" id="memberStats"></div>
          <div class="member-toolbar"><input type="search" id="memberSearch" placeholder="Sök namn eller UID" aria-label="Sök bland inlästa medlemmar">
            <select id="memberFilter" aria-label="Filtrera medlemmar"><option value="">Alla roller</option><option value="owner">Ägare</option><option value="admin">Admin</option><option value="premium">Premium</option><option value="member">Medlem</option><option value="suspended">Avstängda</option></select>
            <button type="button" id="memberRefresh">Uppdatera</button></div>
          <div id="memberList" class="member-list"></div>
          <button type="button" id="memberMore" hidden>Visa fler medlemmar</button>
          <p class="member-muted">Sökning och statistik gäller inlästa profiler. Äldre konton kan sakna registreringsdatum.</p>
        </section>
        <section id="memberNotice" class="member-card" hidden>
          <h3>Skicka systemnotis</h3>
          <p class="member-muted">Visas i notismenyn för inloggade aktiva medlemmar när appen är öppen eller öppnas nästa gång. Den senaste notisen ersätter den gamla.</p>
          <form id="memberNoticeForm">
            <label>Rubrik<input id="memberNoticeTitle" required maxlength="100" placeholder="Underhåll eller nyhet"></label>
            <label>Meddelande<textarea id="memberNoticeBody" maxlength="500" rows="4" placeholder="Skriv ditt meddelande"></textarea></label>
            <button type="submit" class="member-primary">Publicera till alla</button>
          </form>
          <button type="button" id="memberNoticeClear">Ta bort aktuell systemnotis</button>
        </section>
        <section id="memberAudit" hidden>
          <div class="member-card"><h3>Drift</h3><p class="member-muted">Hämtningen fortsätter via GitHub Actions. Inga GitHub-nycklar finns i appen.</p>
          <div class="member-drift"><a href="https://github.com/robinwuolle-cpu/pokemon-tradera/actions/workflows/update.yml" target="_blank" rel="noopener noreferrer">Tradera – körningar ↗</a><a href="https://github.com/robinwuolle-cpu/pokemon-tradera/actions/workflows/update-vinted.yml" target="_blank" rel="noopener noreferrer">Vinted – körningar ↗</a></div></div>
          <div class="member-card"><h3>Medlemsändringar</h3><button type="button" id="memberAuditRefresh">Hämta senaste 50</button><div id="memberAuditList"></div></div>
        </section>
      </section>
    </div>`;
  document.body.append(dialog);
  const $ = id => dialog.querySelector("#" + id);
  const msg = (message, error = false) => {
    $("memberMessage").textContent = message;
    $("memberMessage").classList.toggle("member-error", error);
  };
  const messageFor = err => err?.code === "permission-denied"
    ? "Åtkomst nekad. Kontrollera din behörighet och att de nya Firestore-reglerna är publicerade."
    : "Åtgärden misslyckades: " + (err?.code || err?.message || "okänt fel");
  let activeTab = "directory", records = [], cursor = null, more = true;
  let generation = 0, loading = false, writing = false, auditGeneration = 0;
  let openedAs = "", currentUid = "", noticeUnsub = null, noticeKey = "";
  let logoutPending = false, logoutError = "", accountSession = 0;

  function clearDirectory() {
    generation++; auditGeneration++; records = []; cursor = null; more = true;
    loading = false; writing = false; $("memberList").replaceChildren();
    $("memberStats").replaceChildren(); $("memberMore").hidden = true;
    $("memberAuditList").replaceChildren(); $("memberSearch").value = "";
    $("memberFilter").value = ""; $("memberNoticeTitle").value = "";
    $("memberNoticeBody").value = ""; msg("");
  }
  function fmt(ts) {
    try { return ts?.toDate()?.toLocaleString("sv-SE", {dateStyle:"short", timeStyle:"short"}) || "Okänt"; }
    catch { return "Okänt"; }
  }
  function online(p) {
    try { const age = Date.now() - p.lastSeen.toMillis(); return statusOf(p) === "active" && age >= -30000 && age < 300000; }
    catch { return false; }
  }

  function renderAccount() {
    const x = ctx(), m = membership(), u = x?.user;
    const card = $("memberAccount");
    card.replaceChildren();
    if (!u) return;
    card.append(el("h3", "", u.displayName || u.email || "Medlem"));
    card.append(el("p", "member-muted", m.verified ? ROLES[roleOf(m.profile)] : "Medlemsstatus väntar på servern"));
    const uid = el("code", "member-uid", u.uid);
    const copy = el("button", "", "Kopiera UID");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(u.uid); copy.textContent = "Kopierat"; }
      catch { copy.textContent = "Kopiera texten manuellt"; }
    });
    card.append(uid, copy);
    const logout = el("button", "member-danger member-logout", logoutPending ? "Loggar ut…" : "Logga ut");
    logout.type = "button";
    logout.disabled = logoutPending;
    logout.addEventListener("click", async () => {
      if (logoutPending || ctx()?.user?.uid !== u.uid) return;
      const session = accountSession;
      logoutPending = true; logoutError = "";
      renderAccount();
      try {
        await window.poketraderaSignOut();
      } catch {
        if (session === accountSession) {
          logoutPending = false;
          logoutError = "Kunde inte logga ut. Försök igen.";
          renderAccount();
        }
      }
      // Vid lyckad utloggning stänger auth-händelsen kontot och visar login.
    });
    card.append(logout);
    if (logoutError) {
      const error = el("p", "member-error", logoutError);
      error.setAttribute("role", "alert");
      card.append(error);
    }
  }
  function renderDirectory() {
    const a = actor();
    if (!isStaff(a)) return;
    const stats = $("memberStats");
    const counts = [
      ["Inlästa", records.length], ["Ägare / admin", records.filter(r=>["owner","admin"].includes(roleOf(r))).length],
      ["Online", records.filter(online).length], ["Avstängda", records.filter(r=>statusOf(r)==="suspended").length],
    ];
    stats.replaceChildren(...counts.map(([label, count]) => {
      const card = el("div","member-kpi");
      card.append(el("span","member-muted",label),el("strong","",String(count)));
      return card;
    }));
    const filter = $("memberFilter").value;
    const search = $("memberSearch").value.trim().toLocaleLowerCase("sv");
    const visible = records.filter(r => (!filter || (filter === "suspended" ? statusOf(r) === filter : roleOf(r) === filter)) &&
      (!search || (String(r.name || "")+" "+r.uid).toLocaleLowerCase("sv").includes(search)));
    const list = $("memberList");
    list.replaceChildren();
    if (!visible.length && !loading) list.append(el("p","member-muted","Inga medlemmar matchar."));
    for (const r of visible) {
      const row = el("article", "member-row");
      const info = el("div","member-info");
      const name = el("strong","member-name",r.name || "Okänt namn");
      const chips = el("div","member-chips");
      chips.append(el("span","member-role role-"+roleOf(r),ROLES[roleOf(r)]),
        el("span","member-state "+(statusOf(r)==="suspended"?"suspended":online(r)?"online":""),
          statusOf(r)==="suspended"?"Avstängd":online(r)?"Online":"Offline"));
      info.append(name,chips,el("small","member-muted","Senast aktiv: "+fmt(r.lastSeen)),
        el("small","member-muted","Registrerad: "+fmt(r.firstSeen)),
        el("small","member-uid",r.uid));
      row.append(info);
      if (canEdit(a,r)) {
        const controls = el("div","member-actions");
        const select = el("select");
        select.setAttribute("aria-label","Roll för "+(r.name || r.uid));
        for (const role of allowedRoles(a)) {
          const option = el("option","",ROLES[role]); option.value=role; select.append(option);
        }
        select.value=roleOf(r);
        const change = el("button","","Spara roll");
        const toggle = el("button",statusOf(r)==="active"?"member-danger":"",""+(statusOf(r)==="active"?"Stäng av":"Återaktivera"));
        change.type=toggle.type="button";
        change.disabled=writing; toggle.disabled=writing;
        change.addEventListener("click",()=>changeMember(r, select.value, statusOf(r)));
        toggle.addEventListener("click",()=>changeMember(r, roleOf(r),statusOf(r)==="active"?"suspended":"active"));
        controls.append(select,change,toggle); row.append(controls);
      }
      list.append(row);
    }
    $("memberMore").hidden=!more;
    $("memberMore").disabled=loading || writing;
    $("memberRefresh").disabled=loading || writing;
  }

  async function loadMembers(reset) {
    if (!isStaff(actor()) || loading || writing) return;
    if (reset) { generation++; records=[]; cursor=null; more=true; }
    if (!more) return;
    const g=generation, x=ctx(), {fb,db}=x;
    loading=true; msg("Hämtar medlemmar…"); renderDirectory();
    try {
      const constraints=[fb.orderBy(fb.documentId()),fb.limit(PAGE)];
      if (cursor) constraints.push(fb.startAfter(cursor));
      const snap=await fb.getDocsFromServer(fb.query(fb.collection(db,"users"),...constraints));
      if (g!==generation || !isStaff(actor())) return;
      records.push(...snap.docs.map(d=>({...d.data(), uid:d.id})));
      cursor=snap.docs.at(-1)||cursor;
      more=snap.docs.length===PAGE;
      msg(more ? "Visar "+records.length+" profiler. Läs in fler vid behov." : records.length+" profiler totalt.");
    } catch (e) { if (g===generation) msg(messageFor(e),true); }
    finally { if (g===generation) {loading=false; renderDirectory();} }
  }
  async function changeMember(r,role,status) {
    const a=actor(), x=ctx();
    if (writing || loading || !canChange(a,r,role,status)) return;
    if (!confirm("Ändra "+(r.name||r.uid)+" till "+ROLES[role]+" / "+(status==="active"?"aktiv":"avstängd")+"?")) return;
    const g=generation;
    writing=true; renderDirectory(); msg("Sparar…");
    try {
      const {fb,db}=x;
      const ref=fb.doc(db,"users",r.uid), log=fb.doc(fb.collection(db,"memberAudit"));
      const updated=await fb.runTransaction(db,async tx=>{
        const current=await tx.get(ref);
        if (!current.exists()) throw Error("Medlemmen finns inte.");
        const before={...current.data(),uid:r.uid};
        if (roleOf(before)!==roleOf(r)||statusOf(before)!==statusOf(r)) throw Error("Profilen har ändrats. Uppdatera listan.");
        if (!canChange(a,before,role,status)) throw Error("Ändringen är inte tillåten.");
        tx.update(ref,{role,status,lastAdminAction:log.id});
        tx.set(log,{actorUid:a.uid,targetUid:r.uid,oldRole:roleOf(before),newRole:role,
          oldStatus:statusOf(before),newStatus:status,ts:fb.serverTimestamp()});
        return {...before,role,status};
      });
      if (g!==generation) return;
      records=records.map(p=>p.uid===r.uid?updated:p);
      msg("Medlemsändringen är sparad.");
    } catch(e) { if(g===generation) msg(messageFor(e),true); }
    finally { if(g===generation){writing=false;renderDirectory();} }
  }

  async function loadAudit() {
    if (!isStaff(actor())) return;
    const g=++auditGeneration, x=ctx();
    $("memberAuditList").textContent="Hämtar logg…";
    try {
      const {fb,db}=x;
      const snap=await fb.getDocsFromServer(fb.query(fb.collection(db,"memberAudit"),fb.orderBy("ts","desc"),fb.limit(PAGE)));
      if(g!==auditGeneration||!isStaff(actor()))return;
      const nodes=snap.docs.map(d=>{
        const v=d.data(), row=el("div","member-audit-row");
        row.append(el("strong","",ROLES[v.oldRole]+" → "+ROLES[v.newRole]+" · "+v.oldStatus+" → "+v.newStatus),
          el("small","member-muted",fmt(v.ts)),el("small","member-uid","Medlem: "+v.targetUid),
          el("small","member-uid","Ändrad av: "+v.actorUid));
        return row;
      });
      $("memberAuditList").replaceChildren(...(nodes.length?nodes:[el("p","member-muted","Inga ändringar ännu.")]));
    } catch(e){if(g===auditGeneration)$("memberAuditList").textContent=messageFor(e);}
  }
  async function editNotice(remove) {
    const a=actor(), x=ctx();
    if(!isStaff(a) || writing)return;
    const title=$("memberNoticeTitle").value.trim(), body=$("memberNoticeBody").value.trim();
    if(!remove&&!title){msg("Skriv en rubrik.",true);return;}
    if(!confirm(remove?"Ta bort den aktuella systemnotisen?":"Publicera systemnotis till alla aktiva medlemmar?"))return;
    const g=generation;
    writing=true; msg("Sparar…");
    try{
      const {fb,db}=x, ref=fb.doc(db,"systemNotices","current");
      if(remove) await fb.deleteDoc(ref);
      else await fb.setDoc(ref,{title,body,actorUid:a.uid,ts:fb.serverTimestamp()});
      if(g===generation){msg(remove?"Systemnotisen är borttagen.":"Systemnotisen är publicerad.");$("memberNoticeForm").reset();}
    }catch(e){if(g===generation)msg(messageFor(e),true);}
    finally{if(g===generation)writing=false;}
  }
  function watchNotice() {
    const x=ctx(), uid=x?.user?.uid || "", m=membership();
    if(uid===noticeKey)return;
    if(noticeUnsub)noticeUnsub();
    noticeUnsub=null;noticeKey=uid;
    if(!uid||m.blocked)return;
    let seen="";
    const key="pokescalpergang-system-notice-v1-"+uid;
    try{seen=localStorage.getItem(key)||"";}catch{}
    noticeUnsub=x.fb.onSnapshot(x.fb.doc(x.db,"systemNotices","current"),snap=>{
      if(noticeKey!==uid||snap.metadata.fromCache||snap.metadata.hasPendingWrites||!snap.exists())return;
      const data=snap.data(), ts=data.ts;
      if(!ts?.toMillis || !data.title)return;
      const id=String(ts.seconds)+":"+String(ts.nanoseconds);
      if(id===seen||!window.PokeNotices)return;
      seen=id; window.PokeNotices.add("System: "+data.title,data.body);
      try{localStorage.setItem(key,id);}catch{}
    },()=>{}); // äldre regler: inte aktiverat ännu
  }
  function setTab(tab) {
    activeTab=tab;
    for(const [name,id] of [["directory","memberDirectory"],["notice","memberNotice"],["audit","memberAudit"]]) $(id).hidden=name!==tab;
    dialog.querySelectorAll("[data-member-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.memberTab===tab)));
    if(tab==="audit")loadAudit();
  }
  function sync() {
    const x=ctx(), uid=x?.user?.uid||"", a=actor();
    if (uid !== currentUid) {
      const wasSignedIn = !!currentUid;
      currentUid = uid; accountSession++;
      logoutPending = false; logoutError = "";
      if (dialog.open) dialog.close();
      $("memberAccount").replaceChildren();
      clearDirectory();
      if (wasSignedIn && !uid && !menu.hidden) menu.querySelector(".menu-panel-close")?.click();
    }
    accountBtn.hidden=!uid;
    adminBtn.hidden=!isStaff(a);
    if(dialog.open && openedAs==="admin" && !isStaff(a)){dialog.close();clearDirectory();}
    else if(dialog.open&&openedAs==="account")renderAccount();
    watchNotice();
  }
  function open(mode){
    if(!ctx()?.user||mode==="admin"&&!isStaff(actor()))return;
    openedAs=mode;
    $("memberTitle").textContent=mode==="admin"?"Adminpanel":"Mitt konto";
    $("memberAdmin").hidden=mode!=="admin";$("memberAccount").hidden=mode==="admin";
    if(mode==="account")renderAccount();
    if(!dialog.open)dialog.showModal();
    if(mode==="admin"){clearDirectory();setTab("directory");loadMembers(true);}
  }
  accountBtn.addEventListener("click",()=>open("account"));
  adminBtn.addEventListener("click",()=>open("admin"));
  dialog.querySelector(".member-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",clearDirectory);
  dialog.querySelectorAll("[data-member-tab]").forEach(b=>b.addEventListener("click",()=>setTab(b.dataset.memberTab)));
  $("memberSearch").addEventListener("input",renderDirectory);
  $("memberFilter").addEventListener("change",renderDirectory);
  $("memberRefresh").addEventListener("click",()=>loadMembers(true));
  $("memberMore").addEventListener("click",()=>loadMembers(false));
  $("memberAuditRefresh").addEventListener("click",loadAudit);
  $("memberNoticeForm").addEventListener("submit",e=>{e.preventDefault();editNotice(false);});
  $("memberNoticeClear").addEventListener("click",()=>editNotice(true));
  document.addEventListener("poketradera-auth",sync);
  document.addEventListener("poketradera-member",sync);
  sync();
})();
