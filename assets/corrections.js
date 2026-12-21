// Rättningssystem för osäker matchning (Robin 2026-12-19, roller
// 2026-12-20): medlemmar och uppåt kan göra en manuell matchning;
// den delas via Firestore (matchCorrections) med kortnumret i GUL
// text tills en annan medlem accepterar den (Robin 2026-12-20
// 21:22: alla kan rätta/acceptera tills vidare, premiumkravet
// pausat). Då blir texten GRÖN, rättningen används för
// pris/maxbud hos alla, det finns ett Ändra-alternativ, och den som
// rättade får 1 poäng (räknas ur gröna rättningar, dubbelräknas
// aldrig). Egen rättning kan man inte acceptera själv. Äldre gröna
// rättningar (>5 godkännanden, gamla regeln) förblir gröna. Gul
// rättning styr aldrig priset hos andra — inget gissat pris.
// Undantag setbyte (Robin 2026-12-21): alla får byta set direkt
// utan att vänta på acceptans av annan medlem. Setbyte känns igen
// på input "setbyte: …" (bara setbyteslistan, där namn + tryckt
// nummer redan kontrollerats, skriver den) och gäller direkt
// (grönt) för pris/maxbud hos alla; admin ser vem som bytt.
//
// Flaggning (Robin 2026-12-20): medlemmar och uppåt kan flagga en
// matchning som felaktig (matchFlags). Flaggan ändrar ingenting
// förrän ADMIN eller ägare granskat och accepterat den; då döljs
// pris/maxbud för den matchningen hos alla tills någon rättar den
// (ny accepterad rättning med annat kortnummer går före flaggan).
// Avvisad flagga lämnar matchningen orörd.
//
// Adminpoäng + logg (Robin 2026-12-21): varje granskningsbeslut
// (korrigera/godkänn/avvisa flaggad annons eller såld post) skrivs
// redan som oföränderlig händelse i matchFlagReviews med vem som
// gjorde vad, från → till och när. Adminpoängen räknas ur den
// loggen: +1 per granskat ärende och admin (samma ärende igen ger
// ingen ny poäng, så det går inte att farma genom att korrigera
// om samma post; ångrat beslut tar bort poängen för ärendet).
// Inga nya Firestore-fält eller regler behövs.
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
  const isSetSwitch = corr =>
    typeof corr?.input === "string" && corr.input.startsWith("setbyte:");
  const isGreen = corr => isSetSwitch(corr) ||
    !!(corr && corr.acceptedByUid) ||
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

  // Adminpoäng ur granskningsloggen (matchFlagReviews-händelser).
  // +1 per unikt ärende (flagId) och admin för korrigera/godkänn/
  // avvisa; omgranskning av samma ärende ger ingen ny poäng.
  // Ångra (undo) tar bort poängen för det ångrade beslutet.
  // Returnerar {rows, earnedIds}: rows sorterade flest poäng först,
  // earnedIds = händelse-id:n som faktiskt gav poäng (för loggen).
  function adminPoints(events) {
    const tsOf = e => { try { return e?.ts?.toMillis?.() ?? null; }
                        catch { return null; } };
    // Kronologiskt: historiken hämtas nyast först; saknas tid
    // används omvänd listordning som reserv.
    const list = (events || []).map((e, i) => ({e, i}))
      .sort((a, b) => {
        const ta = tsOf(a.e), tb = tsOf(b.e);
        if (ta != null && tb != null && ta !== tb) return ta - tb;
        return b.i - a.i;
      }).map(x => x.e);
    const byUid = new Map();       // uid -> rad
    const earned = new Map();      // uid|flagId -> händelse-id
    const stacks = new Map();      // flagId -> [{uid, action, id}]
    const rowFor = e => {
      if (!byUid.has(e.actorUid))
        byUid.set(e.actorUid, {uid: e.actorUid, name: e.actorName || "Admin",
          points: 0, corrected: 0, accepted: 0, rejected: 0, decisions: 0});
      const row = byUid.get(e.actorUid);
      if (e.actorName) row.name = e.actorName;
      return row;
    };
    for (const e of list) {
      if (!e || !e.actorUid || !e.flagId) continue;
      if (e.action === "undo") {
        const stack = stacks.get(e.flagId) || [];
        const last = stack.pop();
        stacks.set(e.flagId, stack);
        if (last && !stack.some(d => d.uid === last.uid)) {
          const key = last.uid + "|" + e.flagId;
          if (earned.delete(key)) {
            const row = byUid.get(last.uid);
            if (row) { row.points--; row[last.action]--; }
          }
        }
        continue;
      }
      if (!["corrected", "accepted", "rejected"].includes(e.action)) continue;
      const row = rowFor(e);
      row.decisions++;
      const stack = stacks.get(e.flagId) || [];
      stack.push({uid: e.actorUid, action: e.action, id: e.id || null});
      stacks.set(e.flagId, stack);
      const key = e.actorUid + "|" + e.flagId;
      if (!earned.has(key)) {
        earned.set(key, e.id || null);
        row.points++; row[e.action]++;
      }
    }
    return {
      rows: [...byUid.values()].filter(r => r.decisions > 0)
        .sort((a, b) => b.points - a.points || b.decisions - a.decisions ||
          String(a.name).localeCompare(String(b.name), "sv")),
      earnedIds: new Set([...earned.values()].filter(Boolean)),
    };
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
    if (green && isSetSwitch(corr) && !corr.acceptedByUid) {
      const total = points && corr.byUid ? (points[corr.byUid] || 0) : 1;
      html = `<span class="badge correction correction-green" title="Setbyte gäller direkt för alla — ingen acceptans behövs">✅ Set bytt direkt: ${num} · ${esc(corr.setName || "")} · av ${who} · gäller direkt för alla · +1 poäng (totalt ${total} poäng)</span>`;
    } else if (green) {
      const total = points && corr.byUid ? (points[corr.byUid] || 0) : 1;
      const acceptedBy = corr.acceptedByUid
        ? `accepterad av ${esc(corr.acceptedByName || "en annan medlem")}` +
          (ROLE_LABEL[corr.acceptedRole] ? ` (${ROLE_LABEL[corr.acceptedRole]})` : "")
        : `godkänd av ${n}`;
      html = `<span class="badge correction correction-green" title="Rättningen är accepterad och används för pris/maxbud">✅ Rättat kortnummer: ${num} · ${acceptedBy} · av ${who} · +1 poäng (totalt ${total} poäng)</span>`;
    } else {
      html = `<span class="badge correction correction-yellow" title="Manuell matchning som väntar på acceptans av en annan medlem — först då blir den grön och styr pris/maxbud hos alla">✏️ Rättat kortnummer: ${num} · av ${who} · väntar på acceptans av en annan medlem</span>`;
    }
    if (!own && meUid && !green)
      html += `<button type="button" class="badge correction-approve" data-correction-approve="${esc(docId(corr.source, corr.itemId))}" title="Acceptera rättningen som ${ROLE_LABEL[myRole] || "Medlem"} — den blir grön, styr pris/maxbud hos alla och ${who} får 1 poäng">👍 Acceptera rättning</button>`;
    if (green || own)
      html += `<button type="button" class="badge correction-change" data-correction-change="${esc(key)}" title="${isSetSwitch(corr) ? "Byt set igen — gäller direkt, ingen acceptans behövs" : "Föreslå en annan rättning — den måste accepteras av en annan medlem på nytt"}">Ändra rättning</button>`;
    return html;
  }

  // Äldre dokument representerar en röst från den första flaggaren.
  function voterUids(flag) {
    if (!flag || ["rejected", "corrected"].includes(flag.status)) return [];
    return [...new Set((Array.isArray(flag.voterUids) ? flag.voterUids :
      [flag.flaggedByUid]).filter(uid => typeof uid === "string" && uid.length))];
  }
  const priorityOf = n => n >= 5 ? "high" : n >= 2 ? "medium" : "normal";
  const reviewLabels = {pending:"Väntar", accepted:"Godkänd", rejected:"Avvisad", corrected:"Korrigerad", undo:"Beslut återställt"};
  function sortFlags(list) {
    return [...list].sort((a,b) => voterUids(b).length - voterUids(a).length ||
      (a.ts?.toMillis?.() || 0) - (b.ts?.toMillis?.() || 0));
  }
  function reviewNotice(event) {
    const title = "Matchningsflagga: " + (reviewLabels[event.action] || "Granskad");
    const detail = event.action === "corrected" && event.afterCorrection
      ? " · " + event.afterCorrection.name + " " + event.afterCorrection.label : "";
    return {title, body: String(event.title || "Annons") + detail, url: event.url};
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
      return `<button type="button" class="badge match-flag-reject" data-match-flag-review="${flag.reviewId ? "undo" : "rejected"}" data-flag-id="${id}">Ångra adminbeslut</button>`;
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

  // Set som passar en rapporterad matchning (Robin 2026-12-20,
  // Shining Celebi 106/105 utan set): lista ur kortindexet med
  // exakt namn+nummer först, sedan samma kort i andra set, så
  // admin kan lägga till rätt set. PriceCharting-status per set
  // (pris hämtat eller hämtas i rotationen) visas i listan.
  const normKey = s => String(s || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9/]+/g, " ").trim()
    // TG06/TG30 (som säljare skriver) = TG06/30 (indexets etikett),
    // och TG06 = TG6 — annars hittade sökningen aldrig kortet
    // (Robin 2026-12-21: Gengar TG06 kom inte upp som alternativ).
    .replace(/\b(tg|gg|sv)(\d+)\/(?:tg|gg|sv)(\d+)\b/g, "$1$2/$3")
    .replace(/\b([a-z]+)0+(\d+)\b/g, "$1$2");
  function setCandidates(rows, flag, pcPrices) {
    const name = normKey(flag && flag.matchName);
    const label = normKey(flag && flag.matchLabel);
    const num = (label.match(/\d+/) || [])[0] || "";
    const title = " " + normKey(flag && flag.title) + " ";
    const out = [];
    for (const [key, v] of rows || []) {
      if (!Array.isArray(v) || !Number.isInteger(v[3]) || v[3] <= 0) continue;
      const vName = normKey(v[0]), vLabel = normKey(v[2]);
      let score = 0;
      if (name && vName === name) score += 4;
      else if (name && name.split(" ").every(p => vName.includes(p))) score += 2;
      if (label && vLabel === label) score += 4;
      else if (num && (vLabel.match(/\d+/) || [])[0] === num &&
               name && vName === name) score += 1;
      if (v[1] && title.includes(" " + normKey(v[1]) + " ")) score += 1;
      // Namnet i rubriken lyfter rätt kort över samma nummer i
      // andra set (TG06 finns i flera Trainer Gallery-set).
      if (!name && vName && title.includes(" " + vName + " ")) score += 2;
      if (score < 4) continue;
      out.push({key, setId: key.split("|")[0], name: v[0], setName: v[1],
                label: v[2], idProduct: v[3], entry: v, score,
                pc: !!(pcPrices && pcPrices[key])});
    }
    return out.sort((a, b) => b.score - a.score ||
      String(a.setName).localeCompare(String(b.setName)));
  }

  const VARIANTS = ["", "1st Edition", "Shadowless",
                    "Reverse Holo", "Non-Holo", "Stamped"];
  const variantFromTitle = title => {
    const t = String(title || "");
    if (/1st edition|first edition|1:a upplagan|första upplagan/i.test(t))
      return "1st Edition";
    if (/shadowless/i.test(t)) return "Shadowless";
    if (/reverse[\s-]*(?:holo(?:foil)?|foil)|omvänd[\s-]*holo/i.test(t))
      return "Reverse Holo";
    if (/non[\s-]*holo(?:foil)?|icke[\s-]*holo|utan[\s-]*holo/i.test(t))
      return "Non-Holo";
    if (/stamped/i.test(t)) return "Stamped";
    return "";
  };
  // Individuellt verifierade Cardmarket-produkter — samma karta
  // som CM_VERIFIED i scripts/fetch.py (testet håller dem i synk).
  // manual_index.json byggs om först vid nästa hämtning, så ett
  // nyverifierat kort (Gengar TG06, v180) saknades i väljaren
  // tills dess. Väljaren fyller därför på ur setdb.json med
  // verifierat ID och ärligt saknat pris tills indexet landat.
  const VERIFIED_PRODUCTS = {
    "ecard2|40":275112,
    "ecard2|h28":275071,
    "30th|53":907660,
    "30th|54":907661,
    "30th|149":907756,
    "30th|150":907757,
    "30th|143":908352,
    "30th|151":908353,
    "30th|152":908354,
    "30th|154":908355,
    "30th-c|3":908151,
    "30th-c|4":908160,
    "30th-c|14":908141,
    "30th-c|17":908162,
    "30th-c|19":908156,
    "30th-c|20":908157,
    "30th-c|22":908152,
    "30th-c|25":908150,
    "30th-c|29":908147,
    "cel25cc|cc14":576784,
    "xyp|xy66":289723,
    "xyp|xy69":289780,
    "swsh11tg|tg1":670826,
    "swsh11tg|tg2":674224,
    "swsh11tg|tg4":670828,
    "swsh11tg|tg5":674225,
    "swsh11tg|tg6":674226,
    "swsh11tg|tg7":674227,
    "swsh11tg|tg8":674228,
    "swsh11tg|tg9":674229,
    "swsh11tg|tg10":670829,
    "swsh11tg|tg17":674235,
    "swsh11tg|tg18":674236,
    "swsh11tg|tg19":670831,
    "swsh11tg|tg24":674241,
    "swsh11tg|tg29":674244,
    "swsh11|5":670810,
    "swsh11|37":670811,
    "swsh11|66":674075,
    "swsh11|58":670812,
    "swsh11|76":670814,
    "swsh11|93":670815,
    "swsh11|130":670816,
    "swsh11|136":670818,
    "swsh11|147":670819,
    "swsh11|155":670820,
    "swsh11|178":674187,
    "swsh11|187":670824,
    "swsh11|196":670825};
  const lidKey = lid => {
    const l = String(lid || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const m = /^([a-z]*)0*(\d+)$/.exec(l);
    return m ? m[1] + m[2] : l;
  };
  function mergeVerifiedRows(rows, setdb) {
    const have = new Set((rows || []).map(([k]) => k));
    const out = [...(rows || [])];
    for (const s of (setdb && setdb.sets) || []) {
      for (const [lid, name] of s.cards || []) {
        const key = s.id + "|" + lidKey(lid);
        const idProduct = VERIFIED_PRODUCTS[key];
        if (!idProduct || have.has(key)) continue;
        const label = s.official ? lid + "/" + s.official : lid;
        const img = s.serie
          ? "https://assets.tcgdex.net/en/" + s.serie + "/" + s.id +
            "/" + encodeURIComponent(lid) + "/high.webp" : null;
        out.push([key, [name, s.name, label, idProduct,
                        null, null, null, null, img, false]]);
        have.add(key);
      }
    }
    return out;
  }
  // Graderingsalternativ i väljaren (Robin 2026-12-21: PSA,
  // Beckett, Rauk m.fl. + graderingsnummer, ska passa tabellen).
  // Samma bolag som fetch.py GRADED_COMPANIES; Beckett visas med
  // namn (BGS i rubriken normaliseras dit).
  const GRADING_COMPANIES = ["PSA", "CGC", "Beckett", "SGC", "TAG",
                             "ACE", "ARS", "PCA", "MNT", "GMA", "RAUK"];
  const GRADES = ["10", "9.5", "9", "8.5", "8", "7.5", "7", "6",
                  "5", "4", "3", "2", "1"];
  const gradeLabel = (company, grade) =>
    company && grade ? company + " " + grade : "";
  function gradeFromTitle(title) {
    const m = /\b(PSA|CGC|BGS|BECKETT|SGC|TAG|ACE|ARS|PCA|MNT|GMA|RAUK)\s*(?:gem\s*mint\s*)?(10|9[.,]5|9|8[.,]5|8|7[.,]5|7|6|5|4|3|2|1)\b/i
      .exec(String(title || ""));
    if (!m) return null;
    const raw = m[1].toUpperCase();
    const company = (raw === "BGS" || raw === "BECKETT") ? "Beckett" : raw;
    const grade = m[2].replace(",", ".");
    return {company, grade, label: gradeLabel(company, grade)};
  }
  // "BECKETT 9,5"/"PSA 10"/"Grade 7" -> kanonisk tabellnyckel.
  function normalizeGradeLabel(s) {
    const g = gradeFromTitle(s);
    if (g) return g.label;
    const m = /^grade\s*(10|9[.,]5|9|8[.,]5|8|7[.,]5|7|6|5|4|3|2|1)$/i
      .exec(String(s || "").trim());
    return m ? "Grade " + m[1].replace(",", ".") : "";
  }
  let byKey = {};        // docId -> rättning
  let flagsByKey = {};   // docId -> matchningsflagga
  let points = {};       // uid -> poäng
  let meUid = null;
  let myRole = "member";
  // Egna granskningsbeslut sparas lokalt (Robin 2026-12-21:
  // "När jag har ändrat en är den fortfarande kvar på listan").
  // Snapshot-lyssnaren kan leverera en äldre pending-version
  // efter beslutet (cache/omprenumeration) eller tappa dokumentet
  // helt (limit 1000 utan sortering) — då återuppstod posten i
  // väntelistan trots att transaktionen gått igenom. Lokala
  // beslutet vinner tills snapshoten bekräftar samma reviewId.
  const DECISION_KEY = "poke-admin-decisions-v1";
  function loadLocalDecisions() {
    try {
      const v = JSON.parse(localStorage.getItem(DECISION_KEY) || "{}");
      return v && typeof v === "object" ? v : {};
    } catch { return {}; }
  }
  function saveLocalDecision(id, applied) {
    try {
      const all = loadLocalDecisions();
      all[id] = {...applied, ts: null, reviewedTs: null,
                 decidedAt: Date.now()};
      const entries = Object.entries(all)
        .sort((a, b) => (b[1].decidedAt || 0) - (a[1].decidedAt || 0))
        .slice(0, 200);
      localStorage.setItem(DECISION_KEY,
        JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  }
  function clearLocalDecision(id) {
    try {
      const all = loadLocalDecisions();
      if (!(id in all)) return;
      delete all[id];
      localStorage.setItem(DECISION_KEY, JSON.stringify(all));
    } catch {}
  }
  const api = {GREEN_AFTER, ROLE_LABEL, isPremiumRole, isStaffRole,
               approvalsOf, isGreen, isSetSwitch, docId, pointsByUid, adminPoints, badgeHtml,
               flagHtml, flagBlocks, voterUids, flagReviewHtml, priorityOf, sortFlags, reviewNotice, reviewLabels, setCandidates, VARIANTS, variantFromTitle, VERIFIED_PRODUCTS,
               mergeVerifiedRows, GRADING_COMPANIES, GRADES,
               gradeFromTitle, normalizeGradeLabel, normKey,
               // Alla delade rättningar/setbyten, nyast först —
               // adminpanelen visar vem som bytt (missbruksspårning).
               allCorrections: () => Object.values(byKey)
                 .sort((a,b) => (b.ts?.toMillis?.() || 0) - (a.ts?.toMillis?.() || 0)),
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
    const admin = api.adminEntry(source, itemId);
    if (admin) {
      const by = flagsByKey[docId(source, itemId)]?.reviewedByName;
      return '<span class="badge correction correction-green">✅ Adminrättat: ' +
        esc(admin.name + " " + admin.label + " · " + admin.setName) +
        (by ? " · av " + esc(by) : "") + '</span>';
    }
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
  api.pendingFlags = () => sortFlags(Object.values(flagsByKey)
    .filter(f => f.status === "pending" && voterUids(f).length));
  api.reviewableFlags = () => sortFlags(Object.values(flagsByKey).filter(f =>
    f.status === "accepted" || f.status === "corrected" || f.status === "rejected"));
  api.adminEntry = (source,itemId) => flagsByKey[docId(source,itemId)]?.adminCorrection || null;
  // Hela flaggdokumentet (även granskat) — sålda-kön i
  // adminpanelen läser beslutet härifrån.
  api.flagDoc = (source,itemId) => flagsByKey[docId(source,itemId)] || null;
  api.allFlags = () => Object.values(flagsByKey);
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

  // Acceptera manuell matchning: alla inloggade medlemmar
  // tills vidare (Robin 2026-12-20), aldrig egen. Reglerna
  // kontrollerar samma sak server-side.
  api.approve = async id => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    readRole();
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
      if (existing && !["rejected","corrected"].includes(existing.status) &&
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
        ...(existing?.adminCorrection ? {adminCorrection:existing.adminCorrection,reviewId:null} : {}),
      });
    });
  };

  // Atomiskt beslut + oföränderlig granskningshändelse. Rättningen
  // lagras separat från medlemmarnas förslag, så ångra kan återställa
  // exakt föregående godkända matchning utan att skriva över förslagen.
  api.reviewFlag = async (id, action, correction = null) => {
    const ctx = fbCtx();
    if (!ctx || !ctx.db || !ctx.user) throw new Error("inte inloggad");
    if (!isStaffRole(readRole())) throw new Error("bara admin eller ägare kan granska matchningsflaggor");
    if (!["accepted","rejected","corrected","undo"].includes(action)) throw new Error("okänt granskningsbeslut");
    const {doc, collection, runTransaction, serverTimestamp} = ctx.fb;
    const ref = doc(ctx.db,"matchFlags",id);
    const eventRef = doc(collection(ctx.db,"matchFlagReviews"));
    let applied = null;
    await runTransaction(ctx.db, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error("Flaggan finns inte längre.");
      const f = snap.data();
      const rawVoters = Array.isArray(f.voterUids) ? f.voterUids : [f.flaggedByUid];
      let status = action, nextCorrection = f.adminCorrection || null;
      let recipients = voterUids(f);
      if (action === "undo") {
        if (!f.reviewId) throw new Error("Inget tidigare granskningsbeslut att återställa.");
        const last = await tx.get(doc(ctx.db,"matchFlagReviews",f.reviewId));
        if (!last.exists() || last.data().action === "undo") throw new Error("Beslutet är redan återställt.");
        const prev = last.data();
        status = prev.beforeStatus;
        nextCorrection = prev.beforeCorrection || null;
        recipients = rawVoters.filter(Boolean);
      } else {
        if (f.status !== "accepted" && (f.status !== "pending" || !recipients.length))
          throw new Error("Annonsen har redan granskats eller rapporterna har återtagits.");
        if (f.status === "accepted" && action === "accepted") throw new Error("Flaggan är redan godkänd.");
        if (action === "corrected") {
          if (!correction || !Number.isInteger(correction.idProduct) || correction.idProduct <= 0)
            throw new Error("Välj ett verifierat kort i indexet.");
          nextCorrection = correction;
        }
      }
      const actorName = String(ctx.user.displayName || ctx.user.email || "Okänd").slice(0,100);
      tx.update(ref,{status,adminCorrection:nextCorrection,reviewId:eventRef.id,
        reviewedByUid:ctx.user.uid, reviewedByName:actorName, reviewedTs:serverTimestamp()});
      tx.set(eventRef,{flagId:id,source:f.source,itemId:f.itemId,title:f.title,url:f.url,
        matchName:f.matchName,matchLabel:f.matchLabel,
        action,beforeStatus:f.status,afterStatus:status,
        beforeCorrection:f.adminCorrection || null,afterCorrection:nextCorrection,
        recipients:[...new Set(recipients)],actorUid:ctx.user.uid,actorName,ts:serverTimestamp()});
      applied = {source:f.source,itemId:f.itemId,title:f.title,url:f.url,
        matchName:f.matchName,matchLabel:f.matchLabel,
        flaggedByUid:f.flaggedByUid,flaggedByName:f.flaggedByName,
        voterUids:Array.isArray(f.voterUids) ? f.voterUids : [],
        status,adminCorrection:nextCorrection,reviewId:eventRef.id,
        reviewedByUid:ctx.user.uid,reviewedByName:actorName,
        ts:f.ts || null,reviewedTs:f.reviewedTs || null};
    });
    // Beslutet gäller direkt i den egna vyn (Robin 2026-12-21:
    // korrigerad post låg kvar som potentiellt fel i listan).
    // Transaktionen är klar här, så uppdatera lokala cachen
    // optimistiskt i stället för att vänta på snapshot-lyssnaren
    // — raden lämnar "Väntar på granskning" direkt och syns
    // under Granskade. Snapshoten bekräftar samma sak strax efter.
    if (applied) {
      saveLocalDecision(id, applied);
      flagsByKey[id] = applied; emitIfChanged();
    }
  };
  // Granska en flaggad SÅLD post (Robin 2026-12-21): samma
  // matchFlags-dokument och regler som annonsflaggorna. Saknas
  // flagga (posten flaggades av systemet, inte en medlem) skapas
  // den först som väntande med admin som flaggare, sedan beslutet:
  // corrected = ny matchning, rejected = posten godkänd som den
  // är, accepted = flaggan bekräftad (hålls utanför statistiken).
  // Redan granskad post kan granskas om: den flaggas på nytt
  // (adminCorrection bevaras) och beslutet skrivs över.
  api.reviewSoldFlagged = async (item, action, correction = null) => {
    if (!isStaffRole(readRole()))
      throw new Error("bara admin eller ägare kan granska flaggade sålda");
    const id = docId("tradera", item.id);
    const existing = flagsByKey[id];
    if (existing?.status === "accepted" && action === "accepted") return;
    const needsFlag = !existing ||
      ["corrected","rejected"].includes(existing.status) ||
      (existing.status === "pending" && !voterUids(existing).length);
    if (needsFlag)
      await api.flag({source:"tradera", id:item.id, title:item.title,
        url:item.url, matchName:item.matchName,
        matchLabel:item.matchLabel}, true);
    await api.reviewFlag(id, action, correction);
  };
  api.reviewHistory = async () => {
    const ctx = fbCtx();
    if (!ctx?.user || !isStaffRole(readRole())) throw new Error("Behörighet saknas.");
    const {collection,query,orderBy,limit,getDocs} = ctx.fb;
    const snap = await getDocs(query(collection(ctx.db,"matchFlagReviews"),orderBy("ts","desc"),limit(1000)));
    return snap.docs.map(d=>({id:d.id,...d.data()}));
  };
  // Variantval i adminrättningen (Robin 2026-12-21): raden
  // läses "nummer/nummer · set · variant", t.ex.
  // "60/102 · Base Set · 1st Edition". Varianten kodas i
  // setName-suffixet ("Base Set · 1st Edition") eftersom
  // Firestore-reglernas correctionValid har hasOnly på fälten —
  // ett nytt variantfält skulle nekas server-side. Sålda-
  // statistiken (sold.js) läser suffixet och separerar varianten.
  // Bara verifierade produkter från befintlig prisindexdata får
  // väljas. Tryckbar väljare i stället för prompt-listan (Robin
  // 2026-12-21: smidigare, first edition som alternativ):
  // sökfält + variantchips + graderingschips (bolag + nummer,
  // förvalt ur rubriken) + rader "nummer · set · variant · PSA 10".
  api.pickAdminCorrection = async flag => {
    const [data, setdb] = await Promise.all([
      (async () => {
        const r = await fetch("data/manual_index.json",{cache:"no-store"});
        if (!r.ok) throw new Error("Kunde inte läsa kortindexet.");
        return r.json();
      })(),
      fetch("data/setdb.json",{cache:"no-store"})
        .then(r => r.ok ? r.json() : null).catch(() => null)]);
    const rows = mergeVerifiedRows(
      Object.entries(data.cards || {}), setdb);
    const pcPrices = data.pricecharting?.prices || {};
    const toCorrection = (c, variant, grading) => {
      const [name,setName,label,idProduct,trendEur,avg30Eur,trendHoloEur,avg30HoloEur,cardImage,cardImageStandard]=c.entry;
      const num = x => typeof x === "number" && Number.isFinite(x) ? x : null;
      return {name,
        setName: setName + (variant ? " · " + variant : "") +
          (grading ? " · " + grading : ""),
        label,setId:c.setId,idProduct,trendEur:num(trendEur),avg30Eur:num(avg30Eur),
        trendHoloEur:num(trendHoloEur),avg30HoloEur:num(avg30HoloEur),
        cardImage:/^https:\/\//i.test(cardImage||"")?String(cardImage).slice(0,500):null,
        cardImageStandard:!!cardImageStandard};
    };
    const all = rows.filter(([,v]) => Number.isInteger(v[3]) && v[3] > 0)
      .map(([k,v]) => ({key:k,setId:k.split("|")[0],name:v[0],
        setName:v[1],label:v[2],idProduct:v[3],entry:v,
        pc:!!pcPrices[k]}));
    const exactFirst = setCandidates(rows, flag, pcPrices);
    return new Promise(resolve => {
      let variant = variantFromTitle(flag && flag.title);
      const preGrade = gradeFromTitle(flag && flag.title) ||
        gradeFromTitle(flag && flag.grade);
      let gradingCompany = preGrade ? preGrade.company : "";
      let gradingGrade = preGrade ? preGrade.grade : "";
      const grading = () => gradeLabel(gradingCompany, gradingGrade);
      const dlg = document.createElement("dialog");
      dlg.className = "admin-picker";
      dlg.innerHTML =
        `<div class="admin-picker-head"><strong>Korrigera matchning</strong>` +
        `<button type="button" class="admin-picker-close" aria-label="Stäng">✕</button></div>` +
        `<div class="admin-picker-sub">${esc(flag?.title || "")}</div>` +
        `<input type="search" class="admin-picker-search" ` +
        `placeholder="Sök nummer, namn eller set — t.ex. 60/102" ` +
        `aria-label="Sök kort">` +
        `<div class="admin-picker-variants" role="group" aria-label="Variant"></div>` +
        `<div class="admin-picker-variants admin-picker-grading" role="group" aria-label="Graderingsbolag"></div>` +
        `<div class="admin-picker-variants admin-picker-grades" role="group" aria-label="Graderingsnummer"></div>` +
        `<div class="admin-picker-list"></div>`;
      document.body.append(dlg);
      const search = dlg.querySelector(".admin-picker-search");
      const chips = dlg.querySelector(".admin-picker-variants");
      const gradingChips = dlg.querySelector(".admin-picker-grading");
      const gradeChips = dlg.querySelector(".admin-picker-grades");
      const list = dlg.querySelector(".admin-picker-list");
      const done = value => { dlg.close(); dlg.remove(); resolve(value); };
      dlg.querySelector(".admin-picker-close")
        .addEventListener("click", () => done(null));
      dlg.addEventListener("cancel", e => { e.preventDefault(); done(null); });
      const renderChips = () => {
        chips.replaceChildren();
        for (const v of VARIANTS) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "admin-picker-chip" + (v === variant ? " active" : "");
          b.textContent = v || "Standard";
          b.setAttribute("aria-pressed", String(v === variant));
          b.addEventListener("click", () => { variant = v; renderChips(); renderList(); });
          chips.append(b);
        }
      };
      const renderGrading = () => {
        gradingChips.replaceChildren();
        for (const co of ["", ...GRADING_COMPANIES]) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "admin-picker-chip" +
            (co === gradingCompany ? " active" : "");
          b.textContent = co || "Ograderat";
          b.setAttribute("aria-pressed", String(co === gradingCompany));
          b.addEventListener("click", () => {
            gradingCompany = co;
            if (!co) gradingGrade = "";
            else if (!gradingGrade) gradingGrade = "10";
            renderGrading(); renderList();
          });
          gradingChips.append(b);
        }
        gradeChips.replaceChildren();
        gradeChips.style.display = gradingCompany ? "" : "none";
        if (!gradingCompany) return;
        for (const g of GRADES) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "admin-picker-chip" +
            (g === gradingGrade ? " active" : "");
          b.textContent = g;
          b.setAttribute("aria-pressed", String(g === gradingGrade));
          b.addEventListener("click", () => {
            gradingGrade = g; renderGrading(); renderList();
          });
          gradeChips.append(b);
        }
      };
      const renderList = () => {
        const q = normKey(search.value)
          .replace(/\b(psa|cgc|bgs|beckett|sgc|tag|ace|ars|pca|mnt|gma|rauk)\s*(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)?\b/g, " ")
          .replace(/\b(1st edition|first edition|shadowless|reverse holo|non holo|stamped)\b/g, " ")
          .replace(/\s+/g, " ").trim();
        let shown;
        if (!q) shown = exactFirst.slice(0, 30);
        else {
          const parts = q.split(" ");
          shown = all.filter(c => {
            const hay = normKey(c.label + " " + c.name + " " + c.setName);
            return parts.every(part => hay.includes(part));
          }).sort((a,b) =>
            (normKey(b.label) === q) - (normKey(a.label) === q) ||
            String(a.setName).localeCompare(String(b.setName)))
            .slice(0, 30);
        }
        list.replaceChildren();
        if (!shown.length) {
          const p = document.createElement("p");
          p.className = "admin-picker-empty";
          p.textContent = "Ingen verifierad träff — sök nummer, namn eller set.";
          list.append(p); return;
        }
        for (const c of shown) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "admin-picker-row";
          b.innerHTML =
            `<strong>${esc(c.label)} · ${esc(c.setName)}` +
            `${variant ? " · " + esc(variant) : ""}` +
            `${grading() ? " · " + esc(grading()) : ""}</strong>` +
            `<span>${esc(c.name)} · PriceCharting: ` +
            `${c.pc ? "pris finns" : "pris hämtas"}</span>`;
          b.addEventListener("click", () =>
            done(toCorrection(c, variant, grading())));
          list.append(b);
        }
      };
      search.addEventListener("input", () => {
        // Variantord i sökningen sätter chippen: "60/102 1st"
        const v = variantFromTitle(search.value);
        if (v && v !== variant) { variant = v; renderChips(); }
        const g = gradeFromTitle(search.value);
        if (g && (g.company !== gradingCompany || g.grade !== gradingGrade)) {
          gradingCompany = g.company; gradingGrade = g.grade;
          renderGrading();
        }
        renderList();
      });
      renderChips(); renderGrading(); renderList();
      dlg.showModal();
      search.focus();
    });
  };
  function emitIfChanged() {
    const sig = Object.values(byKey).map(c =>
        docId(c.source, c.itemId) + ":" + c.label + ":" +
        (c.acceptedByUid || "") + ":" + approvalsOf(c).length + ":" +
        c.trendEur + ":" + c.name).sort().join("|") + "#" +
      Object.values(flagsByKey).map(f =>
        docId(f.source, f.itemId) + ":" + f.status + ":" +
        (f.reviewId || f.reviewedByUid || "") + ":" + voterUids(f).sort().join(",")).sort().join("|") + "#" + readRole() + "#" + (meUid || "");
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
    // Egna beslut gäller direkt, även före första snapshoten.
    for (const [id, local] of Object.entries(loadLocalDecisions()))
      if (local && ["accepted","rejected","corrected"].includes(local.status))
        flagsByKey[id] = local;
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
        const localDecisions = loadLocalDecisions();
        flagsByKey = {};
        for (const d of snap.docs) {
          const f = d.data();
          if (!["pending", "accepted", "rejected","corrected"].includes(f.status))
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
            status: f.status, ts:f.ts, reviewedTs:f.reviewedTs,
            reviewId:str(f.reviewId,128) || null,
            adminCorrection:f.adminCorrection && typeof f.adminCorrection === "object" ? {
              ...f.adminCorrection,
              cardImage:/^https:\/\//i.test(f.adminCorrection.cardImage||"") ? f.adminCorrection.cardImage : null
            } : null,
            reviewedByUid: str(f.reviewedByUid, 128) || null,
            reviewedByName: str(f.reviewedByName, 100) || null,
          };
          if (d.id !== docId(flag.source, flag.itemId)) continue;
          const local = localDecisions[d.id];
          if (local?.reviewId && flag.reviewId !== local.reviewId &&
              flag.status === "pending") {
            // Äldre pending-version efter eget beslut: beslutet
            // vinner, posten ska inte tillbaka i väntelistan.
            flagsByKey[d.id] = {...flag, status: local.status,
              adminCorrection: local.adminCorrection || flag.adminCorrection,
              reviewId: local.reviewId, voterUids: [],
              reviewedByUid: local.reviewedByUid || null,
              reviewedByName: local.reviewedByName || null};
          } else {
            if (local && flag.reviewId === local.reviewId)
              clearLocalDecision(d.id);
            flagsByKey[d.id] = flag;
          }
        }
        // Beslut vars dokument saknas i snapshoten (limit 1000)
        // gäller ändå lokalt tills servern visar dem.
        for (const [id, local] of Object.entries(localDecisions))
          if (!flagsByKey[id] && local &&
              ["accepted","rejected","corrected"].includes(local.status) &&
              Date.now() - (local.decidedAt || 0) < 7 * 24 * 3600 * 1000)
            flagsByKey[id] = local;
        emitIfChanged();
      },
      () => { /* regler ej publicerade än: flaggor avstängda tyst */ }));
    // En notis per beslut och konto/enhet. Servern begränsar läsning
    // till mottagarna i händelsen. Ingen pushserver eller betaltjänst.
    if (typeof ctx.fb.where === "function") {
      const uid = ctx.user.uid;
      unsubs.push(onSnapshot(query(collection(ctx.db,"matchFlagReviews"),
        ctx.fb.where("recipients","array-contains",uid),limit(1000)), snap => {
          if (fbCtx()?.user?.uid !== uid || !window.PokeNotices) return;
          const key = "poke-review-seen:"+uid;
          let seen;
          try { seen = new Set(JSON.parse(localStorage.getItem(key)||"[]")); } catch { seen = new Set(); }
          const events = snap.docs.filter(d=>!seen.has(d.id)).sort((a,b)=>
            (a.data().ts?.toMillis?.()||0)-(b.data().ts?.toMillis?.()||0));
          for (const d of events) {
            const n = reviewNotice(d.data());
            window.PokeNotices.add(n.title,n.body,n.url);
            seen.add(d.id);
          }
          try {localStorage.setItem(key,JSON.stringify([...seen].slice(-2000)));} catch {}
        },()=>{}));
    }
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
    "(se firestore.rules i repot) för acceptans/flaggor.";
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
      const undo = reviewBtn.dataset.matchFlagReview === "undo";
      if (!confirm(accept
          ? "Godkänn flaggan? Matchningen markeras felaktig och pris/maxbud döljs hos alla tills den rättas."
          : undo ? "Återställ senaste granskningsbeslut?" : "Avvisa flaggan? Matchningen gäller som förut.")) return;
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
