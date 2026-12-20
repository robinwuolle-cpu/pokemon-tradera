// Rättningssystem för osäker matchning (Robin 2026-12-19, roller
// 2026-12-20): medlemmar och uppåt kan göra en manuell matchning;
// den delas via Firestore (matchCorrections) med kortnumret i GUL
// text tills en PREMIUM-medlem eller högre (premium/admin/ägare)
// accepterar den. Då blir texten GRÖN, rättningen används för
// pris/maxbud hos alla, det finns ett Ändra-alternativ, och den som
// rättade får 1 poäng (räknas ur gröna rättningar, dubbelräknas
// aldrig). Egen rättning kan man inte acceptera själv. Äldre gröna
// rättningar (>5 godkännanden, gamla regeln) förblir gröna. Gul
// rättning styr aldrig priset hos andra — inget gissat pris.
//
// Flaggning (Robin 2026-12-20): medlemmar och uppåt kan flagga en
// matchning som felaktig (matchFlags). Flaggan ändrar ingenting
// förrän ADMIN eller ägare granskat och accepterat den; då döljs
// pris/maxbud för den matchningen hos alla tills någon rättar den
// (ny accepterad rättning med annat kortnummer går före flaggan).
// Avvisad flagga lämnar matchningen orörd.
(function () {
  const GREEN_AFTER = 5; // äldre regel: fler än 5 godkännanden = grön
  const ROLE_LABEL = {member: "Medlem", premium: "Premium",
                      admin: "Admin", owner: "Ägare"};
  const isPremiumRole = role => ["premium", "admin", "owner"].includes(role);
  const isStaffRole = role => ["admin", "owner"].includes(role);
  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const approvalsOf = corr =>
    Array.isArray(corr && corr.approvals) ? corr.approvals : [];
  const isGreen = corr => !!(corr && corr.acceptedByUid) ||
    approvalsOf(corr).length > GREEN_AFTER;
  const docId = (source, itemId) =>
    String(source || "tradera") + "_" +
    String(itemId).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);

  // Poäng: 1 per grön rättning, till den som rättade.
  function pointsByUid(list) {
    const out = {};
    for (const corr of list || [])
      if (corr && corr.byUid && isGreen(corr))
        out[corr.byUid] = (out[corr.byUid] || 0) + 1;
    return out;
  }

  // Badge med kortnumret i gul/grön text + acceptera/ändra-knappar.
  // key = sidans kortnyckel (för Ändra-händelsen), meUid = inloggad,
  // myRole = min serverbekräftade roll (member/premium/admin/owner).
  function badgeHtml(corr, key, meUid, points, myRole) {
    if (!corr || !corr.label) return "";
    const green = isGreen(corr);
    const n = approvalsOf(corr).length;
    const own = !!meUid && corr.byUid === meUid;
    const who = esc(corr.byName || "någon");
    const num = `<span class="correction-number ${green ? "green" : "yellow"}">${esc(corr.label)}</span>`;
    let html;
    if (green) {
      const total = points && corr.byUid ? (points[corr.byUid] || 0) : 1;
      const acceptedBy = corr.acceptedByUid
        ? `accepterad av ${esc(corr.acceptedByName || "premium")}` +
          (ROLE_LABEL[corr.acceptedRole] ? ` (${ROLE_LABEL[corr.acceptedRole]})` : "")
        : `godkänd av ${n}`;
      html = `<span class="badge correction correction-green" title="Rättningen är accepterad av premium eller högre och används för pris/maxbud">✅ Rättat kortnummer: ${num} · ${acceptedBy} · av ${who} · +1 poäng (totalt ${total} poäng)</span>`;
    } else {
      html = `<span class="badge correction correction-yellow" title="Manuell matchning som väntar på acceptans av en premium-medlem eller högre — först då blir den grön och styr pris/maxbud hos alla">✏️ Rättat kortnummer: ${num} · av ${who} · väntar på acceptans av premium+</span>`;
    }
    if (!own && meUid && !green && isPremiumRole(myRole))
      html += `<button type="button" class="badge correction-approve" data-correction-approve="${esc(docId(corr.source, corr.itemId))}" title="Acceptera rättningen som ${ROLE_LABEL[myRole] || "premium"} — den blir grön, styr pris/maxbud hos alla och ${who} får 1 poäng">👍 Acceptera rättning (premium+)</button>`;
    if (green || own)
      html += `<button type="button" class="badge correction-change" data-correction-change="${esc(key)}" title="Föreslå en annan rättning — den måste accepteras av premium+ på nytt">Ändra rättning</button>`;
    return html;
  }

  // Äldre dokument representerar en röst från den första flaggaren.
  function voterUids(flag) {
    if (!flag || flag.status === "rejected") return [];
    return [...new Set((Array.isArray(flag.voterUids) ? flag.voterUids :
      [flag.flaggedByUid]).filter(uid => typeof uid === "string" && uid.length))];
  }
  function flagHtml(flag, key, meUid, myRole, canFlag, card) {
    const voters = voterUids(flag);
    const own = !!meUid && voters.includes(meUid);
    if (!card || (!canFlag && !own && !voters.length && flag?.status !== "accepted")) return "";
    const count = voters.length;
    const label = (own ? "Ångra din flaggning" : "Flagga felaktig matchning") +
      (count ? " · " + count + " flaggningar" : "") +
      (flag?.status === "accepted" ? " · godkänd av admin" : "");
    const icon = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4c5-4 9 4 15 0v11c-6 4-10-4-15 0z"' +
      (count ? ' fill="currentColor"' : '') + '/></svg>';
    return `<button type="button" class="match-flag-button${own ? " own" : count ? " reported" : ""}" data-match-flag="${esc(docId(card.source, card.id))}" data-flag-source="${esc(card.source || "tradera")}" data-flag-item="${esc(card.id)}" data-flag-title="${esc(String(card.title || "").slice(0, 200))}" data-flag-url="${esc(card.url || "")}" data-flag-match-name="${esc(card.matchName || "")}" data-flag-match-label="${esc(card.matchLabel || "")}" aria-label="${esc(label)}" aria-pressed="${own}" title="${esc(label)}"${meUid ? "" : " disabled"}>${icon}${count ? `<span class="match-flag-count">${count}</span>` : ""}</button>`;
  }
  function flagReviewHtml(flag, myRole) {
    if (!flag || !isStaffRole(myRole)) return "";
    const id = esc(docId(flag.source, flag.itemId));
    if (flag.status === "pending" && voterUids(flag).length)
      return `<button type="button" class="badge match-flag-accept" data-match-flag-review="accepted" data-flag-id="${id}">✅ Godkänn flagga (admin)</button><button type="button" class="badge match-flag-reject" data-match-flag-review="rejected" data-flag-id="${id}">Avvisa flagga</button>`;
    if (flag.status === "accepted")
      return `<button type="button" class="badge match-flag-reject" data-match-flag-review="rejected" data-flag-id="${id}">Ångra adminbeslut</button>`;
    return "";
  }

  // Accepterad flagga spärrar pris/maxbud bara för matchningen den
  // flaggades mot (namn+nummer). En ny accepterad rättning med annat
  // kortnummer går alltså före flaggan.
  function flagBlocks(flag, cm) {
    if (!flag || flag.status !== "accepted") return false;
    if (!flag.matchLabel && !flag.matchName) return true;
    if (!cm) return true;
    const labelOk = !flag.matchLabel ||
      String(cm.cardNumber || "") === String(flag.matchLabel);
    const nameOk = !flag.matchName ||
      String(cm.name || "").toLowerCase() ===
        String(flag.matchName).toLowerCase();
    return labelOk && nameOk;
  }

  let byKey = {};        // docId -> rättning
  let flagsByKey = {};   // docId -> matchningsflagga
  let points = {};       // uid -> poäng
  let meUid = null;
  let myRole = "member";
  const api = {GREEN_AFTER, ROLE_LABEL, isPremiumRole, isStaffRole,
               approvalsOf, isGreen, docId, pointsByUid, badgeHtml,
               flagHtml, flagBlocks, voterUids, flagReviewHtml,
               _setForTest(list, uid, role, flags) { byKey = {};
                 points = pointsByUid(list);
                 for (const c of list) byKey[docId(c.source, c.itemId)] = c;
                 flagsByKey = {};
                 for (const f of flags || [])
                   flagsByKey[docId(f.source, f.itemId)] = f;
                 meUid = uid || null; myRole = role || "member"; }};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window === "undefined" || typeof document === "undefined") return;

  let unsubs = [];
  let lastSig = "";
  // Min roll läses ur den serverbekräftade medlemsprofilen; okänd/
  // overifierad = medlem (premium/admin-knappar visas först när
  // servern bekräftat rollen, reglerna styr ändå på riktigt).
  function readRole() {
    try {
      const m = window.poketraderaMembership?.() || {};
      myRole = m.verified && ROLE_LABEL[m.profile?.role]
        ? m.profile.role : "member";
    } catch { myRole = "member"; }
    return myRole;
  }

  api.get = (source, itemId) => byKey[docId(source, itemId)] || null;
  api.meUid = () => meUid;
  api.myRole = () => readRole();
  api.pointsFor = uid => points[uid] || 0;
  api.badgeFor = (source, itemId, key) => {
    const corr = api.get(source, itemId);
    return corr ? badgeHtml(corr, key, meUid, points, readRole()) : "";
  };
  api.flagFor = (source, itemId) =>
    (() => {
      const f = flagsByKey[docId(source, itemId)];
      return f && (f.status === "accepted" || voterUids(f).length) ? f : null;
    })();
  api.flagBadgeFor = (source, itemId, key, canFlag, card) =>
    flagHtml(api.flagFor(source, itemId), key, meUid, readRole(),
             canFlag, card);
  api.flagReviewFor = (source, itemId) =>
    (() => {
      const html = flagReviewHtml(api.flagFor(source, itemId), readRole());
      return html ? '<span class="flag-review-controls">' + html + '</span>' : "";
    })();
  // Spärrar accepterad flagga pris/maxbud för kortets matchning?
  api.flagBlocksCard = (source, itemId, cm) =>
    flagBlocks(api.flagFor(source, itemId), cm);
  // Väntande flaggor till adminpanelens granskningskö.
  api.pendingFlags = () => Object.values(flagsByKey)
    .filter(f => f.status === "pending" && voterUids(f).length);
  // Grön rättning som manuell-matchningspost (pris/maxbud hos alla).
  api.greenEntry = (source, itemId) => {
    const corr = api.get(source, itemId);
    return corr && isGreen(corr) ? corr : null;
  };

  function fbCtx() {
    try { return window.poketraderaFirebase ? window.poketraderaFirebase() : null; }
    catch { return null; }
  }

  // Dela en rättning. Kastar vid fel (t.ex. regler ej publicerade)
  // så anroparen kan säga det ärligt; lokal rättning gäller ändå.
  api.publish = async (source, card, entry) => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user)
      throw new Error("inte inloggad");
    const {doc, setDoc, serverTimestamp} = ctx.fb;
    const num = v => (typeof v === "number" && isFinite(v)) ? v : null;
    await setDoc(doc(ctx.db, "matchCorrections", docId(source, card.id)), {
      source: String(source || "tradera"),
      itemId: String(card.id),
      title: String(card.title || "").slice(0, 200),
      input: String(entry.input || "").slice(0, 100),
      name: String(entry.name || ""), setName: String(entry.setName || ""),
      setId: String(entry.setId || ""), label: String(entry.label || ""),
      idProduct: num(entry.idProduct),
      trendEur: num(entry.trendEur), avg30Eur: num(entry.avg30Eur),
      trendHoloEur: num(entry.trendHoloEur), avg30HoloEur: num(entry.avg30HoloEur),
      cardImage: entry.cardImage ? String(entry.cardImage).slice(0, 500) : null,
      cardImageStandard: !!entry.cardImageStandard,
      byUid: ctx.user.uid,
      byName: String(ctx.user.displayName || ctx.user.email || "Okänd").slice(0, 100),
      approvals: [],
      acceptedByUid: null, acceptedByName: null, acceptedRole: null,
      ts: serverTimestamp(),
    });
  };

  // Acceptera manuell matchning: bara premium/admin/ägare, aldrig
  // egen. Reglerna kontrollerar rollen server-side.
  api.approve = async id => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    if (!isPremiumRole(readRole()))
      throw new Error("bara premium-medlemmar eller högre kan acceptera en manuell matchning");
    const corr = byKey[id];
    if (corr && corr.byUid === ctx.user.uid)
      throw new Error("egen rättning kan inte accepteras av dig själv");
    const {doc, updateDoc} = ctx.fb;
    await updateDoc(doc(ctx.db, "matchCorrections", id), {
      acceptedByUid: ctx.user.uid,
      acceptedByName: String(ctx.user.displayName || ctx.user.email || "Okänd").slice(0, 100),
      acceptedRole: myRole,
    });
  };

  // Flagga matchning som felaktig (medlem+). Ändrar inget pris —
  // admin/ägare granskar sedan (reviewFlag).
  api.flag = async (card, wanted) => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    const id = docId(card.source, card.id);
    const {doc, runTransaction, serverTimestamp} = ctx.fb;
    const ref = doc(ctx.db, "matchFlags", id);
    await runTransaction(ctx.db, async tx => {
      const snap = await tx.get(ref);
      const existing = snap.exists() ? snap.data() : null;
      const voters = voterUids(existing);
      const own = voters.includes(ctx.user.uid);
      if (own === wanted) return;
      if (existing && existing.status !== "rejected" &&
          (existing.status === "accepted" || voters.length)) {
        tx.update(ref, {voterUids: wanted
          ? [...voters, ctx.user.uid] : voters.filter(uid => uid !== ctx.user.uid)});
        return;
      }
      if (!wanted) return;
      tx.set(ref, {
        source: String(card.source || "tradera"), itemId: String(card.id),
        title: String(card.title || "").slice(0, 200),
        url: /^https:\/\//i.test(card.url || "") ? String(card.url).slice(0, 500) : "",
        matchName: String(card.matchName || "").slice(0, 100),
        matchLabel: String(card.matchLabel || "").slice(0, 30),
        flaggedByUid: ctx.user.uid,
        flaggedByName: String(ctx.user.displayName || ctx.user.email || "Okänd").slice(0, 100),
        voterUids: [ctx.user.uid],
        status: "pending", reviewedByUid: null, reviewedByName: null,
        ts: serverTimestamp(), reviewedTs: null,
      });
    });
  };

  // Admin/ägare granskar flagga: accepted = matchningen felaktig
  // (pris/maxbud döljs), rejected = matchningen gäller som förut.
  api.reviewFlag = async (id, status) => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    if (!isStaffRole(readRole()))
      throw new Error("bara admin eller ägare kan granska matchningsflaggor");
    if (!["accepted", "rejected"].includes(status))
      throw new Error("okänt granskningsbeslut");
    const {doc, updateDoc, serverTimestamp} = ctx.fb;
    await updateDoc(doc(ctx.db, "matchFlags", id), {
      status,
      reviewedByUid: ctx.user.uid,
      reviewedByName: String(ctx.user.displayName || ctx.user.email || "Okänd").slice(0, 100),
      reviewedTs: serverTimestamp(),
    });
  };

  function emitIfChanged() {
    const sig = Object.values(byKey).map(c =>
        docId(c.source, c.itemId) + ":" + c.label + ":" +
        (c.acceptedByUid || "") + ":" + approvalsOf(c).length + ":" +
        c.trendEur + ":" + c.name).sort().join("|") + "#" +
      Object.values(flagsByKey).map(f =>
        docId(f.source, f.itemId) + ":" + f.status + ":" +
        (f.reviewedByUid || "") + ":" + voterUids(f).sort().join(",")).sort().join("|") + "#" + readRole() + "#" + (meUid || "");
    if (sig !== lastSig) {
      lastSig = sig;
      document.dispatchEvent(new CustomEvent("poketradera-corrections"));
    }
  }
  function subscribe() {
    const ctx = fbCtx();
    for (const u of unsubs) { try { u(); } catch {} }
    unsubs = [];
    if (!ctx || !ctx.db || !ctx.user) {
      byKey = {}; flagsByKey = {}; points = {}; meUid = null; lastSig = "";
      document.dispatchEvent(new CustomEvent("poketradera-corrections"));
      return;
    }
    meUid = ctx.user.uid;
    const {collection, query, limit, onSnapshot} = ctx.fb;
    unsubs.push(onSnapshot(
      query(collection(ctx.db, "matchCorrections"), limit(1000)),
      snap => {
        // Sanera vid läsning: en rättning skriven direkt mot
        // Firestore (kringgår publish) får aldrig bära payload
        // i prisfält/bild som sedan renderas hos alla.
        const num = v => (typeof v === "number" && isFinite(v)) ? v : null;
        const str = (v, n) => typeof v === "string" ? v.slice(0, n) : null;
        const list = snap.docs.map(d => d.data()).map(c => ({
          ...c,
          idProduct: num(c.idProduct), trendEur: num(c.trendEur),
          avg30Eur: num(c.avg30Eur), trendHoloEur: num(c.trendHoloEur),
          avg30HoloEur: num(c.avg30HoloEur),
          cardImage: /^https?:\/\//i.test(c.cardImage || "") ? c.cardImage : null,
          approvals: Array.isArray(c.approvals) ? c.approvals.filter(x => typeof x === "string") : [],
          acceptedByUid: str(c.acceptedByUid, 128),
          acceptedByName: str(c.acceptedByName, 100),
          acceptedRole: ROLE_LABEL[c.acceptedRole] ? c.acceptedRole : null,
        }));
        byKey = {};
        for (const c of list) byKey[docId(c.source, c.itemId)] = c;
        points = pointsByUid(list);
        emitIfChanged();
      },
      () => { /* regler ej publicerade än: tyst, lokalt fungerar */ }));
    unsubs.push(onSnapshot(
      query(collection(ctx.db, "matchFlags"), limit(1000)),
      snap => {
        const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
        flagsByKey = {};
        for (const d of snap.docs) {
          const f = d.data();
          if (!["pending", "accepted", "rejected"].includes(f.status))
            continue;
          const flag = {
            source: f.source === "vinted" ? "vinted" : "tradera",
            itemId: str(f.itemId, 40), title: str(f.title, 200),
            url: /^https:\/\//i.test(f.url || "") ? str(f.url, 500) : "",
            matchName: str(f.matchName, 100),
            matchLabel: str(f.matchLabel, 30),
            flaggedByUid: str(f.flaggedByUid, 128),
            flaggedByName: str(f.flaggedByName, 100),
            voterUids: voterUids(f),
            status: f.status,
            reviewedByUid: str(f.reviewedByUid, 128) || null,
            reviewedByName: str(f.reviewedByName, 100) || null,
          };
          if (d.id === docId(flag.source, flag.itemId)) flagsByKey[d.id] = flag;
        }
        emitIfChanged();
      },
      () => { /* regler ej publicerade än: flaggor avstängda tyst */ }));
  }
  document.addEventListener("poketradera-auth", subscribe);
  // Rollen kan bekräftas/ändras efter inloggning: rita om så
  // premium-/admin-knapparna dyker upp utan omladdning.
  document.addEventListener("poketradera-member", emitIfChanged);
  // auth-chat kan ha hunnit logga in före den här modulen laddades.
  subscribe();

  // Acceptera/flagga/granska sköts här; Ändra öppnar sidans
  // rätta-ruta via händelse (app.js/vinted.js lyssnar med nyckeln).
  const rulesHint = ". Firestore-reglerna kan behöva publiceras om " +
    "(se firestore.rules i repot) för premium-acceptans/flaggor.";
  const flagWrites = new Set();
  document.addEventListener("click", async e => {
    const approveBtn = e.target.closest("[data-correction-approve]");
    if (approveBtn) {
      approveBtn.disabled = true;
      try { await api.approve(approveBtn.dataset.correctionApprove); }
      catch (err) {
        approveBtn.disabled = false;
        alert("Kunde inte acceptera rättningen: " + (err.message || err) + rulesHint);
      }
      return;
    }
    const flagBtn = e.target.closest("[data-match-flag]");
    if (flagBtn) {
      const key = flagBtn.dataset.matchFlag;
      if (flagWrites.has(key)) return;
      flagWrites.add(key);
      const wanted = flagBtn.getAttribute("aria-pressed") !== "true";
      flagBtn.disabled = true;
      try {
        await api.flag({
          source: flagBtn.dataset.flagSource, id: flagBtn.dataset.flagItem,
          title: flagBtn.dataset.flagTitle, url: flagBtn.dataset.flagUrl,
          matchName: flagBtn.dataset.flagMatchName,
          matchLabel: flagBtn.dataset.flagMatchLabel,
        }, wanted);
      } catch (err) {
        alert("Kunde inte spara flaggningen: " + (err.message || err) + rulesHint);
      } finally {
        flagWrites.delete(key);
        flagBtn.disabled = false;
      }
      return;
    }
    const reviewBtn = e.target.closest("[data-match-flag-review]");
    if (reviewBtn) {
      const accept = reviewBtn.dataset.matchFlagReview === "accepted";
      if (!confirm(accept
          ? "Godkänn flaggan? Matchningen markeras felaktig och pris/maxbud döljs hos alla tills den rättas."
          : "Avvisa flaggan? Matchningen gäller som förut.")) return;
      reviewBtn.disabled = true;
      try {
        await api.reviewFlag(reviewBtn.dataset.flagId,
                             reviewBtn.dataset.matchFlagReview);
      } catch (err) {
        reviewBtn.disabled = false;
        alert("Kunde inte granska flaggan: " + (err.message || err) + rulesHint);
      }
      return;
    }
    const changeBtn = e.target.closest("[data-correction-change]");
    if (changeBtn)
      document.dispatchEvent(new CustomEvent("poketradera-correction-change",
        {detail: {key: changeBtn.dataset.correctionChange}}));
  });

  window.PokeCorrections = api;
})();
