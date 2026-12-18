// Google-inloggning + chatt (allmän + viska) för PokéTradera.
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
//   users/{uid}        {name, photo, lastSeen}
//   chatMessages/{id}  {uid, name, text, ts}              allmän chatt
//   whispers/{id}      {fromUid, fromName, toUid, toName,
//                       participants:[fromUid,toUid], text, ts}
// Säkerheten ligger i firestore.rules (bara inloggade, bara egna
// meddelanden, viskningar bara mellan deltagarna).

const cfg = window.POKETRADERA_FIREBASE_CONFIG || null;
const FIREBASE_VERSION = "10.14.1";
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

const esc = s => String(s ?? "").replace(/[&<>"']/g,
  c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtTime = ts => {
  const d = ts && ts.toDate ? ts.toDate() : null;
  return d ? d.toLocaleTimeString("sv-SE", {hour:"2-digit", minute:"2-digit"}) : "";
};

let user = null, db = null, auth = null, fb = null;
let chatTab = "all";            // "all" | "whisper"
let whisperTo = null;           // {uid, name}
let usersCache = [];
let unsubs = [];
let gateMessage = "";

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
chatBtn.textContent = "💬";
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
      <button type="button" data-chat-tab="whisper">Viska</button>
    </div>
    <button type="button" id="chatClose" aria-label="Stäng chatten">✕</button>
  </div>
  <div id="chatWho" class="chat-who"></div>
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
const usersEl = panel.querySelector("#chatUsers");
const inputEl = panel.querySelector("#chatInput");

function setPanel(open) {
  panel.hidden = !open;
  if (open) { renderChatState(); msgsEl.scrollTop = msgsEl.scrollHeight; }
}
chatBtn.addEventListener("click", () => setPanel(panel.hidden));
panel.querySelector("#chatClose").addEventListener("click", () => setPanel(false));
panel.querySelectorAll("[data-chat-tab]").forEach(b =>
  b.addEventListener("click", () => {
    chatTab = b.dataset.chatTab;
    panel.querySelectorAll("[data-chat-tab]").forEach(x =>
      x.classList.toggle("active", x === b));
    renderChatState();
  }));

function renderChatState() {
  if (!cfg) {
    whoEl.textContent = "";
    usersEl.hidden = true;
    msgsEl.innerHTML = `<p class="chat-note">Chatten väntar på Firebase-setup.
      När Robin skapat PokéTraderas eget Firebase-projekt och lagt in
      configen (se FIREBASE-SETUP.md i repot) aktiveras Google-inloggning
      och chatt här. Tills dess fungerar sidan som förut.</p>`;
    inputEl.disabled = true;
    panel.querySelector("#chatSend").disabled = true;
    return;
  }
  if (!user) {
    whoEl.textContent = "Logga in med Google för att chatta.";
    usersEl.hidden = true;
    msgsEl.innerHTML = "";
    inputEl.disabled = true;
    return;
  }
  whoEl.innerHTML = `Inloggad som <strong>${esc(user.displayName || user.email || "")}</strong>
    <button type="button" id="chatSignOut" class="chat-signout">Logga ut</button>`;
  whoEl.querySelector("#chatSignOut").addEventListener("click", () => {
    rememberAuthHint(false);
    fb.signOut(auth).catch(() => {});
  });
  inputEl.disabled = chatTab === "whisper" && !whisperTo;
  inputEl.placeholder = chatTab === "whisper"
    ? (whisperTo ? `Viska till ${whisperTo.name}…` : "Välj vem du vill viska till…")
    : "Skriv i allmänna chatten…";
  renderUsers();
  subscribeMessages();
}

function renderUsers() {
  if (chatTab !== "whisper" || !user) { usersEl.hidden = true; return; }
  usersEl.hidden = false;
  const others = usersCache.filter(u => u.uid !== user.uid);
  usersEl.innerHTML = others.length
    ? others.map(u => `<button type="button" class="chat-user${
        whisperTo && whisperTo.uid === u.uid ? " active" : ""}"
        data-uid="${esc(u.uid)}" data-name="${esc(u.name)}">${esc(u.name)}</button>`).join("")
    : `<span class="chat-note">Inga andra användare ännu — de dyker upp här när de loggat in.</span>`;
  usersEl.querySelectorAll(".chat-user").forEach(b =>
    b.addEventListener("click", () => {
      whisperTo = {uid: b.dataset.uid, name: b.dataset.name};
      renderChatState();
      inputEl.focus();
    }));
}

function renderMessages(list) {
  msgsEl.innerHTML = list.map(m => {
    const mine = user && (m.uid === user.uid || m.fromUid === user.uid);
    const name = m.name || m.fromName || "";
    return `<div class="chat-msg${mine ? " mine" : ""}">
      <div class="chat-meta">${esc(name)} · ${fmtTime(m.ts)}</div>
      <div class="chat-text">${esc(m.text)}</div></div>`;
  }).join("") || `<p class="chat-note">Inga meddelanden ännu.</p>`;
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

// ---------- Firestore-prenumerationer ----------
function clearSubs() { unsubs.forEach(u => { try { u(); } catch {} }); unsubs = []; }

function subscribeMessages() {
  if (!db || !user) return;
  clearSubs();
  const {collection, query, orderBy, limit, where, onSnapshot} = fb;
  // Användarlista (för viska-valet).
  unsubs.push(onSnapshot(
    query(collection(db, "users"), orderBy("lastSeen", "desc"), limit(50)),
    snap => {
      usersCache = snap.docs.map(d => ({uid: d.id, ...d.data()}));
      renderUsers();
    }, () => {}));
  if (chatTab === "all") {
    unsubs.push(onSnapshot(
      query(collection(db, "chatMessages"), orderBy("ts", "desc"), limit(100)),
      snap => renderMessages(snap.docs.map(d => d.data()).reverse()),
      err => { msgsEl.innerHTML = `<p class="chat-note">Kunde inte läsa chatten: ${esc(err.message || err)}</p>`; }));
  } else if (whisperTo) {
    // Bara viskningar där jag är deltagare; paret filtreras klient-side.
    // Ingen orderBy här: array-contains + orderBy på annat fält kräver
    // ett sammansatt Firestore-index som inte finns i projektet, så
    // frågan skulle nekas (failed-precondition) första gången någon
    // öppnar viska-fliken. Sortera i klienten i stället (volymen är
    // liten; tak 1000 dokument per fråga) och visa senaste 200 i paret.
    unsubs.push(onSnapshot(
      query(collection(db, "whispers"),
        where("participants", "array-contains", user.uid), limit(1000)),
      snap => renderMessages(snap.docs.map(d => d.data())
        .filter(m => (m.fromUid === user.uid && m.toUid === whisperTo.uid) ||
                     (m.fromUid === whisperTo.uid && m.toUid === user.uid))
        .sort((a, b) => (a.ts?.toMillis?.() ?? Infinity) - (b.ts?.toMillis?.() ?? Infinity))
        .slice(-200)),
      err => { msgsEl.innerHTML = `<p class="chat-note">Kunde inte läsa viskningar: ${esc(err.message || err)}</p>`; }));
  } else {
    renderMessages([]);
  }
}

panel.querySelector("#chatForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = inputEl.value.trim().slice(0, 500);
  if (!text || !db || !user) return;
  inputEl.value = "";
  const {collection, addDoc, serverTimestamp} = fb;
  const name = user.displayName || user.email || "Okänd";
  const errEl = panel.querySelector("#chatErr");
  const send = () => chatTab === "all"
    ? addDoc(collection(db, "chatMessages"),
        {uid: user.uid, name, text, ts: serverTimestamp()})
    : whisperTo
      ? addDoc(collection(db, "whispers"), {
          fromUid: user.uid, fromName: name,
          toUid: whisperTo.uid, toName: whisperTo.name,
          participants: [user.uid, whisperTo.uid],
          text, ts: serverTimestamp(),
        })
      : Promise.resolve();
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
        <h2>PokéTradera</h2>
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
  const ready = !!(fb && auth) && !user;
  btn.disabled = !ready;
  btn.textContent = ready ? "Logga in med Google" : "Laddar inloggning…";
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
    s.onerror = () => reject(new Error("Google Identity Services laddades inte"));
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
      if (n.isNotDisplayed() || n.isSkippedMoment())
        reject(new Error("gis-not-displayed"));
    });
  });
  const cred = fb.GoogleAuthProvider.credential(idToken);
  await fb.signInWithCredential(auth, cred);
}

async function signIn() {
  if (!fb || !auth) return;
  const btn = document.querySelector("#authGoogle");
  if (btn) { btn.disabled = true; btn.textContent = "Loggar in…"; }
  try {
    if (cfg && cfg.googleClientId) {
      try { await signInWithGis(cfg.googleClientId); return; }
      catch (e) { if (!/gis-not-displayed/.test(e.message || "")) throw e; }
    }
    await fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
    // onAuthStateChanged döljer grinden när sessionen bekräftats.
  } catch (err) {
    const code = err && err.code ? ` (${err.code})` : "";
    showGate("Inloggningen misslyckades" + code + ": " + (err.message || err) +
      " Försök igen, eller öppna sidan i Safari och logga in där en gång.");
  }
}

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
      // Äldre redirect-försök: visa felet i stället för att svälja det
      // (tyst null var precis så här felet såg ut för Robin).
      const redirectErr = await authMod.getRedirectResult(auth)
        .then(() => null, e => e);
      if (redirectErr) gateMessage = "Förra inloggningsförsöket kom inte vidare (" +
        (redirectErr.code || redirectErr.message || redirectErr) +
        "). Tryck på Logga in med Google igen.";
      authMod.onAuthStateChanged(auth, async u => {
        user = u;
        if (u) {
          rememberAuthHint(true);
          hideGate();
          // Presence/användarpost för viska-listan.
          try {
            await fsMod.setDoc(fsMod.doc(db, "users", u.uid), {
              name: u.displayName || u.email || "Okänd",
              photo: u.photoURL || "",
              lastSeen: fsMod.serverTimestamp(),
            }, {merge: true});
          } catch {}
        } else {
          rememberAuthHint(false);
          clearSubs();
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
