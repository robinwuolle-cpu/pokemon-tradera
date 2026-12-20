// Google-inloggning + chatt (allmän + PM) för PokéScalperGang.
// Eget Firebase-projekt, samma mönster som Mörkervalv (Firebase Auth +
// Firestore) men helt separat projekt/data.
//
// Login-sidan (#authGate) ligger statiskt först i index.html och
// vinted.html med html.auth-pending, så inget innehåll syns före
// Google-inloggning. Undantag: har användaren loggat in förut
// (lokal flagga, se AUTH_HINT_KEY) tas auth-pending bort redan
// före första målningen av ett inline-script i HTML:en, så
// login-skärmen inte blinkar till som laddningsskärm vid byte
// mellan Tradera och Vinted. Flaggan är bara en visningshint:
// Firebase bekräftar sessionen som vanligt, och är den borta
// visas login-sidan igen och flaggan rensas. Utan config i
// assets/firebase-config.js tas grinden bort direkt och sidan
// fungerar som förut.
//
// Firestore:
//   users/{uid}        {name, photo, lastSeen, role?, status?, firstSeen?}  presence: lastSeen
//                      uppdateras varannan minut medan sidan är
//                      öppen; online = lastSeen inom 5 minuter.
//   chatMessages/{id}  {uid, name, text, ts}              allmän chatt
//   whispers/{id}      {fromUid, fromName, toUid, toName,
//                       participants:[fromUid,toUid], text, ts}
//                      PM (samlingsnamnet whispers behålls så gamla
//                      PM och publicerade regler fortsätter gälla).
// Säkerheten ligger i firestore.rules (bara inloggade, bara egna
// meddelanden, PM bara mellan deltagarna).
// Olästa PM: lässtatus sparas per enhet i localStorage (reglerna
// tillåter ingen update på PM, så ingen server-lässtatus); 💬-
// ikonen får rött utropstecken så länge olästa PM finns. PM-
// prenumerationen lever även när panelen är stängd, annars syns
// aldrig badgen förrän man öppnar chatten.

const cfg = window.POKETRADERA_FIREBASE_CONFIG || null;
const FIREBASE_VERSION = "10.14.1";
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
const ONLINE_MS = 300 * 1000;       // lastSeen inom 5 min = online
const HEARTBEAT_MS = 120 * 1000;
const PM_READ_KEY = "poketradera-pm-read-v1";

const esc = s => String(s ?? "").replace(/[&<>"']/g,
  c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtTime = ts => {
  const d = ts && ts.toDate ? ts.toDate() : null;
  return d ? d.toLocaleTimeString("sv-SE", {hour:"2-digit", minute:"2-digit"}) : "";
};
const tsMs = ts => ts && ts.toMillis ? ts.toMillis() : null;

let user = null, db = null, auth = null, fb = null;
let chatTab = "all";            // "all" | "pm"
let pmTo = null;                // {uid, name}
let usersCache = [];
let allMsgs = [];               // allmän chatt, äldst först
let pmMsgs = [];                // alla mina PM, äldst först
let unsubs = [];
let gateMessage = "";
let heartbeat = null;
let memberUnsub = null, memberProfile = null, memberVerified = false;
let membershipBlocked = false, profileMissing = false, memberGeneration = 0;
let memberError = "", memberRetryTimer = null, memberResubscribe = null;
let lastPresenceWrite = 0, presenceBusy = false;
function publishMember() {
  document.dispatchEvent(new CustomEvent("poketradera-member"));
}
window.poketraderaMembership = () => ({
  profile: memberProfile, verified: memberVerified, blocked: membershipBlocked,
  error: memberError,
});
// Mitt konto-knappen "Försök igen" startar om profil-lyssnaren direkt.
document.addEventListener("poketradera-member-retry", () => memberResubscribe?.());
let pmRead = {};
try { pmRead = JSON.parse(localStorage.getItem(PM_READ_KEY)) || {}; } catch { pmRead = {}; }
function savePmRead() {
  try { localStorage.setItem(PM_READ_KEY, JSON.stringify(pmRead)); } catch {}
}

// Lokal hint om att en session fanns senast (sätts vid bekräftad
// inloggning, rensas vid utloggning). Inline-scriptet i HTML:en
// läser samma nyckel före första målningen.
const AUTH_HINT_KEY = "poketradera-auth-known";
function hasAuthHint() {
  try {
    if (localStorage.getItem(AUTH_HINT_KEY) === "1") return true;
    for (let i = 0; i < localStorage.length; i++)
      if ((localStorage.key(i) || "").startsWith("firebase:authUser:"))
        return true;
  } catch {}
  return false;
}
function rememberAuthHint(on) {
  try {
    if (on) localStorage.setItem(AUTH_HINT_KEY, "1");
    else localStorage.removeItem(AUTH_HINT_KEY);
  } catch {}
}

// ---------- UI-skal (byggs alltid, även avstängt) ----------
const nav = document.querySelector(".market-tabs-inner");
const chatBtn = document.createElement("button");
chatBtn.type = "button";
chatBtn.id = "chatBtn";
chatBtn.className = "chat-btn";
chatBtn.innerHTML = `💬<span id="chatUnread" class="chat-unread" hidden
  aria-label="Olästa PM">!</span>`;
chatBtn.setAttribute("aria-label", "Chatt");
chatBtn.title = "Chatt";
chatBtn.setAttribute("aria-haspopup", "dialog");
if (nav) nav.appendChild(chatBtn);

const panel = document.createElement("section");
panel.id = "chatPanel";
panel.className = "chat-panel";
panel.hidden = true;
panel.setAttribute("role", "dialog");
panel.setAttribute("aria-label", "Chatt");
panel.innerHTML = `
  <div class="chat-head">
    <div class="chat-tabs" role="tablist" aria-label="Chattkanal">
      <button type="button" data-chat-tab="all" class="active">Allmän</button>
      <button type="button" data-chat-tab="pm">PM<span id="pmTabUnread"
        class="chat-tab-unread" hidden>!</span></button>
    </div>
    <button type="button" id="chatClose" aria-label="Stäng chatten">✕</button>
  </div>
  <div id="chatWho" class="chat-who"></div>
  <div id="chatOnline" class="chat-online" hidden></div>
  <div id="chatUsers" class="chat-users" hidden></div>
  <div id="chatMsgs" class="chat-msgs" aria-live="polite"></div>
  <p id="chatErr" class="chat-note" role="alert" hidden></p>
  <form id="chatForm" class="chat-form">
    <input id="chatInput" type="text" maxlength="500" autocomplete="off"
      placeholder="Skriv ett meddelande…" aria-label="Meddelande">
    <button type="submit" id="chatSend">Skicka</button>
  </form>`;
document.body.appendChild(panel);

const msgsEl = panel.querySelector("#chatMsgs");
const whoEl = panel.querySelector("#chatWho");
const onlineEl = panel.querySelector("#chatOnline");
const usersEl = panel.querySelector("#chatUsers");
const inputEl = panel.querySelector("#chatInput");

// ---------- Olästa PM ----------
function unreadByPartner() {
  const out = {};
  if (!user) return out;
  for (const m of pmMsgs) {
    if (m.toUid !== user.uid) continue;
    const ms = tsMs(m.ts);
    if (ms == null) continue;   // serverTimestamp ej satt än
    if (ms > (pmRead[m.fromUid] || 0)) out[m.fromUid] = (out[m.fromUid] || 0) + 1;
  }
  return out;
}
function viewingPm(uid) {
  return !panel.hidden && chatTab === "pm" && pmTo && pmTo.uid === uid;
}
function markPmRead(uid) {
  let latest = pmRead[uid] || 0;
  for (const m of pmMsgs)
    if (m.fromUid === uid && user && m.toUid === user.uid)
      latest = Math.max(latest, tsMs(m.ts) || 0);
  if (latest > (pmRead[uid] || 0)) { pmRead[uid] = latest; savePmRead(); }
  updateUnreadBadge();
}
function updateUnreadBadge() {
  const unread = unreadByPartner();
  // Den konversation man tittar på räknas som läst direkt.
  if (pmTo && viewingPm(pmTo.uid)) delete unread[pmTo.uid];
  const total = Object.values(unread).reduce((s, n) => s + n, 0);
  const badge = chatBtn.querySelector("#chatUnread");
  badge.hidden = total === 0;
  badge.textContent = total > 9 ? "9+" : "!";
  badge.title = total ? `${total} olästa PM` : "";
  chatBtn.setAttribute("aria-label", total ? `Chatt, ${total} olästa PM` : "Chatt");
  const tabBadge = panel.querySelector("#pmTabUnread");
  tabBadge.hidden = total === 0;
  return unread;
}

// ---------- Online / användare ----------
function isOnline(u) {
  const ms = tsMs(u && u.lastSeen);
  return ms != null && Date.now() - ms < ONLINE_MS;
}
function openPm(uid, name) {
  // Utan uid finns ingen mottagare: egen "(du)"-chip i online-raden
  // saknar data-uid, och ett pmTo utan uid gav toUid: undefined vid
  // skickning (Firestore invalid-argument).
  if (!user || !uid || uid === user.uid) return;
  pmTo = {uid, name: name || "Okänd"};
  chatTab = "pm";
  panel.querySelectorAll("[data-chat-tab]").forEach(x =>
    x.classList.toggle("active", x.dataset.chatTab === "pm"));
  setPanel(true);
  markPmRead(uid);
  renderChatState();
  inputEl.focus();
}
function userChip(u, unread) {
  const n = unread[u.uid] || 0;
  return `<button type="button" class="chat-user${
      pmTo && pmTo.uid === u.uid ? " active" : ""}"
      data-uid="${esc(u.uid)}" data-name="${esc(u.name)}"
      title="PM till ${esc(u.name)}"><span class="chat-dot${
      isOnline(u) ? " on" : ""}"></span>${esc(u.name)}${
      n ? `<span class="chat-user-unread">${n}</span>` : ""}</button>`;
}
function bindUserChips(el) {
  // Bara riktiga användarknappar med data-uid. Egen "(du)"-chip är
  // en span.chat-user.self utan data-uid och ska inte öppna PM.
  el.querySelectorAll("button.chat-user[data-uid]").forEach(b =>
    b.addEventListener("click", () => openPm(b.dataset.uid, b.dataset.name)));
}
function renderOnline() {
  if (!user) { onlineEl.hidden = true; return; }
  const others = usersCache.filter(u => u.uid !== user.uid && u.status !== "suspended");
  const online = others.filter(isOnline);
  const unread = updateUnreadBadge();
  onlineEl.hidden = false;
  onlineEl.innerHTML = `<span class="chat-online-label">Online nu (${online.length + 1}):</span> ` +
    `<span class="chat-user self"><span class="chat-dot on"></span>${esc(user.displayName || user.email || "Du")} (du)</span>` +
    online.map(u => userChip(u, unread)).join("") +
    (online.length ? "" : ` <span class="chat-note">ingen annan online — tryck på ett namn under PM för att skriva ändå</span>`);
  bindUserChips(onlineEl);
}
function renderUsers() {
  if (chatTab !== "pm" || !user) { usersEl.hidden = true; return; }
  usersEl.hidden = false;
  const unread = updateUnreadBadge();
  // Online först, sedan senast sedda; olästa syns på chipen.
  const others = usersCache.filter(u => u.uid !== user.uid && u.status !== "suspended")
    .sort((a, b) => (isOnline(b) - isOnline(a)) ||
      ((tsMs(b.lastSeen) || 0) - (tsMs(a.lastSeen) || 0)));
  usersEl.innerHTML = others.length
    ? `<span class="chat-online-label">PM till:</span> ` +
      others.map(u => userChip(u, unread)).join("")
    : `<span class="chat-note">Inga andra användare ännu — de dyker upp här när de loggat in.</span>`;
  bindUserChips(usersEl);
}

function setPanel(open) {
  panel.hidden = !open;
  if (open) {
    renderChatState();
    if (chatTab === "pm" && pmTo) markPmRead(pmTo.uid);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  updateUnreadBadge();
}
chatBtn.addEventListener("click", () => setPanel(panel.hidden));
panel.querySelector("#chatClose").addEventListener("click", () => setPanel(false));
panel.querySelectorAll("[data-chat-tab]").forEach(b =>
  b.addEventListener("click", () => {
    chatTab = b.dataset.chatTab;
    panel.querySelectorAll("[data-chat-tab]").forEach(x =>
      x.classList.toggle("active", x === b));
    if (chatTab === "pm" && pmTo) markPmRead(pmTo.uid);
    renderChatState();
  }));

function currentMessages() {
  if (chatTab === "all") return allMsgs;
  if (!pmTo || !user) return [];
  return pmMsgs.filter(m =>
    (m.fromUid === user.uid && m.toUid === pmTo.uid) ||
    (m.fromUid === pmTo.uid && m.toUid === user.uid)).slice(-200);
}
function renderMessages() {
  const list = currentMessages();
  msgsEl.innerHTML = list.map(m => {
    const mine = user && (m.uid === user.uid || m.fromUid === user.uid);
    const name = m.name || m.fromName || "";
    const uid = m.uid || m.fromUid || "";
    // Namn i allmänna chatten är klickbara -> PM till personen.
    const nameHtml = !mine && uid && chatTab === "all"
      ? `<button type="button" class="chat-name" data-uid="${esc(uid)}"
           data-name="${esc(name)}" title="PM till ${esc(name)}">${esc(name)}</button>`
      : esc(name);
    return `<div class="chat-msg${mine ? " mine" : ""}">
      <div class="chat-meta">${nameHtml} · ${fmtTime(m.ts)}</div>
      <div class="chat-text">${esc(m.text)}</div></div>`;
  }).join("") || `<p class="chat-note">${chatTab === "pm"
      ? (pmTo ? `Inga PM med ${esc(pmTo.name)} ännu.` : "Välj vem du vill PMa — tryck på ett namn ovan.")
      : "Inga meddelanden ännu."}</p>`;
  msgsEl.querySelectorAll(".chat-name").forEach(b =>
    b.addEventListener("click", () => openPm(b.dataset.uid, b.dataset.name)));
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

function renderChatState() {
  if (!cfg) {
    whoEl.textContent = "";
    onlineEl.hidden = true;
    usersEl.hidden = true;
    msgsEl.innerHTML = `<p class="chat-note">Chatten väntar på Firebase-setup.
      När Robin skapat PokéScalperGangs eget Firebase-projekt och lagt in
      configen (se FIREBASE-SETUP.md i repot) aktiveras Google-inloggning
      och chatt här. Tills dess fungerar sidan som förut.</p>`;
    inputEl.disabled = true;
    panel.querySelector("#chatSend").disabled = true;
    return;
  }
  if (!user || membershipBlocked) {
    whoEl.textContent = "Logga in med Google för att chatta.";
    onlineEl.hidden = true;
    usersEl.hidden = true;
    msgsEl.innerHTML = "";
    inputEl.disabled = true;
    updateUnreadBadge();
    return;
  }
  whoEl.innerHTML = `Inloggad som <strong>${esc(user.displayName || user.email || "")}</strong>
    <button type="button" id="chatSignOut" class="chat-signout">Logga ut</button>`;
  whoEl.querySelector("#chatSignOut").addEventListener("click", async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try { await signOutAccount(); }
    catch {
      button.disabled = false;
      button.textContent = "Försök logga ut igen";
    }
  });
  inputEl.disabled = chatTab === "pm" && !pmTo;
  inputEl.placeholder = chatTab === "pm"
    ? (pmTo ? `PM till ${pmTo.name}…` : "Välj vem du vill PMa…")
    : "Skriv i allmänna chatten…";
  renderOnline();
  renderUsers();
  renderMessages();
  updateUnreadBadge();
}

// ---------- Firestore-prenumerationer ----------
// Lever så länge användaren är inloggad, även med stängd panel:
// oläst-badgen och online-listan ska vara aktuella utan att man
// öppnar chatten först.
function clearSubs() { unsubs.forEach(u => { try { u(); } catch {} }); unsubs = []; }

function startSubs() {
  if (!db || !user || membershipBlocked) return;
  clearSubs();
  const {collection, query, orderBy, limit, where, onSnapshot} = fb;
  const errNote = (what, err) => {
    const errEl = panel.querySelector("#chatErr");
    errEl.textContent = `Kunde inte läsa ${what}: ${err.message || err}`;
    errEl.hidden = false;
  };
  unsubs.push(onSnapshot(
    query(collection(db, "users"), orderBy("lastSeen", "desc"), limit(50)),
    snap => {
      usersCache = snap.docs.map(d => ({...d.data(), uid: d.id}));
      renderOnline();
      renderUsers();
    }, () => {}));
  unsubs.push(onSnapshot(
    query(collection(db, "chatMessages"), orderBy("ts", "desc"), limit(100)),
    snap => {
      allMsgs = snap.docs.map(d => d.data()).reverse();
      if (chatTab === "all" && !panel.hidden) renderMessages();
    }, err => errNote("chatten", err)));
  // Bara PM där jag är deltagare; paret filtreras klient-side.
  // Ingen orderBy här: array-contains + orderBy på annat fält kräver
  // ett sammansatt Firestore-index som inte finns i projektet, så
  // frågan skulle nekas (failed-precondition). Sortera i klienten
  // i stället (volymen är liten; tak 1000 dokument per fråga).
  unsubs.push(onSnapshot(
    query(collection(db, "whispers"),
      where("participants", "array-contains", user.uid), limit(1000)),
    snap => {
      pmMsgs = snap.docs.map(d => d.data())
        .sort((a, b) => (tsMs(a.ts) ?? Infinity) - (tsMs(b.ts) ?? Infinity));
      if (pmTo && viewingPm(pmTo.uid)) markPmRead(pmTo.uid);
      updateUnreadBadge();
      renderOnline();
      renderUsers();
      if (chatTab === "pm" && !panel.hidden) renderMessages();
    }, err => errNote("PM", err)));
}

// ---------- Presence (online) ----------
// users/{uid}.lastSeen uppdateras vid inloggning, varannan minut
// medan sidan är synlig och när appen kommer tillbaka i förgrunden.
// Hela posten skrivs varje gång: reglerna kräver name = Google-
// kontots eget namn vid varje update, enbart lastSeen skulle nekas.
async function writePresence() {
  if (!db || !user || !fb || membershipBlocked || presenceBusy) return;
  if (Date.now() - lastPresenceWrite < HEARTBEAT_MS - 1000) return;
  const generation = memberGeneration, current = user;
  const ref = fb.doc(db, "users", current.uid);
  const fields = {
    name: current.displayName || current.email || "Okänd",
    photo: current.photoURL || "",
    lastSeen: fb.serverTimestamp(),
  };
  presenceBusy = true;
  try {
    if (profileMissing) {
      // Transaction: flera flikar får inte skriva över första registreringsdatumet.
      try {
        await fb.runTransaction(db, async tx => {
          const snap = await tx.get(ref);
          if (!snap.exists()) tx.set(ref, {...fields, firstSeen: fb.serverTimestamp()});
          else tx.set(ref, fields, {merge: true});
        });
      } catch (err) {
        // Stöd gamla regler fram tills de publicerats. Inga rollfält skrivs här.
        if (err.code !== "permission-denied") throw err;
        if (generation !== memberGeneration || membershipBlocked) return;
        await fb.setDoc(ref, fields, {merge: true});
      }
    } else await fb.setDoc(ref, fields, {merge: true});
    if (generation === memberGeneration) lastPresenceWrite = Date.now();
  } catch {} finally { if (generation === memberGeneration) presenceBusy = false; }
}
function startPresence() {
  stopPresence();
  writePresence();
  heartbeat = setInterval(() => {
    if (document.visibilityState === "visible") writePresence();
    renderOnline();   // online-status åldras även utan nya snapshots
    renderUsers();
  }, HEARTBEAT_MS);
}
function stopPresence() {
  if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") writePresence();
});

panel.querySelector("#chatForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = inputEl.value.trim().slice(0, 500);
  if (!text || !db || !user || membershipBlocked) return;
  // Frys kanal + mottagare vid skickning: retry efter tokenförnyelse
  // ska inte kunna byta mottagare om användaren hunnit klicka vidare,
  // och ett PM utan giltig mottagare skickas aldrig (toUid undefined).
  const channel = chatTab;
  const to = pmTo && pmTo.uid ? {...pmTo} : null;
  if (channel === "pm" && !to) {
    const errEl0 = panel.querySelector("#chatErr");
    errEl0.textContent = "Välj vem du vill PMa — tryck på ett namn ovan.";
    errEl0.hidden = false;
    return;
  }
  inputEl.value = "";
  const {collection, addDoc, serverTimestamp} = fb;
  const name = user.displayName || user.email || "Okänd";
  const errEl = panel.querySelector("#chatErr");
  const send = () => channel === "all"
    ? addDoc(collection(db, "chatMessages"),
        {uid: user.uid, name, text, ts: serverTimestamp()})
    : addDoc(collection(db, "whispers"), {
        fromUid: user.uid, fromName: name,
        toUid: to.uid, toName: to.name,
        participants: [user.uid, to.uid],
        text, ts: serverTimestamp(),
      });
  try {
    await send();
    errEl.hidden = true;
  } catch (err) {
    // Permission-denied kan vara en gammal/utgången ID-token i PWA:n:
    // tvinga fram en ny token och försök en gång till.
    try {
      await user.getIdToken(true);
      await send();
      errEl.hidden = true;
    } catch (err2) {
      // Persistent felrad (snapshot-omritning får inte sudda den) med
      // felkod + projekt, så en skärmbild räcker för felsökning.
      errEl.textContent = "Kunde inte skicka (" + (err2.code || "okänd kod") +
        ", projekt " + (cfg && cfg.projectId) + "): " + (err2.message || err2);
      errEl.hidden = false;
      inputEl.value = text;
    }
  }
});

// ---------- Inloggningsgrind ----------
function showGate(message) {
  // Login-sidan finns statiskt i HTML:en (första det som syns);
  // skapa den bara som reserv om markupen saknas.
  let gate = document.getElementById("authGate");
  if (!gate) {
    gate = document.createElement("div");
    gate.id = "authGate";
    gate.className = "auth-gate";
    gate.innerHTML = `
      <div class="auth-card">
        <div class="auth-ball" aria-hidden="true"></div>
        <h2>PokéScalperGang</h2>
        <p>Logga in med Google för att komma in.</p>
        <button type="button" id="authGoogle" disabled>Laddar inloggning…</button>
        <p id="authMsg" class="chat-note" role="status"></p>
      </div>`;
    document.body.prepend(gate);
  }
  const btn = gate.querySelector("#authGoogle");
  if (!btn.dataset.bound) {
    btn.dataset.bound = "1";
    btn.addEventListener("click", signIn);
  }
  // Knappen aktiveras först när Firebase laddats och ingen är inloggad.
  const ready = !!(fb && auth) && (!user || membershipBlocked);
  btn.disabled = !ready;
  btn.textContent = membershipBlocked ? "Logga ut" : ready ? "Logga in med Google" : "Laddar inloggning…";
  gate.hidden = false;
  document.documentElement.classList.add("auth-pending");
  document.body.classList.add("auth-locked");
  gate.querySelector("#authMsg").textContent = message || "";
}
function hideGate() {
  const gate = document.getElementById("authGate");
  if (gate) gate.hidden = true;
  document.documentElement.classList.remove("auth-pending");
  document.body.classList.remove("auth-locked");
}

// Inloggningsflöde: signInWithRedirect fungerar INTE här. Appen ligger
// på robinwuolle-cpu.github.io men authDomain är *.firebaseapp.com, och
// redirect-flödet läser sitt state via en cross-origin-iframe mot
// authDomain — Safari/Chrome blockerar den lagringen (storage
// partitioning), så användaren kommer tillbaka till login-sidan utan
// session (Firebase: "redirect best practices", alternativ 2 och 5).
// I iOS-PWA:n (standalone) lämnar redirect dessutom appen helt.
//
// Lösning, i ordning:
// 1. Google Identity Services direkt på sidan + signInWithCredential
//    när cfg.googleClientId finns — inget popup, ingen redirect, state
//    stannar i appens egen origin. Kräver att OAuth-webbklienten har
//    https://robinwuolle-cpu.github.io som auktoriserad JS-origin.
// 2. Annars signInWithPopup (Firebase alternativ 2).
let gisReady = null;
function loadGis() {
  if (!gisReady) gisReady = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { gisReady = null; reject(new Error("Google Identity Services laddades inte")); };
    document.head.appendChild(s);
  });
  return gisReady;
}

async function signInWithGis(clientId) {
  await loadGis();
  const idToken = await new Promise((resolve, reject) => {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: resp => resp && resp.credential
        ? resolve(resp.credential)
        : reject(new Error("Google gav ingen inloggningstoken")),
    });
    // One Tap-prompten; om den inte visas (t.ex. avfärdad förut)
    // faller vi tillbaka på popup nedan.
    window.google.accounts.id.prompt(n => {
      if (n.isNotDisplayed() || n.isSkippedMoment() || n.isDismissedMoment())
        reject(new Error("gis-not-displayed"));
    });
  });
  const cred = fb.GoogleAuthProvider.credential(idToken);
  await fb.signInWithCredential(auth, cred);
}

// Firebase-fel på svenska. Rå engelsk feltext (t.ex. "Unable to
// process request due to missing initial state...") ska aldrig
// visas för användaren — den säger inget om vad man ska göra.
function friendlyAuthError(err) {
  const code = (err && err.code) || "";
  const msg = String((err && err.message) || err || "");
  if (/missing initial state/i.test(msg) || code === "auth/missing-initial-state")
    return "Inloggningen tappade sitt tillstånd (webbläsaren rensade det). " +
      "Tryck på Logga in med Google igen — det brukar fungera andra gången.";
  if (code === "auth/popup-blocked")
    return "Webbläsaren blockerade inloggningsfönstret. Tillåt popup-fönster " +
      "för sidan och tryck på Logga in med Google igen.";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request")
    return "Inloggningsfönstret stängdes innan inloggningen blev klar. " +
      "Tryck på Logga in med Google igen.";
  if (code === "auth/network-request-failed")
    return "Nätverksfel under inloggningen. Kontrollera uppkopplingen och försök igen.";
  if (code === "auth/unauthorized-domain")
    return "Den här adressen är inte godkänd för inloggning ännu. " +
      "Öppna appen via den vanliga adressen och försök igen.";
  return "Inloggningen misslyckades" + (code ? " (" + code + ")" : "") +
    ". Försök igen, eller öppna sidan i Safari och logga in där en gång.";
}

async function signIn() {
  if (!fb || !auth) return;
  if (membershipBlocked) { await fb.signOut(auth); return; }
  const btn = document.querySelector("#authGoogle");
  if (btn) { btn.disabled = true; btn.textContent = "Loggar in…"; }
  try {
    if (cfg && cfg.googleClientId) {
      // Varje GIS-fel (prompten visas inte, GIS laddas inte i
      // WebView/PWA, token saknas) faller tillbaka på popup —
      // förut avbröt alla fel utom gis-not-displayed hela
      // inloggningen med rå engelsk feltext.
      try { await signInWithGis(cfg.googleClientId); return; }
      catch (e) { /* vidare till popup */ }
    }
    await fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
    // onAuthStateChanged döljer grinden när sessionen bekräftats.
  } catch (err) {
    showGate(friendlyAuthError(err));
  }
}

// Realtidsproxyn (assets/realtime-bids.js) behöver en ID-token för
// att bevisa inloggning mot Cloud Functionen. Token hämtas färskt
// vid varje poll; null = ej inloggad (proxyn anropas då inte).
// Rättningssystemet (assets/corrections.js) delar rättningar via
// samma Firestore/inloggning.
// En gemensam verklig Firebase-utloggning för chatten och Mitt konto.
let signOutPending = null;
async function signOutAccount() {
  if (!fb || !auth || !user) throw new Error("Ingen aktiv inloggning");
  if (!signOutPending) {
    signOutPending = (async () => {
      try { await fb.signOut(auth); }
      finally { signOutPending = null; }
    })();
  }
  return signOutPending;
}
window.poketraderaSignOut = signOutAccount;
window.poketraderaFirebase = () => ({db, fb, user: membershipBlocked ? null : user});
window.poketraderaIdToken = async () => {
  try { return user && !membershipBlocked ? await user.getIdToken() : null; }
  catch { return null; }
};

// ---------- Start ----------
if (!cfg) {
  // Ingen Firebase-config: ingen grind, sidan fungerar som förut.
  hideGate();
} else {
  // Inloggad förut: visa innehållet direkt (inline-scriptet har
  // redan tagit bort auth-pending) och låt Firebase bekräfta
  // sessionen i bakgrunden — ingen login-skärm som blinkar till
  // vid sidbyte. Första besöket/utloggad: login-sidan som förut,
  // utan dubblerad "Laddar inloggning…"-text under knappen.
  if (hasAuthHint()) hideGate(); else showGate("");
  // INGET getRedirectResult här. Inloggningen är GIS/popup, aldrig
  // redirect — men anropet läste ändå gammalt redirect-state ur
  // sessionStorage och kastade "Unable to process request due to
  // missing initial state" när webbläsaren partitionerat/rensat
  // lagringen (Robin 2026-12-20). Gammalt redirect-state rensas
  // i stället tyst, före Firebase ens laddas.
  try {
    for (const k of Object.keys(sessionStorage))
      if (k.startsWith("firebase:") && /redirect/i.test(k))
        sessionStorage.removeItem(k);
  } catch (e) { /* lagring otillgänglig — inloggningen påverkas inte */ }
  (async () => {
    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import(`${CDN}/firebase-app.js`),
        import(`${CDN}/firebase-auth.js`),
        import(`${CDN}/firebase-firestore.js`),
      ]);
      fb = {...authMod, ...fsMod};
      const app = appMod.initializeApp(cfg);
      auth = authMod.getAuth(app);
      db = fsMod.getFirestore(app);
      authMod.onAuthStateChanged(auth, u => {
        if (memberUnsub) memberUnsub();
        memberUnsub = null;
        if (memberRetryTimer) clearTimeout(memberRetryTimer);
        memberRetryTimer = null; memberResubscribe = null; memberError = "";
        const generation = ++memberGeneration;
        clearSubs(); stopPresence();
        usersCache = []; allMsgs = []; pmMsgs = []; pmTo = null;
        user = u; memberProfile = null; memberVerified = false;
        membershipBlocked = false; profileMissing = false; lastPresenceWrite = 0; presenceBusy = false;
        const notifyAuth = () => document.dispatchEvent(new CustomEvent("poketradera-auth",
          {detail: {signedIn: !!user && !membershipBlocked}}));
        notifyAuth(); publishMember();
        if (u) {
          gateMessage = "";
          rememberAuthHint(true);
          hideGate();
          let started = false;
          // Admin-UI får bara använda bekräftade serverdata, aldrig cache eller
          // optimistiska lokala ändringar. Firestore-reglerna är den verkliga spärren.
          // En snapshot-lyssnare som får fel dör för gott i Firestore: utan
          // omstart förblir profilen overifierad och Adminpanel-knappen dold
          // resten av sessionen (Robin 2026-12-20: "Vart tog adminpanelen
          // vägen"). Därför startas lyssnaren om automatiskt vid fel, och
          // Mitt konto kan tvinga en omstart med "Försök igen".
          const subscribeMember = () => {
            if (generation !== memberGeneration || user !== u) return;
            if (memberRetryTimer) clearTimeout(memberRetryTimer);
            memberRetryTimer = null;
            if (memberUnsub) memberUnsub();
            memberUnsub = fb.onSnapshot(fb.doc(db, "users", u.uid),
            {includeMetadataChanges: true}, snap => {
              if (generation !== memberGeneration) return;
              // Lokal presence-write får inte stänga en öppen adminpanel eller
              // ge ny behörighet: behåll senaste bekräftade serverprofil.
              const confirmed = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
              if (confirmed) {
                memberVerified = true; memberError = "";
                memberProfile = snap.exists() ? snap.data() : null;
                profileMissing = !snap.exists();
                const blocked = memberProfile?.status === "suspended";
                if (blocked !== membershipBlocked) {
                  membershipBlocked = blocked;
                  notifyAuth();
                }
              }
              if (membershipBlocked) {
                started = false;
                clearSubs(); stopPresence();
                usersCache = []; allMsgs = []; pmMsgs = []; pmTo = null;
                setPanel(false);
                showGate("Ditt medlemskonto är avstängt. Kontakta en administratör.");
              } else if (!started && memberVerified) {
                started = true;
                hideGate();
                startPresence(); startSubs();
              } else if (confirmed && profileMissing) writePresence();
              publishMember();
            }, err => {
              if (generation !== memberGeneration) return;
              memberVerified = false;
              memberError = err?.code || "okänt fel";
              publishMember();
              if (!started && !membershipBlocked) {
                started = true; startPresence(); startSubs();
              }
              // Lyssnaren är död efter felet — starta om den om en stund
              // så rollen (och Adminpanel-knappen) kan komma tillbaka
              // utan omladdning.
              if (memberRetryTimer) clearTimeout(memberRetryTimer);
              memberRetryTimer = setTimeout(subscribeMember, 5000);
            });
          };
          memberResubscribe = subscribeMember;
          subscribeMember();
        } else {
          rememberAuthHint(false);
          setPanel(false);
          showGate(gateMessage);
        }
        renderChatState();
      });
    } catch (err) {
      fb = null; auth = null;
      showGate("Kunde inte ladda inloggningen: " + (err.message || err) +
        " Ladda om sidan för att försöka igen.");
    }
  })();
}
