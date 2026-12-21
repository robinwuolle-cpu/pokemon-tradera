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
  const isPremium = p => statusOf(p) === "active" &&
    ["premium", "admin", "owner"].includes(roleOf(p));
  // Premium-förmån: fler setbevakningar (medlem 3, premium/staff 50).
  const watchLimit = p => isPremium(p) ? 50 : 3;
  const tsMs = ts => { try { return ts?.toMillis?.() ?? (ts instanceof Date ? ts.getTime() : null); } catch { return null; } };
  const isMuted = (mod, now = Date.now()) => {
    const until = tsMs(mod?.mutedUntil);
    return until != null && until > now;
  };
  function memberStats(records, moderation = {}, now = Date.now()) {
    const day = 86400000;
    const recent = (r, ms) => { const t = tsMs(r.lastSeen); return t != null && now - t < ms && t - now < 300000; };
    return {
      total: records.length,
      owners: records.filter(r => roleOf(r) === "owner").length,
      admins: records.filter(r => roleOf(r) === "admin").length,
      premium: records.filter(r => roleOf(r) === "premium").length,
      members: records.filter(r => roleOf(r) === "member").length,
      suspended: records.filter(r => statusOf(r) === "suspended").length,
      online: records.filter(r => { const t = tsMs(r.lastSeen);
        return statusOf(r) === "active" && t != null && now - t < 300000 && t - now < 300000; }).length,
      active24h: records.filter(r => recent(r, day)).length,
      active7d: records.filter(r => recent(r, 7 * day)).length,
      new7d: records.filter(r => { const t = tsMs(r.firstSeen); return t != null && now - t < 7 * day; }).length,
      warned: records.filter(r => (moderation[r.uid]?.warningCount || 0) > 0).length,
      muted: records.filter(r => isMuted(moderation[r.uid], now)).length,
    };
  }
  // Varning/mute ska hamna i medlemmens notifikationer (Robin
  // 2026-12-20), inte bara under Mitt konto. Ren jämförelse
  // före/efter så varje händelse ger exakt en notis: ny varning
  // (räknaren ökar), ny/förlängd mute, borttagen mute. Oförändrat
  // fält vid den andra åtgärden ger ingen dubblett.
  function moderationNotices(prev, cur, now = Date.now()) {
    const out = [];
    const prevWarn = prev?.warningCount || 0, warn = cur?.warningCount || 0;
    if (warn > prevWarn)
      out.push({kind: "warn", title: "⚠️ Varning från admin",
        body: String(cur.warningText || "Du har fått en varning.")});
    const prevUntil = tsMs(prev?.mutedUntil), until = tsMs(cur?.mutedUntil);
    if (until != null && until > now && (prevUntil == null || until > prevUntil))
      out.push({kind: "mute", title: "🔇 Du är mutad i chatt/PM",
        body: "Mutad till " + new Date(until).toLocaleString("sv-SE",
          {dateStyle: "short", timeStyle: "short"}) + "."});
    else if (prevUntil != null && prevUntil > now && cur?.mutedUntil == null)
      out.push({kind: "unmute", title: "🔊 Mute borttagen",
        body: "Du kan skriva i chatt/PM igen."});
    return out;
  }
  const api = {roleOf, statusOf, isStaff, canEdit, allowedRoles, canChange,
    isPremium, watchLimit, isMuted, memberStats, moderationNotices};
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
          <button type="button" data-member-tab="flags">Flaggade annonser</button>
          <button type="button" data-member-tab="soldflags">Flaggade sålda</button>
          <button type="button" data-member-tab="notice">Systemnotis</button>
          <button type="button" data-member-tab="audit">Logg & drift</button>
        </div>
        <p id="memberMessage" role="status" class="member-message"></p>
        <section id="memberDirectory">
          <div class="member-kpis" id="memberStats"></div>
          <div class="member-toolbar"><input type="search" id="memberSearch" placeholder="Sök namn eller UID" aria-label="Sök bland inlästa medlemmar">
            <select id="memberFilter" aria-label="Filtrera medlemmar"><option value="">Alla roller</option><option value="owner">Ägare</option><option value="admin">Admin</option><option value="premium">Premium</option><option value="member">Medlem</option><option value="suspended">Avstängda</option><option value="warned">Varnade</option><option value="muted">Mutade</option></select>
            <button type="button" id="memberRefresh">Uppdatera</button></div>
          <div id="memberList" class="member-list"></div>
          <button type="button" id="memberMore" hidden>Visa fler medlemmar</button>
          <p class="member-muted">Sökning och statistik gäller inlästa profiler. Äldre konton kan sakna registreringsdatum.</p>
        </section>
        <section id="memberFlags" hidden>
          <div class="member-toolbar"><select id="memberFlagFilter" aria-label="Visa flaggade annonser"><option value="pending">Väntar på granskning</option><option value="reviewed">Granskade annonser</option></select></div>
          <div id="memberFlagList" class="member-list"></div>
          <div class="member-card"><h3>Rättningar &amp; setbyten — vem har bytt</h3><div id="memberCorrectionList" class="member-list"></div></div>
        </section>
        <section id="memberSoldFlags" hidden>
          <p class="member-muted">Sålda poster som flaggats i statistiken (felmatchning, avvikande slutpris, original/nytryck, graderat m.m.) räknas inte i snitt/graf. Granska manuellt: korrigera matchningen så posten flyttas till rätt korts tabell, godkänn posten så den räknas som den är, eller bekräfta flaggan så den hålls utanför. Beslutet gäller för alla, ger +1 adminpoäng per ärende och loggas under Logg &amp; drift (vem korrigerade vad).</p>
          <div class="member-toolbar">
            <select id="memberSoldFlagFilter" aria-label="Visa flaggade sålda"><option value="pending">Väntar på granskning</option><option value="reviewed">Granskade</option></select>
            <select id="memberSoldFlagReason" aria-label="Filtrera på flaggskäl"><option value="">Alla skäl</option><option value="match">Felmatchning / osäker</option><option value="reprint">Original / nytryck</option><option value="deviation">Avviker mot värde</option><option value="graded">Graderat / annan prisnivå</option><option value="price">Slutprisproblem</option></select>
            <input type="search" id="memberSoldFlagSearch" placeholder="Sök titel, kort eller säljare" aria-label="Sök bland flaggade sålda">
            <button type="button" id="memberSoldFlagRefresh">Uppdatera</button>
          </div>
          <p id="memberSoldFlagSummary" class="member-muted" role="status"></p>
          <div id="memberSoldFlagList" class="member-list"></div>
          <button type="button" id="memberSoldFlagMore" hidden>Visa fler</button>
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
          <div class="member-card"><h3>🏆 Adminpoäng</h3><p class="member-muted">+1 poäng per granskat ärende (korrigera, godkänn eller avvisa flaggad annons/såld post). Samma ärende igen ger ingen ny poäng och ångrat beslut tar bort poängen. Räknas ur korrigeringsloggen nedan (senaste 1 000 besluten).</p><div id="memberAdminPoints" class="member-list"></div></div>
          <div class="member-card"><h3>Korrigeringslogg — vem har korrigerat vad</h3><button type="button" id="memberFlagHistoryRefresh">Uppdatera loggen</button><div id="memberFlagHistory" class="member-list"></div></div>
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
  let logoutPending = false, logoutError = "", accountSession = 0, accountSignature = "";
  let moderation = {}, ownModeration = null, ownModUid = "";
  let modUnsub = null, modKey = "";

  function clearDirectory() {
    generation++; auditGeneration++; records = []; moderation = {}; cursor = null; more = true;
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
    accountSignature=JSON.stringify([u.uid,m.verified,roleOf(m.profile),statusOf(m.profile),fmt(m.profile?.firstSeen),m.error||""]);
    card.append(el("h3", "member-account-name", u.displayName || u.email || "Medlem"));
    card.append(el("p", "member-muted", m.verified ? ROLES[roleOf(m.profile)] + " · " + (statusOf(m.profile)==="active"?"Aktiv":"Avstängd") : "Medlemsstatus väntar på servern"));
    if (!m.verified) {
      // Ärligt besked + omstart i stället för tyst dold Adminpanel:
      // knappen visas först när servern bekräftat rollen.
      if (m.error) card.append(el("p", "member-error",
        "Kunde inte läsa medlemsstatus (" + m.error + "). Adminpanelen visas först när rollen bekräftats av servern."));
      const retry = el("button", "", "Försök igen");
      retry.type = "button";
      retry.addEventListener("click", () =>
        document.dispatchEvent(new CustomEvent("poketradera-member-retry")));
      card.append(retry);
    }
    const since=m.profile?.firstSeen ? fmt(m.profile.firstSeen) : (u.metadata?.creationTime ? new Date(u.metadata.creationTime).toLocaleDateString("sv-SE") : "Okänt");
    card.append(el("p","member-muted","Medlem sedan: "+since));
    if (m.verified) card.append(el("p", "member-muted", isPremium(m.profile)
      ? "⭐ Premium: upp till 50 setbevakningar och kan acceptera manuella matchningar."
      : "Medlem: upp till 3 setbevakningar, kan göra manuella matchningar och flagga felaktiga matchningar. Premium ger upp till 50 setbevakningar och kan acceptera matchningar."));
    const modBox=el("div","account-moderation");
    card.append(modBox);
    paintOwnModeration();
    loadOwnModeration(u.uid);
    const uid = el("code", "member-uid", u.uid);
    const copy = el("button", "", "Kopiera UID");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(u.uid); copy.textContent = "Kopierat"; }
      catch { copy.textContent = "Kopiera texten manuellt"; }
    });
    card.append(uid, copy);
    window.PokeAccountUI?.mount(card,u);
    const logout = el("button", "member-danger member-logout", logoutPending ? "Loggar ut…" : "Logga ut");
    logout.type = "button";
    logout.disabled = logoutPending;
    logout.addEventListener("click", async () => {
      if (logoutPending || ctx()?.user?.uid !== u.uid) return;
      if(window.PokeAccount?.hasPending() && !confirm("Du har ändringar som ännu inte synkroniserats. Logga ut ändå?"))return;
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
  function paintOwnModeration(){
    const box=$("memberAccount").querySelector(".account-moderation");
    if(!box)return;
    box.replaceChildren();
    if(ownModeration?.warningText)box.append(el("p","member-error","⚠️ Varning från admin: "+ownModeration.warningText));
    if(isMuted(ownModeration))box.append(el("p","member-error","🔇 Du är mutad i chatt/PM till "+fmt(ownModeration.mutedUntil)+"."));
    box.hidden=!box.children.length;
  }
  async function loadOwnModeration(uid) {
    if (ownModUid === uid) return;
    ownModUid = uid;
    try {
      const x = ctx(); if (!x?.db) return;
      const snap = await x.fb.getDoc(x.fb.doc(x.db, "moderation", uid));
      if (ownModUid !== uid || ctx()?.user?.uid !== uid) return;
      ownModeration = snap.exists() ? snap.data() : null;
      if (dialog.open && openedAs === "account") paintOwnModeration();
    } catch { ownModUid = ""; /* regler ej publicerade ännu */ }
  }
  async function moderate(r, kind) {
    const a = actor(), x = ctx();
    if (writing || loading || !canEdit(a, r)) return;
    const cur = moderation[r.uid] || {};
    let warningText = cur.warningText || "", warningCount = cur.warningCount || 0;
    let mutedUntil = cur.mutedUntil || null;
    if (kind === "warn") {
      const text = prompt("Varning till " + (r.name || r.uid) + " (hamnar i medlemmens notifikationer och under Mitt konto):", warningText);
      if (!text?.trim()) return;
      warningText = text.trim().slice(0, 300); warningCount++;
    } else if (kind === "mute") {
      if (!confirm("Muta " + (r.name || r.uid) + " i chatt/PM i 24 timmar?")) return;
      mutedUntil = new Date(Date.now() + 86400000);
    } else if (kind === "unmute") {
      if (!confirm("Ta bort mute för " + (r.name || r.uid) + "?")) return;
      mutedUntil = null;
    }
    const g = generation; writing = true; renderDirectory(); msg("Sparar…");
    try {
      const {fb, db} = x;
      const data = {warningText, warningCount, mutedUntil,
        actorUid: a.uid, ts: fb.serverTimestamp()};
      await fb.setDoc(fb.doc(db, "moderation", r.uid), data);
      if (g !== generation) return;
      moderation[r.uid] = {...data, ts: null};
      msg(kind === "warn" ? "Varningen är sparad och hamnar i medlemmens notifikationer." : kind === "mute" ? "Medlemmen är mutad 24 timmar och får en notifikation." : "Mute borttagen — medlemmen får en notifikation.");
    } catch (e) { if (g === generation) msg(messageFor(e), true); }
    finally { if (g === generation) { writing = false; renderDirectory(); } }
  }
  function renderDirectory() {
    const a = actor();
    if (!isStaff(a)) return;
    const stats = $("memberStats");
    const st = memberStats(records, moderation);
    const counts = [
      ["Inlästa", st.total], ["Online", st.online],
      ["Aktiva 24 h", st.active24h], ["Aktiva 7 d", st.active7d],
      ["Nya 7 d", st.new7d], ["Premium", st.premium],
      ["Ägare / admin", st.owners + st.admins], ["Medlemmar", st.members],
      ["Varnade", st.warned], ["Mutade", st.muted], ["Avstängda", st.suspended],
    ];
    stats.replaceChildren(...counts.map(([label, count]) => {
      const card = el("div","member-kpi");
      card.append(el("span","member-muted",label),el("strong","",String(count)));
      return card;
    }));
    const filter = $("memberFilter").value;
    const search = $("memberSearch").value.trim().toLocaleLowerCase("sv");
    const visible = records.filter(r => (!filter || (filter === "suspended" ? statusOf(r) === filter
      : filter === "warned" ? (moderation[r.uid]?.warningCount || 0) > 0
      : filter === "muted" ? isMuted(moderation[r.uid]) : roleOf(r) === filter)) &&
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
      const mod = moderation[r.uid];
      if (mod?.warningCount) chips.append(el("span","member-state suspended","⚠️ Varnad ×"+mod.warningCount));
      if (isMuted(mod)) chips.append(el("span","member-state suspended","🔇 Mutad till "+fmt(mod.mutedUntil)));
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
        const warn = el("button","","⚠️ Varna");
        const mute = el("button","",isMuted(moderation[r.uid])?"Ta bort mute":"🔇 Mute 24 h");
        warn.type=mute.type="button"; warn.disabled=mute.disabled=writing;
        warn.addEventListener("click",()=>moderate(r,"warn"));
        mute.addEventListener("click",()=>moderate(r,isMuted(moderation[r.uid])?"unmute":"mute"));
        controls.append(select,change,toggle,warn,mute); row.append(controls);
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
      try {
        const mods = await fb.getDocsFromServer(fb.query(fb.collection(db,"moderation"),fb.limit(100)));
        if (g===generation) for (const d of mods.docs) moderation[d.id]=d.data();
      } catch { /* regler ej publicerade ännu */ }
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

  let flagHistory = [], flagHistoryGeneration = 0;
  async function loadFlagHistory() {
    if (!isStaff(actor())) return;
    const g = ++flagHistoryGeneration;
    const list = $("memberFlagHistory");
    const pointsList = $("memberAdminPoints");
    list.textContent = "Hämtar logg…";
    try {
      const events = await window.PokeCorrections.reviewHistory();
      if (g !== flagHistoryGeneration || !isStaff(actor()) || !dialog.open) return;
      flagHistory = events;
      const C = window.PokeCorrections;
      // Adminpoäng: +1 per granskat ärende och admin, räknat ur
      // den oföränderliga loggen (matchFlagReviews).
      const {rows: pointRows, earnedIds} = C.adminPoints(events);
      pointsList.replaceChildren();
      if (!pointRows.length)
        pointsList.append(el("p","member-muted","Inga adminbeslut ännu — korrigera eller granska en flaggad annons/såld post så får du +1 poäng här."));
      pointRows.forEach((r, i) => {
        const row = el("article","member-row");
        const info = el("div","member-info");
        info.append(el("strong","member-name",
            (i + 1) + ". " + r.name + " — " + r.points + " adminpoäng"),
          el("span","member-muted",
            r.corrected + " korrigeringar · " + r.accepted +
            " godkända flaggor · " + r.rejected + " avvisade/godkända poster · " +
            r.decisions + " beslut totalt"),
          el("span","member-uid", r.uid));
        row.append(info); pointsList.append(row);
      });
      // Korrigeringslogg: vem gjorde vad, från → till, när.
      const actionLabel = {corrected:"✅ Korrigerade matchningen",
        accepted:"🚫 Godkände flaggan", rejected:"✅ Avvisade flaggan / godkände posten",
        undo:"↩️ Ångrade beslut"};
      const corrText = c => c
        ? [c.name, c.label, c.setName].filter(Boolean).join(" · ") : "";
      list.replaceChildren();
      if (!events.length) list.append(el("p","member-muted","Ingen korrigeringslogg ännu."));
      for (const e of events.slice(0, 100)) {
        const row = el("article","member-row");
        const info = el("div","member-info");
        info.append(el("strong","member-name", e.title || "Annons "+e.itemId),
          el("span","member-muted", (actionLabel[e.action] || C.reviewLabels[e.action] || e.action) +
            " · av " + (e.actorName || "Admin") + " · " + fmt(e.ts) +
            (earnedIds.has(e.id) ? " · +1 adminpoäng" : "")),
          el("span","member-uid", e.actorUid || ""));
        const from = corrText(e.beforeCorrection) ||
          [e.matchName, e.matchLabel].filter(Boolean).join(" ");
        const to = corrText(e.afterCorrection);
        if (e.action === "corrected" && to)
          info.append(el("span","member-muted",
            "Från: " + (from || "saknad matchning") + " → Till: " + to));
        else if (from)
          info.append(el("span","member-muted", "Matchning: " + from));
        info.append(el("span","member-muted",
          (e.source === "vinted" ? "Vinted" : "Tradera") + " · " +
          (e.recipients?.length || 0) + " berörda rapportörer"));
        if (/^https:\/\//i.test(e.url || "")) {
          const a = el("a","","Till annonsen ↗"); a.href = e.url; info.append(a);
        }
        row.append(info); list.append(row);
      }
      if (events.length > 100)
        list.append(el("p","member-muted",
          "Visar senaste 100 av " + events.length + " loggposter. Poängen räknas på alla hämtade beslut."));
    } catch (e) {if (g===flagHistoryGeneration) list.textContent=messageFor(e);}
  }
  // Vem har bytt set/rättat matchning (missbruksspårning):
  // namn + UID + från → till + status, nyast först.
  function renderCorrections() {
    const list = $("memberCorrectionList");
    if (!list || !isStaff(actor())) return;
    const C = window.PokeCorrections;
    list.replaceChildren();
    const rows = C?.allCorrections ? C.allCorrections() : [];
    if (!rows.length) {
      list.append(el("p","member-muted","Inga delade rättningar eller setbyten ännu."));
      return;
    }
    for (const r of rows.slice(0, 100)) {
      const row = el("article","member-row");
      const info = el("div","member-info");
      const green = C.isGreen(r);
      info.append(el("strong","member-name", r.title || "Annons "+r.itemId),
        el("span","member-muted",
          (r.source === "vinted" ? "Vinted" : "Tradera") + " · " +
          (C.isSetSwitch?.(r) && !r.acceptedByName
            ? "✅ setbyte gäller direkt"
            : green ? "✅ accepterad" : "🟡 väntar på acceptans") +
          " · bytt av " + (r.byName || "Okänd") + " · " + (r.byUid || "") +
          " · " + fmt(r.ts)),
        el("span","member-muted",
          (r.input ? r.input + " · " : "") +
          "nu: " + [r.name, r.label, r.setName].filter(Boolean).join(" · ") +
          (r.acceptedByName ? " · accepterad av " + r.acceptedByName : "")));
      row.append(info); list.append(row);
    }
  }
  // Flaggade sålda (Robin 2026-12-21): granskningskö över
  // sålda-arkivets flaggade poster. Beslut via
  // PokeCorrections.reviewSoldFlagged (samma matchFlags som
  // annonsflaggorna); SoldArchive tillämpar beslutet i
  // tabell/snitt/graf hos alla.
  let soldQueue = [], soldShown = 50, soldLoading = false, soldLoaded = false;
  let soldNotice = "";
  const soldKr = n => n == null || !Number.isFinite(n) ? "–"
    : Math.round(n).toLocaleString("sv-SE") + " kr";
  async function loadSoldFlags() {
    if (!isStaff(actor()) || soldLoading || !window.SoldArchive) return;
    soldLoading = true;
    const list = $("memberSoldFlagList");
    if (!soldLoaded) list.textContent = "Hämtar sålda-arkivet…";
    try {
      await window.SoldArchive.loadAll();
      soldQueue = window.SoldArchive.flaggedQueue();
      soldLoaded = true;
      renderSoldFlags();
    } catch (e) { list.textContent = messageFor(e); }
    finally { soldLoading = false; }
  }
  function renderSoldFlags() {
    if (!isStaff(actor())) return;
    // Köstatus kan ha ändrats av ett beslut nyss — räkna om ur
    // arkivet + aktuella flaggdokument utan ny hämtning.
    if (soldLoaded && window.SoldArchive)
      soldQueue = window.SoldArchive.flaggedQueue();
    const pending = soldQueue.filter(q => !q.decision);
    const tab = dialog.querySelector('[data-member-tab="soldflags"]');
    if (tab) tab.textContent = "Flaggade sålda" +
      (pending.length ? " (" + pending.length + ")" : "");
    const status = $("memberSoldFlagFilter").value;
    const reason = $("memberSoldFlagReason").value;
    const q = $("memberSoldFlagSearch").value.trim().toLowerCase();
    const rows = soldQueue.filter(x =>
      (status === "reviewed" ? !!x.decision : !x.decision) &&
      (!reason || x.category === reason) &&
      (!q || [x.record.title, x.record.seller,
              x.effective.cardmarket?.name,
              x.effective.cardmarket?.setName]
        .join(" ").toLowerCase().includes(q)));
    $("memberSoldFlagSummary").textContent = soldLoaded
      ? (soldNotice ? soldNotice + " · " : "") +
        pending.length + " väntar på granskning · " +
        (soldQueue.length - pending.length) + " granskade · " +
        rows.length + " i denna vy (nyast först)"
      : "";
    const list = $("memberSoldFlagList");
    list.replaceChildren();
    if (soldLoaded && !rows.length)
      list.append(el("p","member-muted","Inga flaggade sålda i denna vy."));
    for (const x of rows.slice(0, soldShown)) {
      const r = x.record, cm = x.effective.cardmarket || {};
      const row = el("article","member-row");
      const img = (r.sellerImages || [])[0] || r.sellerImage;
      if (/^https:\/\//i.test(img || "")) {
        const im = el("img","");
        im.src = img; im.alt = ""; im.loading = "lazy";
        im.style.cssText = "width:64px;height:64px;object-fit:cover;border-radius:8px;flex:none";
        row.append(im);
      }
      const info = el("div","member-info");
      info.append(el("strong","member-name", r.title || "Såld annons " + r.id));
      const chips = el("div","member-chips");
      // Granskad post ska inte se ut som potentiellt fel längre
      // (Robin 2026-12-21): beslutet är chippen, ursprungliga
      // flaggskälet står som historik under.
      chips.append(el("span","member-role",
        x.decision === "corrected" ? "✅ Korrigerad"
        : x.decision === "rejected" ? "✅ Godkänd post"
        : x.decision === "accepted" ? "🚫 Flaggan bekräftad"
        : "⚠️ " + x.reason));
      info.append(chips);
      if (x.decision)
        info.append(el("span","member-muted",
          "Ursprunglig flagga: ⚠️ " + x.reason));
      const vs = r.normalPriceSek
        ? " · mot värde " + Math.round((r.finalPriceSek / r.normalPriceSek - 1) * 100) + "%" : "";
      info.append(el("span","member-muted",
        "Slutpris " + soldKr(r.finalPriceSek) + " · " +
        (r.finalBidCount ?? r.bidCount ?? "–") + " bud · " +
        (r.endDate ? new Date(r.endDate).toLocaleDateString("sv-SE",{timeZone:"Europe/Stockholm"}) : "–") +
        " · säljare " + (r.seller || "–") + vs));
      info.append(el("span","member-muted",
        "Matchning nu: " + ([cm.name, cm.cardNumber, cm.setName]
          .filter(Boolean).join(" · ") || "saknas") +
        (r.normalPriceSek ? " · värde vid avslut " + soldKr(r.normalPriceSek) : "")));
      if (x.decision)
        info.append(el("span","member-muted",
          (x.decision === "corrected"
            ? "✅ Korrigerad till " + [x.adminCorrection?.name,
                x.adminCorrection?.label, x.adminCorrection?.setName]
                .filter(Boolean).join(" · ")
            : x.decision === "rejected" ? "✅ Godkänd post — räknas i statistiken"
            : "🚫 Flaggan bekräftad — hålls utanför statistiken") +
          (x.reviewedByName ? " · av " + x.reviewedByName : "") +
          " · " + fmt(x.reviewedTs)));
      if (!x.canApprove && !x.decision)
        info.append(el("span","member-muted",
          "Godkänn kräver exakt matchning utan hårt fel — korrigera matchningen eller bekräfta flaggan."));
      if (/^https:\/\//i.test(r.url || "")) {
        const a = el("a","","Till annonsen ↗");
        a.href = r.url;
        info.append(a);
      }
      row.append(info);
      const controls = el("div","member-actions");
      const C = window.PokeCorrections;
      const addSoldAction = (label, action, primary = false) => {
        const btn = el("button", primary ? "member-primary" : "", label);
        btn.type = "button"; btn.disabled = writing || !C;
        btn.addEventListener("click", async () => {
          if (writing || !isStaff(actor()) || !C) return;
          writing = true; renderSoldFlags();
          try {
            let correction = null;
            if (action === "corrected") {
              correction = await C.pickAdminCorrection({
                title: r.title, grade: r.grade || "",
                matchName: cm.name || "",
                matchLabel: cm.cardNumber || ""});
              if (!correction) return;
            }
            const question = action === "corrected"
              ? "Korrigera till " + correction.name + " " + correction.label +
                " · " + correction.setName + "? Posten flyttas till det kortets sålda-tabell och räknas där hos alla."
              : action === "rejected"
              ? "Godkänn posten som den är? Slutpriset räknas då i kortets statistik hos alla."
              : "Bekräfta flaggan? Posten hålls utanför statistiken hos alla.";
            if (!confirm(question)) return;
            msg("Sparar…");
            await C.reviewSoldFlagged({
              id: r.id, title: r.title, url: r.url,
              matchName: cm.name || "", matchLabel: cm.cardNumber || ""},
              action, correction);
            // Synligt besked i själva listan (msg ligger överst i
            // panelen och syns inte när man scrollat ner): posten
            // är ändrad och borta ur väntelistan.
            soldNotice = "✅ Ändrad och borttagen ur väntelistan: " +
              (r.title || "Såld annons " + r.id);
            msg((action === "corrected" ? "Matchningen korrigerad — posten räknas nu under rätt kort."
              : action === "rejected" ? "Posten godkänd — räknas nu i statistiken."
              : "Flaggan bekräftad — posten hålls utanför statistiken.") +
              " Loggat under Logg & drift (+1 adminpoäng per ärende).");
            loadFlagHistory();
          } catch (e) {
            // Fel får aldrig vara tyst: posten ligger kvar i
            // listan, så säg det rakt i ansiktet på admin.
            msg(messageFor(e), true);
            alert("Beslutet sparades INTE — posten ligger kvar i listan.\n" +
              messageFor(e));
          }
          finally { writing = false; renderSoldFlags(); }
        });
        controls.append(btn);
      };
      addSoldAction(x.decision ? "Korrigera igen" : "Korrigera matchning",
        "corrected", true);
      if (x.canApprove && x.decision !== "rejected")
        addSoldAction("Godkänn posten", "rejected");
      if (x.decision !== "accepted")
        addSoldAction("Bekräfta flaggan", "accepted");
      row.append(controls);
      list.append(row);
    }
    const more = $("memberSoldFlagMore");
    more.hidden = rows.length <= soldShown;
    more.textContent = "Visa fler (" + Math.min(50, rows.length - soldShown) +
      " av " + (rows.length - soldShown) + " kvar)";
  }
  function renderFlags() {
    renderCorrections();
    const list = $("memberFlagList");
    if (!list || !isStaff(actor())) return;
    const C = window.PokeCorrections;
    if (!C) return;
    const pending = C.pendingFlags();
    const flags = $("memberFlagFilter").value === "reviewed" ? C.reviewableFlags() : pending;
    const tab = dialog.querySelector('[data-member-tab="flags"]');
    if (tab) tab.textContent = "Flaggade annonser" + (pending.length ? " ("+pending.length+")" : "");
    list.replaceChildren();
    if (!flags.length) {list.append(el("p","member-muted","Inga annonser i denna vy."));return;}
    for (const f of flags) {
      const id=C.docId(f.source,f.itemId), voters=C.voterUids(f);
      const row = el("article","member-row");
      const info = el("div","member-info");
      info.append(el("strong","member-name",f.title || "Annons "+f.itemId));
      const chips=el("div","member-chips");
      chips.append(el("span","member-role",(f.source==="vinted"?"Vinted":"Tradera")+" · "+C.reviewLabels[f.status]));
      if (f.status==="pending") {
        const priority=C.priorityOf(voters.length);
        chips.append(el("span","flag-priority "+priority,({high:"Hög",medium:"Förhöjd",normal:"Normal"})[priority]+" · "+voters.length+" flaggningar"));
      }
      info.append(chips,el("span","member-muted","Rapporterad matchning: "+[f.matchName,f.matchLabel].filter(Boolean).join(" ")+
        (f.adminCorrection ? " · Set: "+f.adminCorrection.setName
                           : " · Set: saknas — Korrigera direkt listar set som passar")));
      if (f.adminCorrection) info.append(el("span","member-muted","Aktuell adminrättning: "+f.adminCorrection.name+" "+f.adminCorrection.label+" · "+f.adminCorrection.setName));
      if (f.reviewedByName) info.append(el("span","member-muted","Granskad av "+f.reviewedByName+" · "+fmt(f.reviewedTs)));
      if (/^https:\/\//i.test(f.url||"")) {
        const a=el("a","","Till annonsen ↗");a.href=f.url;info.append(a);
      }
      // Aktuella röster eller de UIDs som berördes av senaste beslutet.
      const last=flagHistory.find(e=>e.id===f.reviewId);
      const reporterIds=voters.length ? voters : last?.recipients || [];
      if (reporterIds.length) {
        const details=el("details","flag-reporters");
        details.append(el("summary","","Visa rapportörer ("+reporterIds.length+")"));
        const names=el("div","member-muted");
        details.append(names);
        const show=el("button","","Hämta nästa 50 namn");show.type="button";details.append(show);
        let offset=0;
        const fetchNames=async()=>{
          show.disabled=true;
          const session=accountSession;
          const ids=reporterIds.slice(offset,offset+50);
          const x=ctx();
          if(!x?.user || !isStaff(actor()))return;
          const results=await Promise.all(ids.map(async uid=>{
            const known=records.find(p=>p.uid===uid);
            if(known?.name)return known.name+" · "+uid;
            try {const snap=await x.fb.getDoc(x.fb.doc(x.db,"users",uid));
              return (snap.exists()?snap.data().name||"Okänt namn":"Tidigare medlem")+" · "+uid;
            } catch {return uid;}
          }));
          if(session!==accountSession||!isStaff(actor()))return;
          for(const name of results)names.append(el("div","",name));
          offset+=ids.length;show.hidden=offset>=reporterIds.length;show.disabled=false;
        };
        details.addEventListener("toggle",()=>{if(details.open && !offset && !show.disabled)fetchNames();});
        show.addEventListener("click",fetchNames);info.append(details);
      }
      row.append(info);
      const controls=el("div","member-actions");
      const addAction=(label,action,primary=false)=>{
        const btn=el("button",primary?"member-primary":"",label);btn.type="button";btn.disabled=writing;
        btn.addEventListener("click",async()=>{
          if(writing||!isStaff(actor()))return;
          writing=true;renderFlags();
          try {
            let correction=null;
            if(action==="corrected") {
              correction=await C.pickAdminCorrection(f);
              if(!correction)return;
            }
            const question=action==="corrected"?"Godkänn "+correction.name+" "+correction.label+" som ny matchning för alla?"
              :action==="accepted"?"Godkänn flaggan? Värde/maxbud döljs tills matchningen rättats."
              :action==="undo"?"Återställ senaste granskningsbeslutet?"
              :"Avvisa och nollställ flaggningarna?";
            if(!confirm(question))return;
            msg("Sparar…");await C.reviewFlag(id,action,correction);
            msg("Granskningsbeslut sparat" + (action === "undo" ? "." : " — loggat under Logg & drift (+1 adminpoäng per ärende).") + " Berörda medlemmar får en notis.");
            await loadFlagHistory();
          } catch(e){
            msg(messageFor(e),true);
            alert("Beslutet sparades INTE — annonsen ligger kvar i listan.\n"+
              messageFor(e));
          }
          finally {writing=false;renderFlags();}
        });
        controls.append(btn);
      };
      if (f.status==="pending") {addAction("Godkänn flagga","accepted",true);addAction("Avvisa","rejected");}
      if (f.status==="pending" || f.status==="accepted") addAction("Korrigera direkt","corrected",true);
      if (f.status!=="pending" && f.reviewId && last?.action!=="undo") addAction("Ångra beslut","undo");
      if (f.status==="accepted" && !f.reviewId) addAction("Återställ äldre beslut","rejected");
      row.append(controls);list.append(row);
    }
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
  // Egen moderation bevakas live: varning/mute/unmute läggs i
  // 🔔-menyn (oläst-siffran tänds) + mobilnotis om tillstånd
  // finns, en gång per händelse och enhet. Senast visade läge
  // sparas per UID så omladdning/sidbyte aldrig dubblerar, och
  // en varning som kom medan appen var stängd visas vid nästa
  // öppning. Ingen push med helt stängd app (kräver push-server).
  function watchModeration() {
    const x = ctx(), uid = x?.user?.uid || "";
    if (uid === modKey) return;
    if (modUnsub) modUnsub();
    modUnsub = null; modKey = uid;
    if (!uid || !x?.db) return;
    const key = "pokescalpergang-moderation-notice-v1-" + uid;
    modUnsub = x.fb.onSnapshot(x.fb.doc(x.db, "moderation", uid), snap => {
      if (modKey !== uid || ctx()?.user?.uid !== uid) return;
      const cur = snap.exists() ? snap.data() : null;
      ownModeration = cur; ownModUid = uid;
      if (dialog.open && openedAs === "account") paintOwnModeration();
      if (!cur?.ts?.toMillis || !window.PokeNotices) return;
      let prev = null;
      try { prev = JSON.parse(localStorage.getItem(key)); } catch {}
      const prevState = prev ? {warningCount: prev.warningCount || 0,
        mutedUntil: prev.mutedUntil ? new Date(prev.mutedUntil) : null} : null;
      for (const n of moderationNotices(prevState, cur)) {
        window.PokeNotices.add(n.title, n.body);
        if (window.__psgNotify) window.__psgNotify(n.title, n.body, "index.html");
        else if (window.Notification && Notification.permission === "granted") {
          const opts = {body: n.body,
            tag: "moderation-" + n.kind + "-" + cur.ts.toMillis(),
            icon: "assets/icon-192.png?v=20261217pokeball2",
            badge: "assets/icon-192.png?v=20261217pokeball2",
            data: {url: "index.html"}};
          if (navigator.serviceWorker?.ready)
            navigator.serviceWorker.ready.then(reg =>
              reg.showNotification(n.title, opts)).catch(() => {});
          else try { new Notification(n.title, opts); } catch {}
        }
      }
      try { localStorage.setItem(key, JSON.stringify({
        warningCount: cur.warningCount || 0,
        mutedUntil: tsMs(cur.mutedUntil)})); } catch {}
    }, () => {}); // äldre regler: inte aktiverat ännu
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
    for(const [name,id] of [["directory","memberDirectory"],["flags","memberFlags"],["soldflags","memberSoldFlags"],["notice","memberNotice"],["audit","memberAudit"]]) $(id).hidden=name!==tab;
    if(tab==="flags"){renderFlags();loadFlagHistory().then(renderFlags);}
    if(tab==="soldflags"){soldShown=50;renderSoldFlags();loadSoldFlags();}
    dialog.querySelectorAll("[data-member-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.memberTab===tab)));
    if(tab==="audit"){loadAudit();loadFlagHistory();}
  }
  function sync() {
    const x=ctx(), uid=x?.user?.uid||"", a=actor();
    if (uid !== currentUid) {
      const wasSignedIn = !!currentUid;
      currentUid = uid; accountSession++; ownModeration = null; ownModUid = "";
      logoutPending = false; logoutError = "";
      if (dialog.open) dialog.close();
      $("memberAccount").replaceChildren();
      clearDirectory();
      if (wasSignedIn && !uid && !menu.hidden) menu.querySelector(".menu-panel-close")?.click();
    }
    accountBtn.hidden=!uid;
    adminBtn.hidden=!isStaff(a);
    if(dialog.open && openedAs==="admin" && !isStaff(a)){dialog.close();clearDirectory();}
    else if(dialog.open&&openedAs==="account"){
      const m=membership(),sig=JSON.stringify([uid,m.verified,roleOf(m.profile),statusOf(m.profile),fmt(m.profile?.firstSeen),m.error||""]);
      if(sig!==accountSignature)renderAccount();
    }
    watchNotice();
    watchModeration();
  }
  function open(mode){
    if(!ctx()?.user||mode==="admin"&&!isStaff(actor()))return;
    openedAs=mode;
    $("memberTitle").textContent=mode==="admin"?"Adminpanel":"Mitt konto";
    $("memberAdmin").hidden=mode!=="admin";$("memberAccount").hidden=mode==="admin";
    if(mode==="account")renderAccount();
    if(!dialog.open)dialog.showModal();
    if(mode==="admin"){clearDirectory();setTab("directory");loadMembers(true);loadSoldFlags();}
  }
  accountBtn.addEventListener("click",()=>open("account"));
  adminBtn.addEventListener("click",()=>open("admin"));
  dialog.querySelector(".member-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{clearDirectory();flagHistory=[];flagHistoryGeneration++;$("memberFlagHistory").replaceChildren();$("memberAdminPoints").replaceChildren();});
  dialog.querySelectorAll("[data-member-tab]").forEach(b=>b.addEventListener("click",()=>setTab(b.dataset.memberTab)));
  $("memberSearch").addEventListener("input",renderDirectory);
  $("memberFilter").addEventListener("change",renderDirectory);
  $("memberRefresh").addEventListener("click",()=>loadMembers(true));
  $("memberMore").addEventListener("click",()=>loadMembers(false));
  $("memberAuditRefresh").addEventListener("click",loadAudit);
  $("memberFlagHistoryRefresh").addEventListener("click",()=>loadFlagHistory().then(renderFlags));
  $("memberFlagFilter").addEventListener("change",renderFlags);
  $("memberSoldFlagFilter").addEventListener("change",()=>{soldShown=50;renderSoldFlags();});
  $("memberSoldFlagReason").addEventListener("change",()=>{soldShown=50;renderSoldFlags();});
  $("memberSoldFlagSearch").addEventListener("input",()=>{soldShown=50;renderSoldFlags();});
  $("memberSoldFlagRefresh").addEventListener("click",loadSoldFlags);
  $("memberSoldFlagMore").addEventListener("click",()=>{soldShown+=50;renderSoldFlags();});
  $("memberNoticeForm").addEventListener("submit",e=>{e.preventDefault();editNotice(false);});
  $("memberNoticeClear").addEventListener("click",()=>editNotice(true));
  document.addEventListener("poketradera-corrections",()=>{
    if(dialog.open&&openedAs==="admin"&&activeTab==="flags")renderFlags();
    if(dialog.open&&openedAs==="admin"&&activeTab==="soldflags")renderSoldFlags();
  });
  document.addEventListener("poketradera-auth",sync);
  document.addEventListener("poketradera-member",sync);
  // Synka knapparna varje gång menyn öppnas / appen återkommer, så en
  // missad auth-händelse aldrig lämnar Adminpanel dold för en ägare.
  document.addEventListener("click",e=>{
    if(e.target.closest?.(".menu-btn"))sync();
  });
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")sync();
  });
  sync();
})();
