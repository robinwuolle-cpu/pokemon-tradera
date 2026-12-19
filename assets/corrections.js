// Rättningssystem för osäker matchning (Robins beställning 2026-12-19):
// När någon rättar en osäker/felaktig matchning delas rättningen med
// alla inloggade via Firestore (matchCorrections). Kortnumret står i
// GUL text tills fler än 5 andra har godkänt rättningen; då blir
// texten GRÖN, rättningen används för pris/maxbud hos alla, det finns
// ett Ändra-alternativ, och personen som rättade får 1 poäng per
// godkänd rättning (poängen räknas ur gröna rättningar, så den kan
// aldrig dubbelräknas). Egen rättning kan man inte godkänna själv.
// Gul (ej godkänd) rättning visas men styr aldrig priset hos andra —
// bara egen lokal rättning och grön rättning räknas, som förut med
// osäker matchning: inget gissat pris.
(function () {
  const GREEN_AFTER = 5; // fler än 5 godkännanden = grön
  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const approvalsOf = corr =>
    Array.isArray(corr && corr.approvals) ? corr.approvals : [];
  const isGreen = corr => approvalsOf(corr).length > GREEN_AFTER;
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

  // Badge med kortnumret i gul/grön text + godkänn/ändra-knappar.
  // key = sidans kortnyckel (för Ändra-händelsen), meUid = inloggad.
  function badgeHtml(corr, key, meUid, points) {
    if (!corr || !corr.label) return "";
    const green = isGreen(corr);
    const n = approvalsOf(corr).length;
    const own = !!meUid && corr.byUid === meUid;
    const approved = !!meUid && approvalsOf(corr).includes(meUid);
    const who = esc(corr.byName || "någon");
    const num = `<span class="correction-number ${green ? "green" : "yellow"}">${esc(corr.label)}</span>`;
    let html;
    if (green) {
      const total = points && corr.byUid ? (points[corr.byUid] || 0) : 1;
      html = `<span class="badge correction correction-green" title="Rättningen är godkänd av fler än ${GREEN_AFTER} och används för pris/maxbud">✅ Rättat kortnummer: ${num} · godkänd av ${n} · av ${who} · +1 poäng (totalt ${total} poäng)</span>`;
    } else {
      html = `<span class="badge correction correction-yellow" title="Rättning som väntar på godkännanden — kortnumret blir grönt när fler än ${GREEN_AFTER} godkänt">✏️ Rättat kortnummer: ${num} · av ${who} · ${n}/${GREEN_AFTER + 1} godkännanden</span>`;
    }
    if (!own && meUid && !approved && !green)
      html += `<button type="button" class="badge correction-approve" data-correction-approve="${esc(docId(corr.source, corr.itemId))}" title="Godkänn rättningen — vid fler än ${GREEN_AFTER} godkännanden blir den grön och ${who} får 1 poäng">👍 Godkänn rättning</button>`;
    if (approved && !green)
      html += `<span class="badge correction-approved">Du har godkänt ✓</span>`;
    if (green || own)
      html += `<button type="button" class="badge correction-change" data-correction-change="${esc(key)}" title="Föreslå en annan rättning — godkännandena nollställs">Ändra rättning</button>`;
    return html;
  }

  const api = {GREEN_AFTER, approvalsOf, isGreen, docId, pointsByUid, badgeHtml,
               _setForTest(list, uid) { byKey = {}; points = pointsByUid(list);
                 for (const c of list) byKey[docId(c.source, c.itemId)] = c;
                 meUid = uid || null; }};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window === "undefined" || typeof document === "undefined") return;

  let byKey = {};        // docId -> rättning
  let points = {};       // uid -> poäng
  let meUid = null;
  let unsub = null;
  let lastSig = "";

  api.get = (source, itemId) => byKey[docId(source, itemId)] || null;
  api.meUid = () => meUid;
  api.pointsFor = uid => points[uid] || 0;
  api.badgeFor = (source, itemId, key) => {
    const corr = api.get(source, itemId);
    return corr ? badgeHtml(corr, key, meUid, points) : "";
  };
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
      ts: serverTimestamp(),
    });
  };

  api.approve = async id => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    const corr = byKey[id];
    if (corr && corr.byUid === ctx.user.uid)
      throw new Error("egen rättning kan inte godkännas av dig själv");
    const {doc, updateDoc, arrayUnion} = ctx.fb;
    await updateDoc(doc(ctx.db, "matchCorrections", id),
      {approvals: arrayUnion(ctx.user.uid)});
  };

  function subscribe() {
    const ctx = fbCtx();
    if (unsub) { try { unsub(); } catch {} unsub = null; }
    if (!ctx || !ctx.db || !ctx.user) {
      byKey = {}; points = {}; meUid = null; lastSig = "";
      document.dispatchEvent(new CustomEvent("poketradera-corrections"));
      return;
    }
    meUid = ctx.user.uid;
    const {collection, query, limit, onSnapshot} = ctx.fb;
    unsub = onSnapshot(
      query(collection(ctx.db, "matchCorrections"), limit(1000)),
      snap => {
        // Sanera vid läsning: en rättning skriven direkt mot
        // Firestore (kringgår publish) får aldrig bära payload
        // i prisfält/bild som sedan renderas hos alla.
        const num = v => (typeof v === "number" && isFinite(v)) ? v : null;
        const list = snap.docs.map(d => d.data()).map(c => ({
          ...c,
          idProduct: num(c.idProduct), trendEur: num(c.trendEur),
          avg30Eur: num(c.avg30Eur), trendHoloEur: num(c.trendHoloEur),
          avg30HoloEur: num(c.avg30HoloEur),
          cardImage: /^https?:\/\//i.test(c.cardImage || "") ? c.cardImage : null,
          approvals: Array.isArray(c.approvals) ? c.approvals.filter(x => typeof x === "string") : [],
        }));
        byKey = {};
        for (const c of list) byKey[docId(c.source, c.itemId)] = c;
        points = pointsByUid(list);
        const sig = list.map(c =>
          docId(c.source, c.itemId) + ":" + c.label + ":" +
          approvalsOf(c).length + ":" + c.trendEur + ":" + c.name)
          .sort().join("|");
        if (sig !== lastSig) {
          lastSig = sig;
          document.dispatchEvent(new CustomEvent("poketradera-corrections"));
        }
      },
      () => { /* regler ej publicerade än: tyst, lokalt fungerar */ });
  }
  document.addEventListener("poketradera-auth", subscribe);
  // auth-chat kan ha hunnit logga in före den här modulen laddades.
  subscribe();

  // Godkänn-knappen sköts här; Ändra öppnar sidans rätta-ruta via
  // händelse (app.js/vinted.js lyssnar med kortnyckeln).
  document.addEventListener("click", async e => {
    const approveBtn = e.target.closest("[data-correction-approve]");
    if (approveBtn) {
      approveBtn.disabled = true;
      try { await api.approve(approveBtn.dataset.correctionApprove); }
      catch (err) {
        approveBtn.disabled = false;
        alert("Kunde inte godkänna rättningen: " + (err.message || err) +
          ". Firestore-reglerna för rättningar kan behöva publiceras (se firestore.rules i repot).");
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
