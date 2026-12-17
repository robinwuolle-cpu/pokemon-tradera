// Google-inloggning + chatt (allmän + viska) för PokéTradera.
// Eget Firebase-projekt, samma mönster som Mörkervalv (Firebase Auth +
// Firestore) men helt separat projekt/data.
//
// Login-sidan (#authGate) ligger statiskt först i index.html och
// vinted.html med html.auth-pending, så inget innehåll syns före
// Google-inloggning; klassen tas bort först när inloggningen
// bekräftats. Utan config i assets/firebase-config.js tas grinden
// bort direkt och sidan fungerar som förut.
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

// ---------- UI-skal (byggs alltid, även avstängt) ----------
const nav = document.querySelector(".market-tabs-inner");
const chatBtn = document.createElement("button");
chatBtn.type = "button";
chatBtn.id = "chatBtn";
chatBtn.className = "chat-btn";
chatBtn.textContent = "💬 Chatt";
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
  whoEl.querySelector("#chatSignOut").addEventListener("click", () =>
    fb.signOut(auth).catch(() => {}));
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
      err => renderMessages([])));
  } else if (whisperTo) {
    // Bara viskningar där jag är deltagare; paret filtreras klient-side.
    unsubs.push(onSnapshot(
      query(collection(db, "whispers"),
        where("participants", "array-contains", user.uid),
        orderBy("ts", "desc"), limit(200)),
      snap => renderMessages(snap.docs.map(d => d.data())
        .filter(m => (m.fromUid === user.uid && m.toUid === whisperTo.uid) ||
                     (m.fromUid === whisperTo.uid && m.toUid === user.uid))
        .reverse()),
      () => renderMessages([])));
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
  try {
    if (chatTab === "all") {
      await addDoc(collection(db, "chatMessages"),
        {uid: user.uid, name, text, ts: serverTimestamp()});
    } else if (whisperTo) {
      await addDoc(collection(db, "whispers"), {
        fromUid: user.uid, fromName: name,
        toUid: whisperTo.uid, toName: whisperTo.name,
        participants: [user.uid, whisperTo.uid],
        text, ts: serverTimestamp(),
      });
    }
  } catch (err) {
    msgsEl.innerHTML += `<p class="chat-note">Kunde inte skicka: ${esc(err.message || err)}</p>`;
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

async function signIn() {
  if (!fb || !auth) return;
  const provider = new fb.GoogleAuthProvider();
  // iOS/PWA: popup blockeras ofta — redirect är säkrast där.
  const standalone = window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  try {
    if (standalone || iOS) await fb.signInWithRedirect(auth, provider);
    else await fb.signInWithPopup(auth, provider);
  } catch (err) {
    showGate("Inloggningen misslyckades: " + (err.message || err));
  }
}

// ---------- Start ----------
if (!cfg) {
  // Ingen Firebase-config: ingen grind, sidan fungerar som förut.
  hideGate();
} else {
  showGate("Laddar inloggning…");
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
      await authMod.getRedirectResult(auth).catch(() => null);
      authMod.onAuthStateChanged(auth, async u => {
        user = u;
        if (u) {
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
          clearSubs();
          showGate();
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
