const $ = id => document.getElementById(id);
const kr = n => n == null ? "–" : n.toLocaleString("sv-SE") + " kr";
const KIND = {graded:"Graderat", ungraded:"Ograderat", sealed:"Förseglat", lot:"Lot/samling", uncertain:"Osäkert"};
const METHOD = {"promo-code":"promo", number:"nummer/set", promo:"promo", "set+number":"set+nummer", "set+name":"set+namn", name:"namn", manual:"manuellt av dig"};
let cards = [];
// Slutpriser per annons-id från Tradera pricing/sold-items
// (data/today.json: finalPrices), för avslutade kort.
let finalPrices = {};
const PAGE = 60;
let shown = PAGE;

// Märkningar intressant/ointressant sparas i localStorage per annons-id,
// så de överlever omladdning och nya datahämtningar samma dag.
// Vy: "all" (ointressanta dolda), "interested" och "uninterested"
// (båda sorterade på sluttid, närmast först), "ended" (märkta avslutade).
// Datahämtningen tar bara aktiva auktioner, så en avslutad annons
// försvinner ur today.json vid nästa hämtning. Därför sparas en kopia
// av varje märkt kort (markedCards) — annars töms Avslutade-fliken
// inom en halvtimme. Kopian uppdateras vid varje laddning så länge
// annonsen finns kvar i datan; priset i Avslutade är alltså sista
// hämtade bud före avslut, inte garanterat slutpris. Avmärkning i
// Avslutade raderar kopian (och skickbetyget följer med kopian).
const MARKS_KEY = "pokemon-tradera-marks-v1";
const MARKED_CARDS_KEY = "pokemon-tradera-marked-cards-v1";
let view = "all";
let marks = {};
let markedCards = {};
try { marks = JSON.parse(localStorage.getItem(MARKS_KEY)) || {}; } catch { marks = {}; }
try { markedCards = JSON.parse(localStorage.getItem(MARKED_CARDS_KEY)) || {}; } catch { markedCards = {}; }
function cardKey(c){ return String(c.id ?? c.url ?? c.title); }
function markOf(c){ return marks[cardKey(c)] || ""; }
function saveMarks(){
  try { localStorage.setItem(MARKS_KEY, JSON.stringify(marks)); } catch {}
  try { localStorage.setItem(MARKED_CARDS_KEY, JSON.stringify(markedCards)); } catch {}
}
// Manuella matchningar: Robin trycker på felmatchningsflaggan och
// skriver kortnummer/set själv. Sparas i localStorage per annons-id
// (med kopia av kortet, så korrigerade ligger kvar i Felmatchade-
// fliken även efter avslut/dataförsvinnande). Pris/maxbud räknas om
// från den manuella Cardmarket-produkten.
const MANUAL_KEY = "pokemon-tradera-manual-matches-v1";
let manualMatches = {};
let eurSek = 11;
try { manualMatches = JSON.parse(localStorage.getItem(MANUAL_KEY)) || {}; } catch { manualMatches = {}; }
function manualOf(c){ return manualMatches[cardKey(c)] || null; }
function saveManual(){
  try { localStorage.setItem(MANUAL_KEY, JSON.stringify(manualMatches)); } catch {}
}
function applyManual(c){
  const m = manualOf(c);
  if (!m) return c;
  const holo = /holo/i.test(c.title || "");
  const trend = holo && m.trendHoloEur ? m.trendHoloEur : m.trendEur;
  const avg30 = holo && m.trendHoloEur ? m.avg30HoloEur : m.avg30Eur;
  c.cardmarket = {name:m.name, setName:m.setName, setId:m.setId,
    cardNumber:m.label, method:"manual", candidates:1,
    confidence:"exact", productMatch:"manual", idProduct:m.idProduct,
    trendEur:trend, avg30Eur:avg30};
  const eur = avg30 || trend;
  c.normalPriceSek = eur ? Math.round(eur * eurSek) : null;
  c.diffPct = (c.currentPriceSek != null && c.normalPriceSek)
    ? Math.round((c.currentPriceSek / c.normalPriceSek - 1) * 100) : null;
  c.suspect = null;
  if (m.cardImage) { c.cardImage = m.cardImage;
    c.cardImageStandard = !!m.cardImageStandard; c.cardImageFallback = null; }
  const eligible = c.kind === "ungraded" && c.normalPriceSek;
  c.maxBidSek = eligible
    ? Math.floor(c.normalPriceSek / 1.35 - (c.shippingSek || 0)) : null;
  if (c.maxBidSek <= 0) c.maxBidSek = null;
  c.maxBidExclShipping = !!(c.maxBidSek && c.shippingSek == null);
  return c;
}
function applyAllManual(){
  for (const c of cards) applyManual(c);
  for (const c of Object.values(markedCards)) if (c) applyManual(c);
}
// Favoriter: stjärnan på bilden lägger kortet som sökord. Vid ny
// datahämtning/laddning jämförs nya annonser (id som inte setts förut)
// mot favoritsökorden; träff ger notis i sidan + webbläsarnotis om
// tillstånd getts. Allt sparas i localStorage per enhet.
const FAV_KEY = "pokemon-tradera-favorites-v1";
const SEEN_KEY = "pokemon-tradera-seen-ids-v1";
let favorites = [];
try { favorites = JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { favorites = []; }
function saveFavorites(){
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favorites)); } catch {}
}
function favoriteKeyword(c){
  const cm = c.cardmarket;
  if (cm && cm.name) return [cm.name, cm.cardNumber, cm.setName]
    .filter(Boolean).join(" ");
  return c.title;
}
function keywordMatches(keyword, c){
  const hay = normText([c.title, c.cardmarket?.name, c.cardmarket?.setName,
    c.cardmarket?.cardNumber].filter(Boolean).join(" "));
  const tokens = normText(keyword).split(" ").filter(t => t.length > 1);
  return tokens.length && tokens.every(t => hay.split(" ").includes(t) ||
    hay.replace(/ /g, "").includes(t));
}
function isFavorite(c){
  return favorites.some(f => keywordMatches(f.keyword, c));
}
function toggleFavorite(c){
  const keyword = favoriteKeyword(c);
  const i = favorites.findIndex(f =>
    normText(f.keyword) === normText(keyword));
  if (i >= 0) favorites.splice(i, 1);
  else {
    favorites.push({keyword, addedAt: Date.now()});
    if (window.Notification && Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
  }
  saveFavorites(); render();
}
function checkFavoriteNotifications(){
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)); } catch {}
  const ids = cards.map(cardKey);
  const fresh = seen ? cards.filter(c => !seen.includes(cardKey(c))) : [];
  try { localStorage.setItem(SEEN_KEY,
    JSON.stringify([...new Set([...(seen || []), ...ids])].slice(-5000))); }
  catch {}
  if (!seen || !favorites.length) return;
  const hits = fresh.filter(c => isFavorite(c) &&
    new Date(c.endDate) > Date.now());
  if (!hits.length) return;
  const box = $("favNotice");
  box.hidden = false;
  box.innerHTML = `★ <strong>${hits.length} ny${hits.length > 1 ? "a" : ""} favoritannons${hits.length > 1 ? "er" : ""}:</strong> ` +
    hits.map(c => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>`).join(" · ") +
    ` <button type="button" id="favNoticeClose">Stäng</button>`;
  $("favNoticeClose").addEventListener("click", () => { box.hidden = true; });
  if (window.Notification && Notification.permission === "granted")
    new Notification("Ny favoritannons på Tradera",
      {body: hits.map(c => c.title).join("\n")});
}
// Dagens kort plus sparade märkta kort som avslutats och lämnat datan.
// Bara avslutade tas med ur kopiorna: ett märkt kort som försvinner
// före sluttid (borttagen annons) ska inte låtsas vara pågående.
function visibleCards(){
  const alive = new Set(cards.map(cardKey));
  const now = Date.now();
  const extra = Object.values(markedCards).filter(c =>
    c && markOf(c) && !alive.has(cardKey(c)) && new Date(c.endDate) <= now);
  const seen = new Set(extra.map(cardKey));
  // Manuellt korrigerade kort ligger kvar i Felmatchade även efter
  // att annonsen lämnat datan (kopia sparad i den manuella matchningen).
  for (const m of Object.values(manualMatches)) {
    const c = m && m.card;
    if (c && !alive.has(cardKey(c)) && !seen.has(cardKey(c)))
      extra.push(applyManual({...c}));
  }
  return cards.concat(extra);
}
// Skickbetyg per annons, sparas i localStorage precis som märkningarna.
// Cardmarkets prisguide har ingen skickuppdelning (bara trend/avg/low),
// så satt betyg justerar trendpriset med en skickfaktor (andel av
// trendpriset). Faktorerna är tumregler, inte Cardmarket-data, och
// markeras som skickjusterade på kortet.
const CONDITIONS = [
  ["poor","Poor",0.25],["played","Played",0.40],
  ["light-played","Light Played",0.55],["good","Good",0.70],
  ["excellent","Excellent",0.85],["near-mint","Near Mint",0.95],
  ["mint","Mint",1.00],
];
const CONDITION_LABEL = Object.fromEntries(CONDITIONS.map(([v,label]) => [v,label]));
const CONDITION_FACTOR = Object.fromEntries(CONDITIONS.map(([v,,f]) => [v,f]));
const CONDITIONS_KEY = "pokemon-tradera-conditions-v1";
let conditions = {};
try { conditions = JSON.parse(localStorage.getItem(CONDITIONS_KEY)) || {}; } catch { conditions = {}; }
function conditionOf(c){ const v = conditions[cardKey(c)]; return CONDITION_LABEL[v] ? v : ""; }
// Skickjusterat marknadspris: trendpris x skickfaktor när betyg satt,
// annars trendpriset som det är. Maxbud/vinst räknas på detta pris.
function effectivePriceSek(c){
  if (c.normalPriceSek == null) return null;
  const cond = conditionOf(c);
  return cond ? Math.round(c.normalPriceSek * CONDITION_FACTOR[cond])
    : c.normalPriceSek;
}
function effectiveDiffPct(c){
  const price = effectivePriceSek(c);
  if (!price || c.currentPriceSek == null) return c.diffPct ?? null;
  return Math.round((c.currentPriceSek / price - 1) * 100);
}
// Effektivt maxbud (35 % profit) som kortet visar: skickjusterat,
// frakt avdragen när känd, annars EXKLUSIVE FRAKT. null = frakten
// äter hela marginalen eller ingen exakt jämförelse finns.
function maxBidFor(c){
  if (!verifiedComparison(c)) return null;
  const eff = effectivePriceSek(c);
  if (!eff) return null;
  let mb = (typeof c.maxBidSek === "object" && c.maxBidSek)
    ? c.maxBidSek.low : c.maxBidSek;
  const exclShip = mb ? (c.maxBidExclShipping || c.shippingSek == null)
    : c.shippingSek == null;
  if (!mb && exclShip) mb = Math.floor(eff / 1.35);
  if (conditionOf(c)) mb = Math.floor(eff / 1.35 - (exclShip ? 0 : (c.shippingSek || 0)));
  return mb > 0 ? {mb, exclShip: !!exclShip} : null;
}
function saveConditions(){
  try { localStorage.setItem(CONDITIONS_KEY, JSON.stringify(conditions)); } catch {}
}
function setCondition(c, value){
  const k = cardKey(c);
  if (CONDITION_LABEL[value]) conditions[k] = value; else delete conditions[k];
  saveConditions(); render();
}
function setMark(c, mark){
  const k = cardKey(c);
  if (marks[k] === mark) { delete marks[k]; delete markedCards[k]; } // klick igen = ångra märkning
  else { marks[k] = mark; markedCards[k] = c; }
  saveMarks(); shown = PAGE; render();
}
function updateMarkCounts(){
  let ni = 0, nu = 0, ne = 0, nm = 0;
  const now = Date.now();
  for (const c of visibleCards()) {
    const m = markOf(c);
    const ended = new Date(c.endDate) <= now;
    // Felmatchade: misstänkta + manuellt korrigerade, även korrigerade.
    if (c.suspect || manualOf(c)) nm++;
    // Märkta avslutade hör hemma i Avslutade-fliken, ingen annanstans.
    if (ended && m) ne++;
    else if (m === "interested") ni++;
    else if (m === "uninterested") nu++;
  }
  $("nInterested").textContent = ni;
  $("nUninterested").textContent = nu;
  $("nEnded").textContent = ne;
  $("nMismatched").textContent = nm;
  $("nFavorites").textContent = favorites.length;
}

function timeLeft(end){
  const ms = new Date(end) - Date.now();
  if (ms <= 0) return "Avslutad";
  const s = Math.floor(ms/1000), m = Math.floor(s/60), h = Math.floor(m/60);
  if (h) return `${h} h ${m%60} min ${s%60} s kvar`;
  if (m) return `${m} min ${s%60} s kvar`;
  return `${s} s kvar`;
}
function esc(s){const d=document.createElement("div");d.textContent=s??"";return d.innerHTML.replace(/"/g,"&quot;")}
// Kortbild först (TCGdex), sedan samma kort hos pokemontcg.io om TCGdex
// bildserver ligger nere (503 vid kontroll 2026-12-16), sist Tradera-
// thumbnail. Säljarens foto finns alltid via Tradera-länken.
function altCardImage(src){
  const m = /^https:\/\/assets\.tcgdex\.net\/en\/[^/]+\/([^/]+)\/([^/]+)\/high\.webp$/.exec(src || "");
  if (!m) return null;
  let set = decodeURIComponent(m[1]), num = decodeURIComponent(m[2]);
  // Set där TCGdex-id inte motsvarar pokemontcg.io-id: gissa inte,
  // då är Traderas thumbnail ärligare än ett möjligt felkort.
  if (/^(20|30|tk-|jumbo|fut|mee$|mfb$|sp$|wp$|xya$|cel25cc$|rc$|sv10\.5)/.test(set)) return null;
  const special = {"swsh10.5":"pgo", "swsh4.5sv":"swsh45sv"};
  set = special[set] || set.replace(/\.5/g, "pt5").replace(/^(sv|me)0(\d)/, "$1$2");
  if (/^\d+$/.test(num)) num = String(parseInt(num, 10));
  return `https://images.pokemontcg.io/${set}/${num}_hires.png`;
}
function imgFallback(img){
  // Vintage-standardbild (CardCorpus AVIF) -> TCGdex-reserv. Aldrig
  // pokemontcg.io för dessa set: deras skanningar är 1st edition.
  if (img.dataset.fallback && !img.dataset.triedFallback) {
    img.dataset.triedFallback = "1"; img.src = img.dataset.fallback; return;
  }
  if (!img.dataset.triedAlt && !img.dataset.standard) {
    img.dataset.triedAlt = "1";
    const alt = altCardImage(img.dataset.card || img.src);
    if (alt) { img.src = alt; return; }
  }
  const thumb = img.dataset.thumb;
  if (thumb && !img.dataset.triedThumb) {
    img.dataset.triedThumb = "1"; img.src = thumb;
    img.classList.remove("cardimg"); img.classList.add("thumb"); return;
  }
  img.outerHTML = `<div class="noimg">🃏</div>`;
}

// Samma nyckel som fetch.py: id först, annars namn.
function sellerKey(c){
  if (c.sellerId != null) return "id:" + c.sellerId;
  if (c.seller) return "name:" + c.seller.trim().toLowerCase();
  return "";
}
function fillSellers(){
  const counts = new Map();
  for (const c of cards) {
    const k = sellerKey(c);
    if (!k) continue;
    const e = counts.get(k) || {name: c.seller || ("Säljare " + c.sellerId), n: 0};
    e.n++; counts.set(k, e);
  }
  // Bara säljare med minst 2 auktioner idag i listan (annars tusentals
  // rader); enstaka säljare nås via säljarnamnet på kortet/sökningen.
  const opts = [...counts.entries()].filter(([,e]) => e.n >= 2)
    .sort((a,b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name, "sv"));
  $("seller").innerHTML = `<option value="">Alla säljare (${counts.size})</option>` +
    opts.map(([k,e]) => `<option value="${esc(k)}">${esc(e.name)} (${e.n} st)</option>`).join("");
}
function filterSeller(key){
  const sel = $("seller");
  if (key && ![...sel.options].some(o => o.value === key)) {
    const c = cards.find(x => sellerKey(x) === key);
    const o = document.createElement("option");
    o.value = key;
    o.textContent = `${c?.seller || "Säljare"} (${c?.sellerCount ?? 1} st)`;
    sel.appendChild(o);
  }
  sel.value = key; shown = PAGE; render();
  window.scrollTo({top: 0, behavior: "smooth"});
}

function verifiedComparison(c) {
  const cm=c.cardmarket;
  return !!cm && cm.confidence==="exact" && Number.isInteger(cm.idProduct) &&
    (cm.candidates===1 || cm.productMatch==="verified-id" || cm.productMatch==="manual") && c.kind==="ungraded" && !c.suspect;
}
// --- Manuell ommatchning -------------------------------------------------
// Inmatning: "4/102", "Base Set 4", "Charizard 4/102", "SVP 85",
// "SWSH039". Slås upp i setdb (set/kort) + manual_index (Cardmarket-
// produkt/pris, byggs av fetch.py). Flera träffar -> välj i listan.
let setdbCache = null, manualIndexCache = null;
function normText(s){
  return (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function lidKey(lid){
  const l = normText(lid).replace(/ /g, "");
  const m = /^([a-z]*)0*(\d+)$/.exec(l);
  return m ? m[1] + m[2] : l;
}
async function loadManualData(){
  if (!setdbCache) {
    const [a, b] = await Promise.all([
      fetch("data/setdb.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch("data/manual_index.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    ]);
    setdbCache = a.sets; manualIndexCache = b.cards;
  }
  return [setdbCache, manualIndexCache];
}
function resolveManualInput(input, sets){
  const text = " " + normText(input) + " ";
  const hits = [];
  const add = (s, lid, name) => {
    if (!hits.some(h => h.set.id === s.id && lidKey(h.lid) === lidKey(lid)))
      hits.push({set:s, lid, name});
  };
  // Promokod: SVP 85, 85 SVP, SWSH039, SM110 ...
  const promoSets = {svp:"svp", mep:"mep", swsh:"swshp", sm:"smp",
                     xy:"xyp", bw:"bwp", dp:"dpp", hgss:"hgssp"};
  const pm = /\b(svp|mep|swsh|hgss|sm|xy|bw|dp)\s?-?\s?0*(\d{1,3})\b/i.exec(input)
          || /\b0*(\d{1,3})\s?(svp|mep)\b/i.exec(input);
  if (pm) {
    const code = (isNaN(pm[1]) ? pm[1] : pm[2]).toLowerCase();
    const num = isNaN(pm[1]) ? pm[2] : pm[1];
    const s = sets.find(x => x.id === promoSets[code]);
    if (s) for (const [lid, name] of s.cards)
      if (lidKey(lid) === lidKey(num) || lidKey(lid) === lidKey(code + num))
        add(s, lid, name);
    if (hits.length) return hits;
  }
  // Nummer/setstorlek: 4/102 (ev. med set-/kortnamn för att skilja åt)
  const fm = /\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*(\d{2,3})\b/.exec(input);
  if (fm) {
    for (const s of sets) {
      if (s.official !== Number(fm[2])) continue;
      for (const [lid, name] of s.cards)
        if (lidKey(lid) === lidKey(fm[1])) add(s, lid, name);
    }
    // Alla alternativ med samma nummer/setstorlek listas numrerade
    // (max 15 i setdb, t.ex. 1/30) — mest relevanta först, men inget
    // döljs av namnmatchningen.
    const score = h =>
      (text.includes(" " + normText(h.set.name) + " ") ? 2 : 0) +
      (text.includes(" " + normText(h.name) + " ") ? 1 : 0);
    return hits.sort((a, b) => score(b) - score(a));
  }
  // Setnamn + nummer: "Base Set 4"
  const byLen = [...sets].sort((a,b) => normText(b.name).length - normText(a.name).length);
  for (const s of byLen) {
    const sn = normText(s.name);
    if (sn.length < 4 || !text.includes(" " + sn + " ")) continue;
    const rest = text.replace(" " + sn + " ", " ");
    const nums = rest.match(/\b[a-z]{0,4}\d{1,3}\b/g) || [];
    for (const [lid, name] of s.cards)
      if (nums.some(n => lidKey(n) === lidKey(lid))) add(s, lid, name);
    if (hits.length) return hits;
    // Setnamn + kortnamn: alla kort med namnet i setet listas
    // numrerade, även om det finns flera varianter/nummer.
    for (const [lid, name] of s.cards)
      if (text.includes(" " + normText(name) + " ")) add(s, lid, name);
    return hits;
  }
  return hits;
}
// Sista reserv: alla kort med exakt samma namn i alla set (Pikachu har
// 150 st) — visas numrerade upp till taket i prompten, med totalantal.
function nameCandidates(name, sets, title){
  const target = normText(name);
  if (!target) return [];
  const text = " " + normText(title) + " ";
  const hits = [];
  for (const s of sets)
    for (const [lid, n] of s.cards)
      if (normText(n) === target) hits.push({set:s, lid, name:n});
  const score = h => text.includes(" " + normText(h.set.name) + " ") ? 1 : 0;
  return hits.sort((a, b) => score(b) - score(a));
}
async function manualMatchPrompt(c){
  const existing = manualOf(c);
  const key = cardKey(c);
  let sets, index;
  try { [sets, index] = await loadManualData(); }
  catch (e) { alert("Kunde inte ladda setdatabasen (" + e.message + ")."); return; }
  // Direkt till alternativlistan: alternativen härleds från annonsens
  // titel/nuvarande matchning — ingen första tom prompt-ruta.
  const cm = c.cardmarket || {};
  const seeds = [existing?.input, c.title,
    [cm.name, cm.cardNumber, cm.setName].filter(Boolean).join(" "),
    [cm.cardNumber, cm.setName].filter(Boolean).join(" ")];
  let hits = [], input = c.title || "";
  for (const seed of seeds) {
    if (!seed) continue;
    hits = resolveManualInput(seed, sets);
    if (hits.length) { input = seed; break; }
  }
  if (!hits.length) {
    const fm = /\b[A-Za-z]{0,4}\d{1,3}\s*\/\s*\d{2,3}\b/.exec(c.title || "");
    if (fm) { hits = resolveManualInput(fm[0], sets); input = fm[0]; }
  }
  if (!hits.length && cm.name) {
    hits = nameCandidates(cm.name, sets, c.title);
    if (hits.length) input = cm.name;
  }
  const removeNote = existing
    ? `\nNuvarande manuell matchning: ${existing.name} · ${existing.setName} ${existing.label}. Skriv "ta bort" för att ta bort den.`
    : "";
  let picked = null;
  while (!picked) {
    if (!hits.length) {
      const typed = prompt(
        "Hittade inga alternativ från annonsen. Skriv kortnummer/set " +
        "för rätt kort, t.ex. 4/102 eller Base Set 4 eller SVP 85." + removeNote, "");
      if (typed == null) return;
      if (/^ta bort$/i.test(typed.trim()) && existing) {
        delete manualMatches[key]; saveManual();
        location.reload(); return;
      }
      hits = resolveManualInput(typed, sets); input = typed;
      if (!hits.length)
        alert(`Hittade inget kort för "${typed}". Prova t.ex. 4/102 eller Base Set 4.`);
      continue;
    }
    // Alla alternativ listas numrerade, upp till 20 åt gången; finns
    // det fler (t.ex. samma namn i många set) visas totalantalet och
    // man smalnar av med eget kortnummer/set i samma ruta.
    const shownHits = hits.slice(0, 20);
    const list = shownHits.map((h,i) =>
      `${i+1}. ${h.name} · ${h.set.name} ${h.lid}/${h.set.official ?? "?"}`).join("\n");
    const moreNote = hits.length > shownHits.length
      ? `\nVisar ${shownHits.length} av ${hits.length} alternativ — skriv kortnummer/set för att smalna av.`
      : "";
    // Det räcker att skriva bara numret (1, 2, ...). Även "1." eller
    // hela raden accepteras. Saknas rätt kort går det att skriva eget
    // kortnummer/set direkt i samma ruta.
    const choice = prompt(
      `Välj rätt kort — skriv bara numret (1–${shownHits.length}), t.ex. 1:\n${list}` +
      moreNote +
      `\n\nSaknas rätt kort? Skriv eget kortnummer/set, t.ex. 4/102.` + removeNote,
      "1");
    if (choice == null) return;
    const t = choice.trim();
    if (/^ta bort$/i.test(t) && existing) {
      delete manualMatches[key]; saveManual();
      location.reload(); return;
    }
    const pure = /^(\d{1,3})\.?$/.exec(t) || /^(\d{1,3})\.\s+\S/.exec(t);
    if (pure && shownHits[Number(pure[1]) - 1]) { picked = shownHits[Number(pure[1]) - 1]; break; }
    const nt = normText(t);
    const named = shownHits.filter(h => nt && nt.includes(normText(h.name)) &&
      nt.includes(normText(h.set.name)));
    if (named.length === 1) { picked = named[0]; break; }
    const next = resolveManualInput(t, sets);
    if (next.length) { hits = next; input = t; }
    else alert(`Skriv bara numret 1–${shownHits.length}, t.ex. 1 — eller ett kortnummer/set som 4/102.`);
  }
  const h = picked;
  const entry = index[`${h.set.id}|${lidKey(h.lid)}`];
  if (!entry) {
    alert(`${h.name} · ${h.set.name} ${h.lid} hittades, men saknar Cardmarket-pris i indexet.`);
    return;
  }
  const [name, setName, label, idProduct, trendEur, avg30Eur,
         trendHoloEur, avg30HoloEur, cardImage, cardImageStandard] = entry;
  manualMatches[key] = {input: String(input).trim(), name, setName, setId:h.set.id,
    label, idProduct, trendEur, avg30Eur, trendHoloEur, avg30HoloEur,
    cardImage, cardImageStandard, card:{...c, suspect:c.suspect}};
  saveManual();
  applyManual(c);
  if (markedCards[key]) { markedCards[key] = c; saveMarks(); }
  render();
}
function render(){
  const q = $("q").value.toLowerCase(), kind = $("kind").value,
        only = $("onlyMatched").checked, sort = $("sort").value,
        hideOver = $("hideOverMaxbid").checked,
        seller = $("seller").value, condition = $("condition").value;
  updateMarkCounts();
  let list = visibleCards().filter(c =>
    // Huvudlistan döljer ointressanta och alla avslutade (märkta
    // avslutade syns bara i Avslutade); märkta vyer visar bara sina egna.
    (view === "all" ? markOf(c) !== "uninterested" &&
        new Date(c.endDate) > Date.now()
      : view === "ended" ? !!markOf(c) && new Date(c.endDate) <= Date.now()
      : view === "mismatched" ? !!(c.suspect || manualOf(c))
      : view === "favorites" ? isFavorite(c) &&
          new Date(c.endDate) > Date.now()
      : markOf(c) === view && new Date(c.endDate) > Date.now()) &&
    (!q || c.title.toLowerCase().includes(q) ||
      (c.seller || "").toLowerCase().includes(q)) &&
    (!kind || c.kind === kind) &&
    (!seller || sellerKey(c) === seller) &&
    (!condition || (condition === "unrated" ? !conditionOf(c)
      : conditionOf(c) === condition)) &&
    (!only || (verifiedComparison(c) && c.normalPriceSek != null && !c.suspect)) &&
    // Dölj annonser som äter upp maxbudet: budet redan över maxbudet
    // ELLER frakten äter hela 35 %-marginalen (maxbud saknas trots
    // exakt matchning). Tidigare kollades bara bud > maxbud, så
    // frakt-ätarna (maxBidSek=null i datan) blev kvar och kryssrutan
    // såg verkningslös ut.
    (!hideOver || !(verifiedComparison(c) &&
      (!maxBidFor(c) || (c.currentPriceSek != null &&
        c.currentPriceSek > maxBidFor(c).mb)))));
  const by = {
    deal:(a,b)=>(verifiedComparison(a)?effectiveDiffPct(a)??1e9:1e9)-(verifiedComparison(b)?effectiveDiffPct(b)??1e9:1e9),
    end:(a,b)=>new Date(a.endDate)-new Date(b.endDate),
    priceAsc:(a,b)=>(a.currentPriceSek??1e12)-(b.currentPriceSek??1e12),
    priceDesc:(a,b)=>(b.currentPriceSek??-1)-(a.currentPriceSek??-1),
    // Gruppera samma säljare: flest auktioner idag först, sedan namn,
    // inom säljaren närmast sluttid (bra för samfrakt).
    seller:(a,b)=>((b.sellerCount??0)-(a.sellerCount??0)) ||
      (a.seller||"￿").localeCompare(b.seller||"￿", "sv") ||
      new Date(a.endDate)-new Date(b.endDate),
  };
  // Märkta listor alltid i sluttidsordning (närmast sluttid först),
  // oavsett vald sortering — det är bevakningslistan inför avslut.
  // Avslutade: senaste avslutade först.
  list.sort(view === "all" ? by[sort]
    : view === "ended" ? (a,b)=>new Date(b.endDate)-new Date(a.endDate)
    : by.end); // Felmatchade/Intresserade/Ointressanta: närmast sluttid först
  const total = list.length;
  list = list.slice(0, shown);
  const favChips = view === "favorites"
    ? `<div class="fav-chips"><strong>Favoritsökord:</strong> ` +
      (favorites.length ? favorites.map((f,i) =>
        `<button type="button" class="chip" data-fav-remove="${i}" title="Ta bort sökordet">★ ${esc(f.keyword)} ✕</button>`).join("")
        : "inga än — tryck på stjärnan på en annonsbild") + `</div>`
    : "";
  $("grid").innerHTML = favChips + (total ? list.map(c => {
    const cm = c.cardmarket;
    // Jämförelsepris/% bara vid exakt matchning, ograderat och ej flaggat.
    // Osäker/flaggad/förseglad/graderad: inget pris som ser exakt ut.
    const showPrice = verifiedComparison(c);
    const cond = conditionOf(c);
    const effPrice = effectivePriceSek(c);
    const effDiff = effectiveDiffPct(c);
    const diff = (!showPrice || effDiff == null) ? "" :
      `<span class="diff ${effDiff<0?"good":"bad"}">${effDiff>0?"+":""}${effDiff}%</span>`;
    const reason = cm && cm.method ? ` · matchad via ${METHOD[cm.method]||cm.method}${cm.cardNumber?` ${esc(cm.cardNumber)}`:""}` : "";
    const cmLine = cm ? `<div class="small">Cardmarket: ${esc(cm.name)}` +
      (cm.setName?` · ${esc(cm.setName)}`:"") + reason +
      (showPrice && cm.trendEur!=null?` · trend ${cm.trendEur} €`:"") +
      (showPrice && cm.avg30Eur!=null?` · 30d ${cm.avg30Eur} €`:"") +
      (cm.confidence==="uncertain"?` · ⚠️ osäker matchning (${cm.candidates} varianter) — inget jämförelsepris`:"") +
      (c.suspect?` · ⚠️ misstänkt felmatchning (${esc(c.suspect)})`:"") +
      (c.traderaSuggestion?.suggested?` · Tradera-median sålt: ${kr(c.traderaSuggestion.suggested)}`:"") +
      `</div>` : "";
    // Frakt alltid synlig; okänd visas ärligt, aldrig gissad.
    const shipLine = `<div class="small">🚚 Frakt: ` +
      (c.shippingSek != null ? (c.shippingSek === 0 ? "gratis" : kr(c.shippingSek))
        : c.pickupOnly ? "bara avhämtning" : "okänd — se annonsen") + `</div>`;
    // Maxbud bara vid exakt matchning, ograderat, ej flaggat (fetch.py).
    // Äldre data har {low,high} (30–35 %); low är 35 %-värdet. Saknas
    // maxbud i äldre data men frakten är okänd räknas det här, exkl. frakt.
    const mbInfo = showPrice ? maxBidFor(c) : null;
    let mb = mbInfo ? mbInfo.mb : null;
    const exclShip = mbInfo ? mbInfo.exclShip : false;
    // Potentiell vinst = (skickjusterat) marknadspris minus total kostnad
    // (maxbud + frakt när frakten är känd) — det är 35 % profit på
    // kostnaden. Vid okänd frakt är både maxbud och vinst före frakt,
    // märkt EXKLUSIVE FRAKT.
    const isEnded = new Date(c.endDate) <= Date.now();
    const final = c.finalPriceSek ?? finalPrices[String(c.id)]?.soldPriceSek ?? null;
    const finalBids = c.finalBidCount ?? finalPrices[String(c.id)]?.bidCount ?? null;
    const profit = mb ? Math.round(effPrice != null
      ? effPrice - mb - (exclShip ? 0 : (c.shippingSek || 0))
      : 0.35 * (mb + (exclShip ? 0 : (c.shippingSek || 0)))) : null;
    const maxBidLine = mb ? `<div class="maxbid">💡 ${isEnded ? "Maxbud hade varit" : "Maxbud"}: ` +
        `<strong>${kr(mb)}</strong> · Potentiell vinst${isEnded ? " hade varit" : ""}: ` +
        `<strong>${kr(profit)}</strong>` +
        (exclShip ? ` <strong>EXKLUSIVE FRAKT</strong>` : "") +
        (!isEnded && c.currentPriceSek != null && c.currentPriceSek > mb
          ? ` <span class="diff bad">budet redan över</span>` : "") +
        (isEnded && final != null
          ? ` <span class="diff ${final <= mb ? "good" : "bad"}">slutpris ${final <= mb ? "under" : "över"} maxbudet</span>` : "") +
        `<div class="small">35% profit: ${cond ? "skickpris" : "standardpris"}/1,35 ${exclShip
          ? "utan fraktavdrag — frakten är okänd, dra av den själv"
          : "minus frakt"}, före ev. försäljningsavgifter</div></div>`
      : (showPrice && c.shippingSek != null
        ? `<div class="small">💡 Inget maxbud${isEnded ? " hade funnits" : ""}: frakten äter 35% marginal</div>`
        : isEnded
        ? `<div class="small">💡 Maxbud 35%: – (${c.kind === "graded" ? "graderat, jämförs ej mot löst pris"
            : c.kind === "sealed" ? "förseglat, jämförs ej mot löst pris"
            : c.suspect ? "misstänkt felmatchning" : "osäker matchning"})</div>` : "");
    const sellerLine = c.seller
      ? `<div class="small seller">👤 Säljare: <button type="button" data-seller="${esc(sellerKey(c))}" title="Visa bara den här säljarens auktioner">${esc(c.seller)}</button>` +
        (c.sellerCount > 1 ? ` · ${c.sellerCount} auktioner idag` : ` · 1 auktion idag`) + `</div>`
      : "";
    const img = c.cardImage || c.thumbnail;
    const mark = markOf(c);
    // I Intresserade-listan blinkar kort med ≤5 min kvar (ram + badge).
    // Sekundtickern nedan slår på/av klassen när gränsen passeras och
    // släcker den efter sluttid, utan omritning av listan.
    const msLeft = new Date(c.endDate) - Date.now();
    const watch = view === "interested" && mark === "interested";
    const endingSoon = watch && msLeft > 0 && msLeft <= 5 * 60 * 1000;
    const markBadge = mark === "interested" ? '<span class="badge interested">⭐ intressant</span>'
      : mark === "uninterested" ? '<span class="badge uninterested">🚫 ointressant</span>' : "";
    const condBadge = cond ? `<span class="badge condition condition-${cond}">Skick: ${CONDITION_LABEL[cond]} · ${Math.round(CONDITION_FACTOR[cond]*100)}% av standardpris</span>` : "";
    // Två priser sida vid sida när skickbetyg satt: standardpriset
    // (Cardmarket, ojusterat) och skickpriset (standard x skickfaktor).
    // Diff samt maxbud/vinst räknas på skickpriset. Utan betyg visas
    // bara standardpriset.
    const priceBlock = cond && showPrice
      ? `<div class="small">Standardpris (Cardmarket)</div>
          <div class="standard-price">${kr(c.normalPriceSek)}</div>
          <div class="small">Skickpris (${CONDITION_LABEL[cond]} · ${Math.round(CONDITION_FACTOR[cond]*100)}% av standardpris)</div>
          <div class="condition-price"><strong>${kr(effPrice)}</strong> ${diff}</div>`
      : `<div class="small">Standardpris (Cardmarket)</div>
          <div>${showPrice ? kr(effPrice) : "–"} ${diff}</div>`;
    const condSelect = `<label class="condition-picker">Skick:
          <select data-condition="${esc(cardKey(c))}" aria-label="Betygsätt skick">
            <option value="">Ej bedömt</option>
            ${CONDITIONS.map(([v,label,f]) => `<option value="${v}"${v===cond?" selected":""}>${label} (${Math.round(f*100)}%)</option>`).join("")}
          </select>
        </label>`;
    const markBtns = `<div class="marks">
          <button type="button" data-mark="interested" data-key="${esc(cardKey(c))}" class="${mark==="interested"?"active":""}" aria-pressed="${mark==="interested"}">⭐ Intressant</button>
          <button type="button" data-mark="uninterested" data-key="${esc(cardKey(c))}" class="${mark==="uninterested"?"active":""}" aria-pressed="${mark==="uninterested"}">🚫 Ointressant</button>
        </div>`;
    return `<article class="card${mark?" marked-"+mark:""}${endingSoon?" ending-soon":""}"${watch?' data-watch="1"':""}>
      <div class="imgwrap">${img?`<img loading="lazy" class="${c.cardImage?"cardimg":"thumb"}" src="${esc(img)}" data-card="${esc(c.cardImage||"")}" data-fallback="${esc(c.cardImageFallback||"")}" data-standard="${c.cardImageStandard?"1":""}" data-thumb="${esc(c.thumbnail||"")}" onerror="imgFallback(this)" alt="${esc(cm?cm.name:c.title)}">`:`<div class="noimg">🃏</div>`}<button type="button" class="star${isFavorite(c)?" active":""}" data-star="${esc(cardKey(c))}" title="${isFavorite(c)?"Ta bort från favoriter":"Lägg kortet som favoritsökord — notis när nytt sånt kort läggs upp"}" aria-label="Favorit" aria-pressed="${isFavorite(c)}">★</button></div>
      ${c.cardImage?`<div class="small imgcredit">${c.cardImageStandard?"Kortbild: standardtryck (unlimited)":"Kortbild"} · <a href="${esc(c.url)}" target="_blank" rel="noopener">säljarens foto på Tradera ↗</a></div>`:""}
      ${c.variantNote?`<div class="small">⚠️ Variant enligt annonsen: <strong>${esc(c.variantNote)}</strong> — bilden visar standardtrycket</div>`:""}
      <div class="body">
        <div><span class="badge ${c.kind}">${KIND[c.kind]||c.kind}${c.grade?" · "+esc(c.grade):""}</span>
        <span class="badge" data-end="${esc(c.endDate)}">${msLeft>0?"⏳ ":""}${timeLeft(c.endDate)}</span>${markBadge}${condBadge}${watch&&msLeft>0?`<span class="badge ending-soon-badge" data-soon-badge${endingSoon?"":" hidden"}>🔥 slutar snart</span>`:""}${c.suspect?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ misstänkt felmatchning — tryck för att rätta</button>`:manualOf(c)?`<button type="button" class="badge manual" data-manual="${esc(cardKey(c))}" title="Manuellt matchad av dig — tryck för att ändra/ta bort">✏️ manuellt matchad: ${esc(manualOf(c).label)}</button>`:cm&&cm.confidence==="uncertain"?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ osäker matchning — tryck för att rätta</button>`:""}</div>
        <div class="title"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a></div>
        ${cmLine}
        ${sellerLine}
        ${shipLine}
        ${maxBidLine}
        <div class="prices">
          <div><div class="small">${msLeft<=0
            ? (final != null ? "Slutpris på Tradera" : "Sista hämtade bud före avslut")
            : "Nuvarande bud"}${(msLeft<=0 && final != null ? finalBids : c.bidCount)!=null
            ? ` (${msLeft<=0 && final != null ? finalBids : c.bidCount} bud)` : ""}</div>
          <div class="now">${kr(msLeft<=0 && final != null ? final : c.currentPriceSek)}</div></div>
          <div class="normal">${priceBlock}</div>
        </div>
        ${condSelect}
        ${markBtns}
        <div class="links"><a href="${esc(c.url)}" target="_blank" rel="noopener">Tradera ↗</a>
        <a href="${esc(c.priceChartingUrl)}" target="_blank" rel="noopener">PriceCharting ↗</a></div>
      </div></article>`;
  }).join("") + (total > list.length
    ? `<div class="empty">Visar ${list.length} av ${total} kort<br><button id="more" type="button">Visa fler</button></div>` : "")
    : `<div class="empty">${view === "interested"
        ? "Inga intressanta kort än — tryck ⭐ Intressant på ett kort så hamnar det här, i sluttidsordning."
        : view === "uninterested"
        ? "Inga ointressanta kort — kort du märker 🚫 Ointressant döljs ur huvudlistan och hamnar här."
        : view === "ended"
        ? "Inga märkta avslutade auktioner än — intressanta/ointressanta som avslutas hamnar här."
        : view === "mismatched"
        ? "Inga felmatchade kort — misstänkta felmatchningar och manuellt korrigerade kort hamnar här."
        : view === "favorites"
        ? "Inga pågående annonser matchar dina favoritsökord just nu."
        : "Inga kort matchar filtret."}</div>`);
  const more = $("more");
  if (more) more.addEventListener("click", () => { shown += PAGE; render(); });
  document.querySelectorAll("[data-seller]").forEach(b =>
    b.addEventListener("click", () => filterSeller(b.dataset.seller)));
  document.querySelectorAll("[data-condition]").forEach(sel =>
    sel.addEventListener("change", () => {
      const c = visibleCards().find(x => cardKey(x) === sel.dataset.condition);
      if (c) setCondition(c, sel.value);
    }));
  document.querySelectorAll("[data-mark]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.key);
      if (c) setMark(c, b.dataset.mark);
    }));
  document.querySelectorAll("[data-manual]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.manual);
      if (c) manualMatchPrompt(c);
    }));
  document.querySelectorAll("[data-star]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.star);
      if (c) toggleFavorite(c);
    }));
  document.querySelectorAll("[data-fav-remove]").forEach(b =>
    b.addEventListener("click", () => {
      favorites.splice(Number(b.dataset.favRemove), 1);
      saveFavorites(); render();
    }));
}

document.querySelectorAll("[data-view]").forEach(b =>
  b.addEventListener("click", () => {
    view = b.dataset.view; shown = PAGE;
    document.querySelectorAll("[data-view]").forEach(x =>
      x.classList.toggle("active", x === b));
    render();
  }));

fetch("data/today.json", {cache:"no-store"}).then(r=>{ if(!r.ok) throw new Error(r.status); return r.json(); }).then(d=>{
  cards = d.cards || [];
  finalPrices = d.finalPrices || {};
  eurSek = Number(d.eurSek) || eurSek;
  applyAllManual();
  checkFavoriteNotifications();
  // Spara slutpriset i den märkta kopian, så det finns kvar även
  // efter att serverns slutpriscache (14 dagar) rensats.
  for (const [k, c] of Object.entries(markedCards)) {
    const f = finalPrices[k];
    if (f && c.finalPriceSek == null) {
      c.finalPriceSek = f.soldPriceSek; c.finalBidCount = f.bidCount;
    }
  }
  if (cards.length) {
    const alive = new Set(cards.map(cardKey));
    // Uppdatera kopian av varje märkt kort som finns kvar i datan
    // (även märkningar från före kopiorna fanns får sin kopia nu).
    for (const c of cards) if (markOf(c)) markedCards[cardKey(c)] = c;
    // Rensa bara märkningar som varken finns i datan eller har en
    // sparad kopia — de går inte att visa längre. Märkta avslutade
    // med kopia behålls tills de avmarkeras i Avslutade-fliken, och
    // deras skickbetyg behålls med dem.
    for (const k of Object.keys(marks))
      if (!alive.has(k) && !markedCards[k]) delete marks[k];
    for (const k of Object.keys(markedCards))
      if (!marks[k]) delete markedCards[k];
    saveMarks();
    let prunedCond = false;
    for (const k of Object.keys(conditions))
      if (!alive.has(k) && !markedCards[k]) { delete conditions[k]; prunedCond = true; }
    if (prunedCond) saveConditions();
  }
  fillSellers();
  $("meta").textContent =
    `${d.count} auktioner slutar ${d.date} · uppdaterad ${new Date(d.generatedAt).toLocaleString("sv-SE")}` +
    ` · källa: ${d.source} · 1 € = ${Number(d.eurSek).toFixed(2)} kr (${d.eurSekSource})`;
  render();
  // Uppdatera bara tidsbadgarna varje sekund — full omritning laddade om
  // alla bilder och frös mobilen med 2000+ kort.
  setInterval(() => {
   for (const el of document.querySelectorAll("[data-end]")) {
    const left = new Date(el.dataset.end) - Date.now();
    // Ett kort som passerar sluttid medan sidan är öppen försvinner
    // direkt ur Alla/Intresserade/Ointressanta (märkta hamnar i
    // Avslutade), utan omladdning.
    if (left <= 0 && view !== "ended" && view !== "mismatched") {
      render(); return;
    }
    el.textContent = (left > 0 ? "⏳ " : "") + timeLeft(el.dataset.end);
    // Blinkande markering i Intresserade-listan: på vid ≤5 min kvar,
    // av igen efter sluttid — i takt med sekundnedräkningen.
    const card = el.closest(".card[data-watch]");
    if (!card) continue;
    const soon = left > 0 && left <= 5 * 60 * 1000;
    card.classList.toggle("ending-soon", soon);
    const badge = card.querySelector("[data-soon-badge]");
    if (badge) badge.hidden = !soon;
   }
  }, 1000);
}).catch(e=>{ $("meta").textContent = "Kunde inte ladda data/today.json (" + e.message + ") — ladda om sidan."; });
for (const id of ["q","kind","sort","onlyMatched","hideOverMaxbid","seller","condition"])
  $(id).addEventListener("input", () => { shown = PAGE; render(); });
