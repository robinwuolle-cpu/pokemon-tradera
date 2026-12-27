const $ = id => document.getElementById(id);
const kr = n => n == null ? "–" : n.toLocaleString("sv-SE") + " kr";
const KIND = {graded:"Graderat", ungraded:"Ograderat", sealed:"Förseglat", lot:"Lot/samling", uncertain:"Osäkert"};
// Icke-singel-kategorier (bulk/box/booster/tillbehör, category.js):
// badge + filter, och aldrig värde/maxbud (Robin 2026-12-19).
const catOf = c => window.PokeCategory?.categoryOf(c) || c.kind;
const isNonSingle = c => !!window.PokeCategory?.isNonSingle(c);
const kindLabel = c => window.PokeCategory?.label(c) || KIND[c.kind] || "Ograderat";
const METHOD = {"promo-code":"promo", number:"nummer/set", promo:"promo", "set+number":"set+nummer", "set+name":"set+namn", "name+number":"namn+nummer","japanese-promo":"japansk promo", name:"namn", manual:"manuellt av dig"};
let cards = [];
const expandedCards = new Set(); // Visa mer per kort, behålls vid omritning
// Mix-vyn (mix.html): Tradera + Vinted blandade i samma lista.
// Korten märks med source och nycklar prefixas (tradera:/vinted:)
// så märkningar/skick/manuella matchningar läses och skrivs till
// samma localStorage-nycklar som respektive sida använder.
const PAGE_SOURCE = document.body?.dataset.source || "tradera";
const MIX = PAGE_SOURCE === "mix";
const SOURCE_LABEL = {tradera:"Tradera", vinted:"Vinted", ebay:"eBay"};
// Lagringsnycklar per marknadsplats: märkningar/skick/manuella
// matchningar delas mellan källans egen flik och Mix (prefixade där).
const SOURCE_STORE_KEYS = {
  tradera:{marks:"pokemon-tradera-marks-v1",
    markedCards:"pokemon-tradera-marked-cards-v1",
    manual:"pokemon-tradera-manual-matches-v1",
    conditions:"pokemon-tradera-conditions-v1",
    seen:"pokemon-tradera-seen-ids-v1"},
  vinted:{marks:"pokemon-vinted-marks-v1",
    markedCards:"pokemon-vinted-marked-cards-v1",
    manual:"pokemon-vinted-manual-matches-v1",
    conditions:"pokemon-vinted-conditions-v1",
    seen:"pokemon-vinted-seen-ids-v1"},
  ebay:{marks:"pokemon-ebay-marks-v1",
    markedCards:"pokemon-ebay-marked-cards-v1",
    manual:"pokemon-ebay-manual-matches-v1",
    conditions:"pokemon-ebay-conditions-v1",
    seen:"pokemon-ebay-seen-ids-v1"},
};
const PAGE_SOURCES = MIX ? ["tradera","vinted","ebay"] : [PAGE_SOURCE];
function loadKind(kind){
  if (!MIX) return loadStore(SOURCE_STORE_KEYS[PAGE_SOURCE][kind]);
  const out = {};
  for (const src of PAGE_SOURCES)
    Object.assign(out, prefixStore(loadStore(SOURCE_STORE_KEYS[src][kind]), src));
  return out;
}
function saveKind(kind, obj){
  if (!MIX) { safeSetStore(SOURCE_STORE_KEYS[PAGE_SOURCE][kind], obj); return; }
  for (const src of PAGE_SOURCES)
    safeSetStore(SOURCE_STORE_KEYS[src][kind], unprefixStore(obj, src));
}
function loadStore(key){ try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } }
function prefixStore(obj, source){
  const out = {};
  for (const [k,v] of Object.entries(obj || {})) {
    if (v && typeof v === "object") {
      const copy = {...v};
      if ("title" in copy && !copy.source) copy.source = source;
      if (copy.card && typeof copy.card === "object" && !copy.card.source)
        copy.card = {...copy.card, source};
      out[source + ":" + k] = copy;
    } else out[source + ":" + k] = v;
  }
  return out;
}
function unprefixStore(obj, source){
  const out = {}, pre = source + ":";
  for (const [k,v] of Object.entries(obj || {}))
    if (k.startsWith(pre)) out[k.slice(pre.length)] = v;
  return out;
}
// Märkningar/skick försvann (Robin 2026-12-18): två orsaker, båda
// reproducerade headless. (1) loadData rensade skick/märkningar för
// annonser som lämnat datan (Vinted-katalogen roterar, Tradera-data
// är bara dagens avslut) — skick utan märkning raderades vid nästa
// 5-minutersuppdatering. (2) Varje vy/flik läser localStorage en
// gång vid start och skrev sedan hela sin minneskopia vid varje
// datauppdatering — en gammal flik/vy (t.ex. Tradera öppen medan
// Mix används) skrev över nya märkningar med sin gamla kopia.
// Fix: rensa aldrig märkning/skick för att annonsen lämnat datan,
// och slå alltid ihop med det som faktiskt ligger i localStorage
// före skrivning (borttagningar i den här vyn respekteras via
// tombstones). storage-event/fokus läser in andra vyers ändringar.
const tombstones = {marks:new Set(), markedCards:new Set(),
  conditions:new Set(), manual:new Set(), favorites:new Set()};
function mergeStored(stored, memory, deleted){
  const out = {...(stored || {})};
  for (const k of deleted || []) delete out[k];
  return {...out, ...(memory || {})};
}
function slimCopies(obj){
  const out = {};
  for (const [k,v] of Object.entries(obj || {})) {
    if (v && typeof v === "object") {
      const copy = {...v}; delete copy.bidHistory;
      if (copy.card && typeof copy.card === "object") {
        copy.card = {...copy.card}; delete copy.card.bidHistory;
      }
      out[k] = copy;
    } else out[k] = v;
  }
  return out;
}
// Skriv en nyckel i taget (ett kvotfel på kortkopiorna får inte
// stoppa märkningarna). Vid kvotfel: banta kopiorna (budhistorik
// bort) och försök igen; misslyckas det ändå sägs det i statusraden
// i stället för att sväljas tyst som förut.
function safeSetStore(key, value){
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch {
    try { localStorage.setItem(key, JSON.stringify(slimCopies(value)));
      return true; }
    catch {
      const el = document.getElementById("status");
      if (el) el.textContent = "⚠️ Kunde inte spara märkningar/skick " +
        "(webbläsarens lagring är full) — avmarkera gamla kort i Avslutade.";
      return false;
    }
  }
}
// Be webbläsaren att inte rensa appens lagring (iOS kan annars
// evicta PWA-data som inte använts på ett tag).
try { navigator.storage?.persist?.().catch(() => {}); } catch {}
function isVinted(c){ return c?.source === "vinted"; }
function isEbay(c){ return c?.source === "ebay"; }
// Fast pris (Vinted + eBay köp-nu): priset är säljarens önskade pris,
// maxpris i stället för maxbud. eBay-auktioner har sluttid/bud.
function isFixedPrice(c){
  return isVinted(c) || (isEbay(c) && (c.fixedPrice || !c.endDate));
}
function isEndedCard(c){
  return !isVinted(c) && c?.endDate && new Date(c.endDate) <= Date.now();
}
// Robin 2026-12-20: kort som går ut medan annonslistan är öppen
// försvann i realtid och listan hoppade — svårt att navigera.
// Sådana kort ligger nu kvar på sin plats, nedtonade och märkta
// Avslutad, tills Robin byter vy/filter/sortering eller laddar om.
// Bara kort som passerar sluttid medan sidan är öppen hålls kvar;
// redan avslutade vid laddning syns som förut bara i Avslutade.
const endedKept = new Map(); // cardKey -> kortkopia (sessionen)
function keptEnded(c){ return endedKept.has(cardKey(c)); }
function endTime(c){
  const t = c?.endDate ? new Date(c.endDate).getTime() : NaN;
  return Number.isFinite(t) ? t : Infinity;
}
// Slutpriser per annons-id från Tradera pricing/sold-items
// (data/today.json: finalPrices), för avslutade kort.
let finalPrices = {};
// Sålda-arkiv (Robin 2026-12-19): alla sålda MED BUD, faktiskt
// slutpris verifierat, per kort med tabell (assets/sold.js).
let soldIndex = null;
let soldArchive = [];
let soldLoadedMonths = new Set();
let soldLoading = false;
async function loadSoldIndex(){
  if (!window.SoldArchive) return;
  soldIndex = await window.SoldArchive.loadIndex();
  if (soldIndex) updateMarkCounts();
}
function syncSold(){
  if (!window.SoldArchive) return;
  soldIndex = window.SoldArchive.index;
  soldArchive = window.SoldArchive.records();
  soldLoadedMonths = window.SoldArchive.loadedMonths;
}
// Slutpris ur sålda-arkivet synkas till märkta/avslutade kort,
// inte bara finalPrices-cachen: arkivet kan ha slutpriset även
// när today.json är gammal (Robin 2026-12-19: avslutad Charizard
// ex visade sista hämtade bud 111 kr i timmar).
function applyArchiveFinals(){
  const byId = new Map(soldArchive
    .filter(r => r.finalPriceSek != null)
    .map(r => [String(r.id), r]));
  if (!byId.size) return false;
  let changed = false;
  for (const c of [...cards, ...Object.values(markedCards)]) {
    if (!c || (c.source && c.source !== "tradera") || c.finalPriceSek != null) continue;
    const r = byId.get(String(c.id));
    if (!r) continue;
    c.finalPriceSek = r.finalPriceSek;
    c.finalBidCount = r.finalBidCount ?? r.bidCount ?? null;
    if (isEndedCard(c)) {
      if (c.lastKnownBidSek == null && c.currentPriceSek != null &&
          c.currentPriceSek !== c.finalPriceSek)
        c.lastKnownBidSek = c.currentPriceSek;
      c.currentPriceSek = c.finalPriceSek;
      if (c.finalBidCount != null) c.bidCount = c.finalBidCount;
    }
    changed = true;
  }
  if (changed) saveMarks();
  return changed;
}
async function ensureSoldArchive(){
  if (soldLoading || !window.SoldArchive) return;
  soldLoading = true;
  try {
    await (window.SoldArchive.refreshMarket || window.SoldArchive.ensureNewest)();
    syncSold();
    if (applyArchiveFinals() || view === "ended") render();
  } catch {} finally { soldLoading = false; }
}
async function loadOlderSoldMonth(){
  if (soldLoading || !window.SoldArchive) return;
  soldLoading = true;
  try { await window.SoldArchive.loadOlder(); syncSold(); applyArchiveFinals(); render(); }
  catch {} finally { soldLoading = false; }
}
// Avslutade = hela sålda-arkivet (laddade månader) + märkta avslutade
// som ännu inte nått arkivet. Arkivposten vinner (den har slutpriset);
// märkning/skick ligger i egna stores och följer med ändå.
function endedMergedList(allVisible){
  const byId = new Map();
  for (const c of soldArchive) byId.set(String(c.id), applyManual({...c}));
  for (const c of allVisible)
    if (markOf(c) && isEndedCard(c) && !byId.has(String(c.id)))
      byId.set(String(c.id), c);
  return [...byId.values()];
}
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
// #avslutade eller #avslutade=<kort> (från Mest sålda på
// Statistik-sidan): öppna Avslutade, med kortet sökt så
// tabellen per kort visas direkt.
const soldHashMatch = location.hash.match(/^#avslutade(?:=(.+))?$/);
let view = soldHashMatch ? "ended" : "all";
let marks = {};
let markedCards = {};
marks = loadKind("marks");
markedCards = loadKind("markedCards");
function rawCardKey(c){ return String(c.id ?? c.url ?? c.title); }
function cardKey(c){
  const raw = rawCardKey(c);
  return MIX ? (c.source || "tradera") + ":" + raw : raw;
}
// Annonslänk: https (API:t ger http) och samma fönster. I iOS-PWA:n
// öppnar länkar utanför scope i in-app Safari-vyn (Safari View
// Controller) med Done-knapp och Safaris cookies — target=_blank
// gav i stället en ny vy där Tradera-sessionen inte låg kvar.
// Inloggning i Tradera-appen delas aldrig med webben; logga in på
// tradera.com i Safari/in-app-vyn med "håll mig inloggad".
function listingUrl(c){
  const u = String(c.url || "").replace(/^http:\/\/(www\.)?tradera\.com\//, "https://www.tradera.com/");
  // Bara http(s): javascript:-URL ur synk/import får aldrig bli länk.
  return /^https?:\/\//i.test(u) ? u : "#";
}
// Vinted-säljarens garderob filtrerad på Pokémon (Robin: man ska
// kunna se alla säljarens Pokémonkort via länken). Bara verifierad
// member-URL på vinted.se; annars ingen länk.
function sellerCardsUrl(c){
  try {
    const u = new URL(c?.sellerUrl || "");
    if (u.protocol !== "https:" || !["www.vinted.se","vinted.se"].includes(u.hostname)
        || !/^\/member\/\d+(?:-[^/]+)?\/?$/.test(u.pathname)) return null;
    u.search = "?search_text=Pok%C3%A9mon";
    return u.href;
  } catch { return null; }
}
function markOf(c){ return marks[cardKey(c)] || ""; }
function saveMarks(){
  syncStoresFromStorage();
  saveKind("marks", marks);
  saveKind("markedCards", markedCards);
}
// Manuella matchningar: Robin trycker på felmatchningsflaggan och
// skriver kortnummer/set själv. Sparas i localStorage per annons-id
// (med kopia av kortet, så korrigerade ligger kvar i Felmatchade-
// fliken även efter avslut/dataförsvinnande). Pris/maxbud räknas om
// från den manuella Cardmarket-produkten.
const MANUAL_KEY = "pokemon-tradera-manual-matches-v1";
let manualMatches = {};
let eurSek = 11;
manualMatches = loadKind("manual");
function manualOf(c){
  // Egen lokal rättning gäller direkt för en själv; delad rättning
  // gäller för pris/maxbud hos alla först när en annan medlem accepterat
  // den (grön).
  return window.PokeCorrections?.adminEntry?.(c.source || "tradera",c.id) || manualMatches[cardKey(c)] ||
    (window.PokeCorrections
      ? window.PokeCorrections.greenEntry(c.source || "tradera", c.id) : null);
}
function correctionBadge(c){
  return window.PokeCorrections
    ? window.PokeCorrections.badgeFor(c.source || "tradera", c.id, cardKey(c)) : "";
}
// Flaggning av felaktig matchning (Robin 2026-12-20): medlem+
// flaggar exakt matchning, admin/ägare granskar. Accepterad flagga
// spärrar pris/maxbud för just den matchningen.
function exactMatch(c){
  const cm = c.cardmarket;
  return !!cm && cm.confidence === "exact" &&
    Number.isInteger(cm.idProduct) &&
    (cm.candidates === 1 || cm.productMatch === "verified-id" ||
     cm.productMatch === "manual") && !isNonSingle(c);
}
function flagBlocked(c){
  return !!(window.PokeCorrections &&
    window.PokeCorrections.flagBlocksCard(c.source || "tradera", c.id,
                                         c.cardmarket));
}
function flagBadge(c){
  if (!window.PokeCorrections) return "";
  const cm = c.cardmarket;
  return window.PokeCorrections.flagBadgeFor(c.source || "tradera", c.id,
    cardKey(c), exactMatch(c), {source: c.source || "tradera", id: c.id,
      title: c.title, url: listingUrl(c),
      matchName: cm?.name || "", matchLabel: cm?.cardNumber || ""});
}
function saveManual(){
  syncStoresFromStorage();
  saveKind("manual", manualMatches);
}
// Avvikelsekontroll trend/30-dagars (speglar price_basis_eur i
// fetch.py): nära-noll (<0,10 €) mot rimligt andra värde = trasigt,
// ignoreras. Två rimliga värden >10x isär = osäkert pris, ingen bas.
function priceBasisEur(trend, avg30){
  const vals = [trend, avg30].filter(v => typeof v === "number" && v > 0);
  if (!vals.length) return {eur:null, uncertain:false};
  if (vals.length === 2){
    const lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo < 0.10 && hi >= 0.10) return {eur:hi, uncertain:false};
    if (hi / lo > 10) return {eur:null, uncertain:true};
  }
  return {eur:(typeof avg30 === "number" && avg30 > 0) ? avg30 : trend,
          uncertain:false};
}
function applyManual(c){
  // Bevara originalmatchningen även om admin senare ångrar beslutet.
  const admin = window.PokeCorrections?.adminEntry?.(c.source || "tradera",c.id);
  const fields = ["cardmarket","normalPriceSek","diffPct","suspect","priceUncertain","cardImage","cardImageStandard","cardImageFallback","maxBidSek","maxBidExclShipping"];
  if (c._adminMatchBase) {
    for(const k of fields) if (Object.hasOwn(c._adminMatchBase,k)) c[k]=c._adminMatchBase[k]; else delete c[k];
    if (!admin) delete c._adminMatchBase;
  }
  if (admin && !c._adminMatchBase) c._adminMatchBase=Object.fromEntries(fields.filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]]));
  const m = manualOf(c);
  if (!m) return c;
  const holo = /holo/i.test(c.title || "");
  const trend = holo && m.trendHoloEur ? m.trendHoloEur : m.trendEur;
  const avg30 = holo && m.trendHoloEur ? m.avg30HoloEur : m.avg30Eur;
  c.cardmarket = {name:m.name, setName:m.setName, setId:m.setId,
    cardNumber:m.label, method:"manual", candidates:1,
    confidence:"exact", productMatch:"manual", idProduct:m.idProduct,
    trendEur:trend, avg30Eur:avg30};
  const basis = priceBasisEur(trend, avg30);
  c.priceUncertain = basis.uncertain;
  if (basis.uncertain) c.cardmarket.priceUncertain = true;
  c.normalPriceSek = basis.eur ? Math.round(basis.eur * eurSek) : null;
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
// Manuellt matchat pris frös vid matchningstillfället (localStorage).
// Hämta färskt manual_index vid varje datahämtning och uppdatera de
// sparade priserna, så maxbudet inte åldras tyst.
async function refreshManualPrices(){
  try {
    const r = await fetch("data/manual_index.json", {cache:"no-store"});
    if (!r.ok) return;
    const data = await r.json();
    // PriceCharting-sektionen laddas före render så snittvärdet
    // (Cardmarket+PriceCharting) gäller direkt, utan omritning.
    if (window.pcSetSection) window.pcSetSection(data.pricecharting);
    const idx = data.cards || {};
    let changed = false;
    for (const m of Object.values(manualMatches)) {
      if (!m || !m.setId) continue;
      const lid = String(m.label || "").split("/")[0];
      const e = idx[`${m.setId}|${lidKey(lid)}`];
      if (!e) continue;
      const [name, setName, label, idProduct, trendEur, avg30Eur,
             trendHoloEur, avg30HoloEur, cardImage, cardImageStandard] = e;
      Object.assign(m, {name, setName, label, idProduct, trendEur, avg30Eur,
        trendHoloEur, avg30HoloEur, cardImage, cardImageStandard});
      changed = true;
    }
    if (changed) saveManual();
  } catch {}
}
// Manuell kopia frös vid matchningstillfället: saknade den
// säljarfoto då visade kortet platshållaren för alltid (Gyarados
// 8/110 på Vinted, Robin 2026-12-20). Syns annonsen i datan igen
// uppdateras kopians foto/säljare/pris ur den färska posten.
function refreshManualSnapshots(){
  let changed = false;
  for (const c of cards) {
    // Märkt kopia (⭐/ointressant) frös utan foto när annonsen
    // roterade ut (Vinted-bilder, Robin 2026-12-20): uppdatera
    // foto/säljare när annonsen syns i datan igen, som manuella.
    const marked = markedCards[cardKey(c)];
    if (marked && marked !== c) {
      for (const k of ["sellerImage","sellerImageLarge",
          "sellerImages","thumbnail","seller","sellerId",
          "sellerUrl"]) {
        const v = c[k];
        if (v == null || v === "" ||
            (Array.isArray(v) && !v.length)) continue;
        if (JSON.stringify(marked[k]) !== JSON.stringify(v)) {
          marked[k] = Array.isArray(v) ? [...v] : v;
          changed = true;
        }
      }
    }
    const m = manualMatches[cardKey(c)];
    if (!m || !m.card) continue;
    for (const k of ["title","url","seller","sellerId","sellerUrl",
        "sellerImage","sellerImageLarge","sellerImages","thumbnail",
        "currentPriceSek","currentBidSek","endDate"]) {
      const v = c[k];
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
      if (JSON.stringify(m.card[k]) !== JSON.stringify(v)) {
        m.card[k] = Array.isArray(v) ? [...v] : v; changed = true;
      }
    }
  }
  if (changed) { saveManual(); saveMarks(); }
}
function applyAllManual(){
  refreshManualSnapshots();
  for (const c of cards) applyManual(c);
  for (const c of Object.values(markedCards)) if (c) applyManual(c);
  // Befintlig data: osäkert pris (trend/30d >10x isär) ska inte visa
  // diff/maxbud ens innan nästa datahämtning med nya fetch.py.
  for (const c of [...cards, ...Object.values(markedCards)]){
    if (!c || manualOf(c)) continue;
    const cm = c.cardmarket;
    if (cm && priceBasisEur(cm.trendEur, cm.avg30Eur).uncertain){
      c.priceUncertain = true; cm.priceUncertain = true;
      c.normalPriceSek = null; c.diffPct = null; c.maxBidSek = null;
    }
  }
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
  syncStoresFromStorage();
  safeSetStore(FAV_KEY, favorites);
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
  if (i >= 0) { tombstones.favorites.add(normText(keyword));
    favorites.splice(i, 1); }
  else {
    tombstones.favorites.delete(normText(keyword));
    favorites.push({keyword, addedAt: Date.now()});
    if (window.Notification && Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
  }
  saveFavorites(); render();
}
// ★ Följer/favorit i annonsprofilen (Robin 2026-12-21):
// listing-profile.js togglar via samma toggleFavorite.
window.PokeFavorite = {
  toggleByKey(key){
    const c = visibleCards().find(x => cardKey(x) === key);
    if (!c) return null;
    toggleFavorite(c);
    return isFavorite(c);
  },
};
function checkFavoriteNotifications(){
  // I mix-vyn hålls seen-listorna isär per källa (samma nycklar som
  // Tradera- resp. Vinted-sidan), annars skulle mixen markera den
  // andra sidans annonser som redan sedda.
  // Returnerar nya annonser per källa (id som inte setts vid förra
  // datahämtningen) så fyndnotisen nedan kan använda samma upptäckt.
  // Första laddningen seedar bara seen-listan — inga notiser för
  // annonser som redan fanns.
  const freshGroups = [];
  const groups = PAGE_SOURCES.map(src => [src, SOURCE_STORE_KEYS[src].seen]);
  for (const [source, seenKey] of groups) {
    const group = cards.filter(c => (c.source || "tradera") === source);
    if (!group.length) continue;
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(seenKey)); } catch {}
    const ids = group.map(rawCardKey);
    const fresh = seen ? group.filter(c => !seen.includes(rawCardKey(c))) : [];
    try { localStorage.setItem(seenKey,
      JSON.stringify([...new Set([...(seen || []), ...ids])].slice(-5000))); }
    catch {}
    if (seen) freshGroups.push({source, fresh, total: group.length});
    if (!seen || !favorites.length) continue;
    const hits = fresh.filter(c => isFavorite(c) && !isEndedCard(c));
    if (!hits.length) continue;
    // Alla notiser i 🔔-dropdownen högst upp (Robin 2026-12-20),
    // en post per favoritannons med länk direkt till annonsen.
    for (const c of hits)
      showNotice("★ Ny favoritannons" +
        (MIX ? " på " + SOURCE_LABEL[source] : ""), c.title, listingUrl(c));
    if (window.Notification && Notification.permission === "granted")
      new Notification("Ny favoritannons på " + SOURCE_LABEL[source],
        {body: hits.map(c => c.title).join("\n")});
  }
  return freshGroups;
}
// Dagens kort plus sparade märkta kort som avslutats och lämnat datan.
// Bara avslutade tas med ur kopiorna: ett märkt kort som försvinner
// före sluttid (borttagen annons) ska inte låtsas vara pågående.
function visibleCards(){
  const alive = new Set(cards.map(cardKey));
  const now = Date.now();
  const extra = Object.values(markedCards).filter(c =>
    c && markOf(c) && !alive.has(cardKey(c)) &&
    (isFixedPrice(c) || new Date(c.endDate) <= now));
  const seen = new Set(extra.map(cardKey));
  // Manuellt korrigerade kort ligger kvar i Felmatchade även efter
  // att annonsen lämnat datan (kopia sparad i den manuella matchningen).
  for (const m of Object.values(manualMatches)) {
    const c = m && m.card;
    if (c && !alive.has(cardKey(c)) && !seen.has(cardKey(c)))
      extra.push(applyManual({...c}));
  }
  for (const [k, c] of endedKept)
    if (!alive.has(k) && !seen.has(k)) extra.push(c);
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
conditions = loadKind("conditions");
function conditionOf(c){ const v = conditions[cardKey(c)]; return CONDITION_LABEL[v] ? v : ""; }
// Läs in det som faktiskt ligger i localStorage och slå ihop med
// minnet (minnet vinner per nyckel, borttagningar här respekteras).
// Anropas före varje skrivning, vid datauppdatering, storage-event
// och fokus — en gammal vy kan då aldrig skriva över nyare
// märkningar/skick från en annan vy/flik/enhetssynk.
function syncStoresFromStorage(){
  marks = mergeStored(loadKind("marks"), marks, tombstones.marks);
  markedCards = mergeStored(loadKind("markedCards"),
    markedCards, tombstones.markedCards);
  conditions = mergeStored(loadKind("conditions"),
    conditions, tombstones.conditions);
  manualMatches = mergeStored(loadKind("manual"),
    manualMatches, tombstones.manual);
  let storedFav = [];
  try { storedFav = JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch {}
  const seenKw = new Set();
  favorites = [...storedFav, ...favorites].filter(f => {
    if (!f || !f.keyword) return false;
    const k = normText(f.keyword);
    if (tombstones.favorites.has(k) || seenKw.has(k)) return false;
    seenKw.add(k); return true;
  });
}
// Skickjusterat marknadspris: trendpris x skickfaktor när betyg satt,
// annars trendpriset som det är. Maxbud/vinst räknas på detta pris.
function basePriceSek(c){
  // Värde = snitt CM+PC+sålda när flera källor finns (sold.js).
  const blend = window.blendedValueSek ? window.blendedValueSek(c) : null;
  return blend ? blend.value : c.normalPriceSek;
}
function effectivePriceSek(c){
  const base = basePriceSek(c);
  if (base == null) return null;
  const cond = conditionOf(c);
  return cond ? Math.round(base * CONDITION_FACTOR[cond]) : base;
}
function effectiveDiffPct(c){
  const price = effectivePriceSek(c);
  // Vinted: maxpris/diff gäller total inkl. köparskydd. Är totalen
  // okänd är annonspriset inte jämförbart — ingen diff (som på
  // Vinted-sidan), annars ser kortet billigare ut än det är.
  if (isVinted(c) && c.buyerTotalPriceSek == null) return null;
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
  // Skick eller snittvärde: serverns maxbud (bara Cardmarket)
  // gäller inte — räkna om på det värde kortet visar.
  if (conditionOf(c) || (window.blendedValueSek && window.blendedValueSek(c)))
    mb = Math.floor(eff / 1.35 - (exclShip ? 0 : (c.shippingSek || 0)));
  return mb > 0 ? {mb, exclShip: !!exclShip} : null;
}
// Utfall vid nuvarande pris (Robin 2026-12-20): värde minus
// total kostnad just nu (pris + frakt när frakten är känd).
// Negativt = potentiell förlust, och boxen säger det rakt ut
// med kr och % i stället för "Potentiell vinst 4 kr" vid ett
// maxbud på −11 kr. % räknas på totala kostnaden — samma bas
// som 35 %-profitdefinitionen, så vid maxbudet är utfallet
// exakt +35 %, över värdet blir det negativt.
function outcomeAtPrice(value, price, ship){
  if (value == null || price == null) return null;
  const cost = price + (ship || 0);
  const amount = Math.round(value - cost);
  return {amount, cost,
    pct: cost > 0 ? Math.round(amount / cost * 100) : null};
}
const outcomeText = o => o.amount < 0 ? "−" + kr(-o.amount) : kr(o.amount);
const outcomePctText = o => o.pct == null ? ""
  : `${o.amount < 0 ? "−" : "+"}${Math.abs(o.pct)}%`;
// Potentiell vinst/förlust som kortet visar: utfallet vid
// nuvarande pris (inte vid maxbudet). Vid okänd frakt före
// frakt. null = ingen exakt jämförelse eller inget pris.
// Delas av kortet, säljarpanelen och vinstsorteringen, så
// siffrorna stämmer överallt.
function potentialProfitSek(c){
  if (!verifiedComparison(c)) return null;
  const disp = displayNumbers(c);
  if (!disp) return null;
  const price = isVinted(c)
    ? (c.buyerTotalPriceSek ?? c.currentPriceSek)
    : c.currentPriceSek;
  const o = outcomeAtPrice(disp.value, price,
    disp.exclShip ? 0 : (c.shippingSek || 0));
  return o ? o.amount : null;
}
// Siffrorna kortet skriver ut (Robin 2026-12-20): värde, maxbud
// och potentiell vinst även när budet redan är över maxbudet och
// även när frakten äter hela marginalen (maxbud 0/negativt, förut
// bara "–"). Graderat exakt får värde från PriceChartings pris
// för betyget (pcGradedSek), aldrig mot löst pris. Filter, larm
// och notiser använder fortfarande maxBidFor (bara positivt
// maxbud), så ett negativt visningsmaxbud triggar aldrig något.
function displayNumbers(c){
  const showPrice = verifiedComparison(c);
  const cm = c.cardmarket;
  const gradedExact = !showPrice && c.kind === "graded" &&
    !isNonSingle(c) && !c.suspect && !flagBlocked(c) &&
    ((!!cm && cm.confidence === "exact" &&
      Number.isInteger(cm.idProduct) &&
      (cm.candidates === 1 || cm.productMatch === "verified-id" ||
       cm.productMatch === "manual")) ||
     (window.pcIsJapanese && window.pcIsJapanese(c) &&
      ((cm && cm.language === "ja" && cm.confidence === "exact") ||
       (window.pcJapaneseEntry && !!window.pcJapaneseEntry(c)))));
  const graded = gradedExact && window.pcGradedSek
    ? window.pcGradedSek(c) : null;
  const value = showPrice ? effectivePriceSek(c)
    : graded ? graded.value : null;
  if (value == null) return null;
  const mbInfo = showPrice ? maxBidFor(c) : null;
  const shipKnown = !isVinted(c) && c.shippingSek != null;
  const mb = mbInfo ? mbInfo.mb
    : Math.floor(value / 1.35 - (shipKnown ? c.shippingSek : 0));
  const exclShip = mbInfo ? mbInfo.exclShip : !shipKnown;
  const profit = Math.round(value - mb -
    (exclShip ? 0 : (c.shippingSek || 0)));
  return {value, mb, exclShip, profit, graded,
    marginEaten: mb <= 0};
}
// --- Synk mellan enheter (kontolös kod/länk) ---------------------------
// Märkningar, skick, favoriter och manuella matchningar packas i en
// kod (komprimerad base64url) som kan klistras in på andra enheten
// eller öppnas som länk (#sync=...). Ingen server: koden ÄR datan,
// så dela den bara med dig själv. Import slår ihop (union), importerat
// vinner vid konflikt på samma annons.
const SYNC_KEYS = {marks:MARKS_KEY, markedCards:MARKED_CARDS_KEY,
  conditions:CONDITIONS_KEY, favorites:FAV_KEY, manual:MANUAL_KEY};
function syncPayload(){
  // Synkkoden är Tradera-formatet; i mix-vyn exporteras Tradera-delen
  // oprefixad så koden fungerar på Tradera-sidan som förut.
  if (!MIX) return {v:1, at:Date.now(), marks, markedCards, conditions,
    favorites, manual:manualMatches};
  return {v:1, at:Date.now(),
    marks:unprefixStore(marks, "tradera"),
    markedCards:unprefixStore(markedCards, "tradera"),
    conditions:unprefixStore(conditions, "tradera"),
    favorites, manual:unprefixStore(manualMatches, "tradera")};
}
async function bytesToB64url(bytes){
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function b64urlToBytes(s){
  s = s.replace(/-/g,"+").replace(/_/g,"/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
}
async function makeSyncCode(){
  const json = new TextEncoder().encode(JSON.stringify(syncPayload()));
  if (window.CompressionStream) {
    const stream = new Blob([json]).stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    return "PT1Z." + await bytesToB64url(buf);
  }
  return "PT1." + await bytesToB64url(json);
}
async function parseSyncCode(code){
  code = (code || "").trim();
  const hashAt = code.indexOf("#sync=");
  if (hashAt >= 0) code = decodeURIComponent(code.slice(hashAt + 6));
  let json;
  if (code.startsWith("PT1Z.")) {
    const stream = new Blob([b64urlToBytes(code.slice(5))]).stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    json = await new Response(stream).text();
  } else if (code.startsWith("PT1.")) {
    json = new TextDecoder().decode(b64urlToBytes(code.slice(4)));
  } else throw new Error("okänd kod");
  const data = JSON.parse(json);
  if (!data || data.v !== 1) throw new Error("okänd kodversion");
  return data;
}
async function importSyncCode(code){
  const d = await parseSyncCode(code);
  const imp = MIX
    ? {marks:prefixStore(d.marks || {}, "tradera"),
       markedCards:prefixStore(d.markedCards || {}, "tradera"),
       conditions:prefixStore(d.conditions || {}, "tradera"),
       manual:prefixStore(d.manual || {}, "tradera")}
    : {marks:d.marks || {}, markedCards:d.markedCards || {},
       conditions:d.conditions || {}, manual:d.manual || {}};
  for (const k of Object.keys(imp.marks)) tombstones.marks.delete(k);
  for (const k of Object.keys(imp.markedCards)) tombstones.markedCards.delete(k);
  for (const k of Object.keys(imp.conditions)) tombstones.conditions.delete(k);
  for (const k of Object.keys(imp.manual)) tombstones.manual.delete(k);
  marks = {...marks, ...imp.marks};
  markedCards = {...markedCards, ...imp.markedCards};
  conditions = {...conditions, ...imp.conditions};
  manualMatches = {...manualMatches, ...imp.manual};
  const seenKw = new Set(favorites.map(f => normText(f.keyword)));
  for (const f of d.favorites || [])
    if (f && f.keyword && !seenKw.has(normText(f.keyword))) favorites.push(f);
  saveMarks(); saveConditions(); saveFavorites(); saveManual();
  applyAllManual(); render();
  return Object.keys(d.marks || {}).length;
}
async function syncDialog(){
  let code = "";
  try { code = await makeSyncCode(); } catch {}
  const link = location.origin + location.pathname + "#sync=" +
    encodeURIComponent(code);
  const answer = prompt(
    "Synka mellan enheter (utan konto):\n" +
    "• Öppna länken nedan på andra enheten, ELLER kopiera koden och " +
    "klistra in den här på andra enheten.\n" +
    "• Import slår ihop märkningar/skick/favoriter/manuella matchningar.\n" +
    "• Koden innehåller din data — dela den bara med dig själv.\n\n" +
    "Länk (kopiera hela raden):\n" + link + "\n\n" +
    "…eller klistra in en kod/länk från andra enheten här och tryck OK:",
    code);
  if (answer == null || answer.trim() === code) return;
  try {
    const n = await importSyncCode(answer);
    alert(`Synkat! ${n} märkningar importerade/sammanslagna.`);
  } catch (e) { alert("Kunde inte läsa synkkoden (" + e.message + ")."); }
}
// --- Notiser + prislarm -------------------------------------------------
// Webbläsarnotis via service worker (PWA) när sidan/appen är öppen;
// riktig push när appen är stängd kräver en push-server, som en ren
// GitHub Pages-sida inte har — det sägs ärligt i sidfoten.
const NOTIFIED_KEY = "pokemon-tradera-notified-v1";
let notified = {};
try { notified = JSON.parse(localStorage.getItem(NOTIFIED_KEY)) || {}; } catch {}
function notifyOnce(key, title, body, url){
  // notified[key]: tal = gammalt format (visad+skickad), objekt =
  // {page:ts} visad i sidan, {page:ts, phone:ts} även mobilnotis.
  // Saknas notistillstånd bränns inte nyckeln: ges tillstånd inom
  // 5-minutersfönstret skickas mobilnotisen vid nästa kontroll.
  const prev = notified[key];
  if (typeof prev === "number" || (prev && prev.phone)) return;
  const entry = (prev && typeof prev === "object") ? prev : {};
  if (!entry.page) { showNotice(title, body, url); entry.page = Date.now(); }
  if (window.Notification && Notification.permission === "granted") {
    entry.phone = Date.now();
    const opts = {body, tag:key, renotify:true,
      icon:"assets/icon-192.png?v=20261217pokeball2",
      badge:"assets/icon-192.png?v=20261217pokeball2",
      data:{url: url || "index.html"}};
    if (window.__psgNotify) window.__psgNotify(title, body, url || "index.html");
    else if (navigator.serviceWorker && navigator.serviceWorker.ready)
      navigator.serviceWorker.ready.then(reg =>
        reg.showNotification(title, opts)).catch(() => {});
    else try { new Notification(title, opts); } catch {}
  }
  notified[key] = entry;
  const keys = Object.keys(notified);
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500))
    delete notified[k];
  try { localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified)); } catch {}
}
function showNotice(title, body, url, links){
  // 🔔-menyn högst upp samlar alla notiser (assets/notice-menu.js);
  // gamla rutan nedan är bara fallback om modulen saknas.
  if (window.PokeNotices) { window.PokeNotices.add(title, body, url, links); return; }
  const box = $("favNotice");
  box.hidden = false;
  const row = document.createElement("div");
  // Robin 2026-12-19: länk på fyndnotifikationerna — även notisen i
  // sidan ska gå direkt till annonsen, inte bara mobilnotisen.
  const safe = u => /^https:\/\//.test(u || "") ? u : null;
  const all = [...(safe(url) ? [{url: safe(url), text: "Till annonsen ↗"}] : []),
               ...(links || []).filter(l => safe(l.url))];
  row.innerHTML = `<strong>${esc(title)}</strong> ${esc(body)}` +
    all.map(l => ` <a href="${esc(l.url)}">${esc(l.text)}</a>`).join(" ·");
  box.prepend(row);
  if (!$("favNoticeClose")) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.id = "favNoticeClose"; btn.textContent = "Stäng";
    btn.addEventListener("click", () => { box.hidden = true; box.innerHTML = ""; });
    box.appendChild(btn);
  }
}
// Prislarm: favoritannons vars nuvarande bud ligger under maxbudet
// för 35% profit. Kollas vid laddning och varje datauppdatering.
function checkPriceAlarms(){
  if (!favorites.length) return;
  for (const c of cards) {
    if (isEndedCard(c) || !isFavorite(c)) continue;
    const mb = maxBidFor(c);
    if (mb && c.currentPriceSek != null && c.currentPriceSek <= mb.mb &&
        !(isVinted(c) && c.buyerTotalPriceSek == null))
      notifyOnce("alarm:" + (isVinted(c) ? "vinted:" : "") + rawCardKey(c),
        "🔔 Prislarm under maxbud",
        `${c.title}${MIX ? " (" + SOURCE_LABEL[c.source || "tradera"] + ")" : ""} — pris ${kr(c.currentPriceSek)}, maxbud ${kr(mb.mb)}` +
        (mb.exclShip ? " EXKLUSIVE FRAKT" : ""), listingUrl(c));
  }
}
// Nya fynd (Robin 2026-12-18): notis om nyligen upplagda kort med
// väldigt lågt startbud/pris och högt värde. "Ny" = annons-id som
// inte fanns vid förra datahämtningen (samma seen-listor som
// favoritnotisen; första laddningen seedar bara, ingen notis för
// det som redan låg ute). Trösklar: exakt matchning (verified-
// Comparison — osäker/graderat/förseglat/lot/misstänkt/osäkert pris
// ger aldrig notis), värde ≥500 kr och bud/pris ≤10 % av värdet,
// samt maxbud ska finnas (frakten får inte äta marginalen).
// Vinted-priset i mixen är total inkl. köparskydd. Dygnsbyte på
// Tradera (hela dagens avslut är "nya") och Vinted-katalogens
// rotation kan göra hundratals annonser nya på en gång — då är de
// inte nyligen upplagda, så en batch där >25 % (och >50 st) är nya
// seedas tyst i stället för att spamma. Max 5 notiser per batch,
// högst värde först; resten sammanfattas i sidan. Kryssrutan
// #newDealNotify stänger av; ikryssning begär notistillstånd.
const NEW_DEAL_MIN_VALUE_SEK = 500;
const NEW_DEAL_MAX_RATIO = 0.10;
// Stärkta fyndnotiser (Robin 2026-12-20 "Alla 3"): dyrare kort
// räcker med större marginal i kronor — värde ≥1 000 kr och
// bud/pris ≤25 % av värdet är också fynd, inte bara ≤10 %.
const NEW_DEAL_BIG_VALUE_SEK = 1000;
const NEW_DEAL_BIG_MAX_RATIO = 0.25;
const isDealRatio = (value, price) => price != null && !!value &&
  ((value >= NEW_DEAL_MIN_VALUE_SEK && price <= value * NEW_DEAL_MAX_RATIO) ||
   (value >= NEW_DEAL_BIG_VALUE_SEK && price <= value * NEW_DEAL_BIG_MAX_RATIO));
const NEW_DEAL_KEY = "pokemon-newdeal-notify-v1";
function newDealEnabled(){
  try { return localStorage.getItem(NEW_DEAL_KEY) !== "0"; }
  catch { return true; }
}
function isNewDeal(c){
  if (isEndedCard(c) || markOf(c) === "uninterested") return false;
  if (!verifiedComparison(c)) return false;
  const value = effectivePriceSek(c);
  // Vinted utan känd total inkl. avgift: annonspriset ensamt får
  // inte trigga fyndnotis (samma regel som Vinted-sidan).
  if (isVinted(c) && c.buyerTotalPriceSek == null) return false;
  const price = c.currentPriceSek;
  if (!isDealRatio(value, price)) return false;
  return !!maxBidFor(c);
}
function checkNewDealNotifications(freshGroups){
  if (!newDealEnabled()) return;
  for (const {source, fresh, total} of freshGroups || []) {
    if (!fresh.length) continue;
    if (fresh.length > 50 && fresh.length > total * 0.25) continue;
    const hits = fresh.filter(isNewDeal)
      .sort((a, b) => effectivePriceSek(b) - effectivePriceSek(a));
    for (const c of hits.slice(0, 5)) {
      const mb = maxBidFor(c);
      notifyOnce("newdeal:" + source + ":" + rawCardKey(c),
        "💎 Nytt kort, lågt " + (source === "tradera" ? "bud" : "pris/bud") +
          " på " + SOURCE_LABEL[source],
        `${c.title} — ${source === "vinted" ? "pris" : "bud"} ` +
        `${kr(c.currentPriceSek)}, värde ${kr(effectivePriceSek(c))}, ` +
        `maxbud ${kr(mb.mb)}` + (mb.exclShip ? " EXKLUSIVE FRAKT" : ""),
        listingUrl(c));
    }
    if (hits.length > 5)
      showNotice("💎 Fler nya fynd på " + SOURCE_LABEL[source],
        `${hits.length - 5} till fynd (värde ≥${NEW_DEAL_MIN_VALUE_SEK} kr ` +
        `och bud/pris ≤${Math.round(NEW_DEAL_MAX_RATIO * 100)} %, eller ` +
        `värde ≥${NEW_DEAL_BIG_VALUE_SEK} kr och ≤${Math.round(NEW_DEAL_BIG_MAX_RATIO * 100)} %):`,
        null, hits.slice(5, 15).map(c => ({url: listingUrl(c), text: c.title})));
  }
}
(function initNewDealToggle(){
  const box = $("newDealNotify");
  if (!box) return;
  box.checked = newDealEnabled();
  box.addEventListener("change", () => {
    try { localStorage.setItem(NEW_DEAL_KEY, box.checked ? "1" : "0"); }
    catch {}
    if (box.checked && window.Notification &&
        Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
  });
})();
// Intresserade med ≤5 min kvar: notis en gång per annons.
function checkEndingSoonNotifications(){
  const now = Date.now();
  for (const c of visibleCards()) {
    if (markOf(c) !== "interested") continue;
    const left = new Date(c.endDate) - now;
    if (left > 0 && left <= 5 * 60 * 1000)
      notifyOnce("soon:" + rawCardKey(c), "⏳ 5 minuter kvar",
        `${c.title} — ${timeLeft(c.endDate)}, bud ${kr(c.currentPriceSek)}`,
        listingUrl(c));
  }
}
// Fynd som slutar snart (Robin 2026-12-20 "Alla 3"): fyndnotisen
// ovan gäller bara NYA annonser — ett fynd som legat ute missades
// helt. Nu notiseras även befintliga Tradera-fynd med ≤60 min
// kvar: exakt matchning, värde ≥500 kr, bud ≤50 % av värdet och
// under maxbudet. En gång per annons, max 3 per kontroll,
// högst värde först. Samma av/på-kryssruta som nya fynd.
const ENDING_DEAL_MAX_RATIO = 0.50;
function isEndingDeal(c, now){
  if (isVinted(c) || isEndedCard(c) || markOf(c) === "uninterested")
    return false;
  const left = new Date(c.endDate) - now;
  if (!(left > 0 && left <= 60 * 60 * 1000)) return false;
  if (!verifiedComparison(c)) return false;
  const value = effectivePriceSek(c), price = c.currentPriceSek;
  if (!value || value < NEW_DEAL_MIN_VALUE_SEK) return false;
  if (price == null || price > value * ENDING_DEAL_MAX_RATIO) return false;
  const mb = maxBidFor(c);
  return !!mb && price < mb.mb;
}
function checkEndingDealNotifications(){
  if (!newDealEnabled()) return;
  const now = Date.now();
  const hits = visibleCards().filter(c => isEndingDeal(c, now))
    .sort((a, b) => effectivePriceSek(b) - effectivePriceSek(a));
  for (const c of hits.slice(0, 3)) {
    const mb = maxBidFor(c);
    notifyOnce("endingdeal:" + rawCardKey(c),
      "💎 Fynd slutar snart på " + SOURCE_LABEL[c.source || "tradera"],
      `${c.title} — ${timeLeft(c.endDate)}, bud ${kr(c.currentPriceSek)}, ` +
      `värde ${kr(effectivePriceSek(c))}, maxbud ${kr(mb.mb)}` +
      (mb.exclShip ? " EXKLUSIVE FRAKT" : ""),
      listingUrl(c));
  }
}
// iOS pausar timers i bakgrunden: kontrollera direkt när appen
// kommer tillbaka i förgrunden, så 5-minutersnotisen inte missas.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    checkEndingSoonNotifications();
    checkEndingDealNotifications();
  }
});

// --- Robins 10 uppdateringar: delade hjälpare -----------------------
// 7 Samling: ägda kort per produkt (delas alla vyer via localStorage).
function ownedList(){ try{return JSON.parse(localStorage.getItem("pokemon-owned-v1"))||[];}catch{return [];} }
function ownedKey(c){ const cm=c.cardmarket;
  return cm&&cm.idProduct?"p:"+cm.idProduct:
    [cm?.name||c.title,cm?.setName||"",cm?.cardNumber||""].join("|"); }
function isOwned(c){ const k=ownedKey(c); return ownedList().some(o=>o.key===k); }
// 6 Snabbköp: pris/bud som andel av (skick)värdet, bara exakt matchning.
// Vinted kräver känd total inkl. avgift, annars ingen andel.
function priceRatio(c){ if(!verifiedComparison(c))return null;
  if(isVinted(c)&&c.buyerTotalPriceSek==null)return null;
  const v=effectivePriceSek(c);
  return v&&c.currentPriceSek!=null?c.currentPriceSek/v:null; }
// 8 Prisutveckling: Cardmarket trend mot 30-dagars snitt.
function priceTrendLine(c){ const cm=c.cardmarket;
  if(!verifiedComparison(c)||!cm||!(cm.trendEur>0)||!(cm.avg30Eur>0))return "";
  const pct=Math.round((cm.trendEur/cm.avg30Eur-1)*100);
  const arrow=pct>2?"↗":pct<-2?"↘":"→";
  return `<div class="small trend-line">${arrow} Prisutveckling: trend ${pct>0?"+":""}${pct}% mot 30-dagars snitt (${esc(cm.trendEur)} € mot ${esc(cm.avg30Eur)} €)</div>`; }
// 4+7 knappar under kortet; fotjämförelsen hanteras av upgrades10.js.
// Skarp Tradera-bild: små format (thumbs/minithumb/preview) är
// samma foto suddigt — byt till images-formatet. Arkivposter i
// Avslutade har ofta bara thumbnailen sparad och blev suddiga
// över hela kortbredden (Robin 2026-12-19).
function sharpPhoto(u){
  try{ const x=new URL(u);
    if(x.hostname==="img.tradera.net")
      x.pathname=x.pathname.replace(
        /^\/(preview|thumbs|multithumb|minithumb|medium|250-square|large-fit|large)\//,
        "/images/");
    return x.href;
  }catch{ return u; } }
function sellerPhotos(c){
  // Alla säljarbilder till popupen (Tradera sellerImages ur detalj-
  // anropet, Vinted sellerImages ur katalogen). Bara https på
  // Traderas/Vinteds bildvärdar; huvudfotot först som reserv.
  const ok=u=>{ try{const x=new URL(u);
    return x.protocol==="https:"&&(x.hostname==="img.tradera.net"||
      x.hostname==="vinted.net"||x.hostname.endsWith(".vinted.net"))?x.href:null;
  }catch{return null;} };
  // Bara stora bilder i popupen: finns sellerImages/sellerImageLarge
  // läggs thumbnailen INTE till som extra bild — den är samma foto i
  // litet format och blev en suddig bild att bläddra till. Thumbnail
  // bara som enda reserv när ingen stor bild finns (popupen byter
  // då Tradera-thumbs mot large-fit).
  const big=(Array.isArray(c.sellerImages)?c.sellerImages:[])
    .map(ok).filter(Boolean);
  if(big.length){
    // Befintlig data kan bära samma foto i flera Tradera-format
    // (images/preview/thumbs/minithumb — Pinsir 9/64 2026-12-19):
    // slå ihop till EN bild per foto, största formatet, och byt
    // små format mot images/ så bläddringen aldrig visar suddigt.
    const rank=u=>/\/images\//.test(u)?4:/large-fit|\/large\//.test(u)?3
      :/\/preview\//.test(u)?2:/thumbs|multithumb|250-square/.test(u)?1:0;
    const byPhoto=new Map();
    for(const u of big){
      let src=u, key=u;
      try{ const x=new URL(u);
        if(x.hostname==="img.tradera.net"){
          key=x.hostname+x.pathname.replace(
            /^\/(images|preview|thumbs|multithumb|minithumb|medium|250-square|large-fit|large)\//,"/");
          x.pathname=x.pathname.replace(
            /^\/(preview|thumbs|multithumb|minithumb|medium|250-square|large-fit|large)\//,"/images/");
          src=x.href;
        } else {
          key=x.hostname+x.pathname.replace(/\/(f\d+|\d+x\d+)\//,"/");
        }
      }catch{}
      if(!byPhoto.has(key)||rank(src)>rank(byPhoto.get(key)))
        byPhoto.set(key,src);
    }
    return [...byPhoto.values()];
  }
  const list=[c.sellerImageLarge,c.thumbnail,c.sellerImage]
    .map(ok).filter(Boolean).map(sharpPhoto);
  return list.length?[list[0]]:[]; }
function upgradeActions(c){ const cm=c.cardmarket, own=isOwned(c);
  // Jämför skickfoto-knappen borttagen (Robin 2026-12-19): pilar
  // direkt vid annonsbilden bläddrar bilderna, tryck på bilden
  // öppnar popupen med zoom (upgrades10.js).
  return `<div class="marks upgrade-actions">`+
    `<button type="button" data-owned-key="${esc(ownedKey(c))}" data-owned-name="${esc(cm?.name||c.title)}" data-owned-set="${esc(cm?.setName||"")}" data-owned-label="${esc(cm?.cardNumber||"")}" data-owned-product="${esc(cm?.idProduct||"")}" class="${own?"active":""}" aria-pressed="${own}">${own?"📚 Äger ✓":"📚 Äger"}</button></div>`; }
// Pilar höger/vänster direkt vid annonsbilden (Robin 2026-12-19):
// bläddra bara säljarbilderna, ingen kortbild (Robin 2026-12-19:
// "Ta bort kortbild"). Räknare visar var man är; tryck på bilden
// öppnar popupen (zoom) på samma bild.
function gallerySlides(c, img){
  const photos=sellerPhotos(c).filter(u=>u!==c.cardImage);
  const slides=photos.map((u,i)=>({src:u,seller:true,
         label:photos.length>1?`Säljarens foto ${i+1} av ${photos.length}`:"Säljarens foto"}));
  return slides.length?slides:(img&&img!==c.cardImage?[{src:sharpPhoto(img),label:"Säljarens foto",seller:true}]:[]);
}
function galleryAttrs(c, img){
  const slides=gallerySlides(c,img);
  if(!slides.length) return "";
  return ` data-gallery-slides="${esc(encodeURIComponent(JSON.stringify(slides)))}" data-gallery-index="0"`;
}
function galleryArrows(c, img){
  const slides=gallerySlides(c,img);
  if(slides.length<2) return "";
  return `<button type="button" class="gallery-arrow prev" data-gallery-prev aria-label="Föregående bild">‹</button>`+
    `<button type="button" class="gallery-arrow next" data-gallery-next aria-label="Nästa bild">›</button>`+
    `<span class="gallery-count" data-gallery-count>1/${slides.length} · ${esc(slides[0].label)}</span>`;
}
// Budhistorik-rad (3): visas nu på alla kort med historik, inte bara intressanta. rör sig budet eller står det still?
function bidHistoryLine(c){
  const hist = (c.bidHistory || []).filter(p => p && p.priceSek != null);
  if (hist.length < 2) return "";
  const first = hist[0], last = hist[hist.length - 1];
  const prices = hist.map(p => p.priceSek);
  const max = Math.max(...prices), min = Math.min(...prices);
  const blocks = "▁▂▃▄▅▆▇█";
  const spark = prices.map(p => blocks[max === min ? 0
    : Math.round((p - min) / (max - min) * 7)]).join("");
  const hours = Math.max(0, Math.round(
    (new Date(last.t) - new Date(first.t)) / 360000) / 10);
  const moved = last.priceSek !== first.priceSek ||
    (last.bidCount ?? 0) !== (first.bidCount ?? 0);
  return `<div class="small bidhist" data-bidhist>📈 Budhistorik ${spark} ` +
    `${kr(first.priceSek)} → ${kr(last.priceSek)}` +
    (first.bidCount != null && last.bidCount != null
      ? ` · ${first.bidCount} → ${last.bidCount} bud` : "") +
    (hours ? ` · senaste ${hours} h` : "") +
    (moved ? "" : " · står still") +
    (((last.bidCount ?? 0) - (first.bidCount ?? 0) >= 3 ||
      (first.priceSek > 0 && last.priceSek >= first.priceSek * 1.2))
      ? " · ⚠️ budkrig på gång" : "") +
    (c.liveAt ? ` · <span class="live-dot">● live</span>` : "") + `</div>`;
}
// Säljarsamfrakt: flera kort hos samma säljare med EN frakt.
// Antagnade som visas öppet: en frakt = högsta enskilda frakten
// (kontrollera säljarens villkor — samfrakt är inte garanterad).
function combinedShippingPanel(list, title, force){
  // Samfrakt även i Mix (punkt 7): Vinted-kort räknas med (total
  // inkl. avgift, frakt okänd = EXKLUSIVE FRAKT), Tradera-kort
  // bara pågående. Gruppen är en säljare på EN källa — samfrakt
  // över plattformar antas aldrig.
  const exact = list.filter(c => verifiedComparison(c) &&
    effectivePriceSek(c) &&
    (isVinted(c) ? c.buyerTotalPriceSek != null
                 : new Date(c.endDate) > Date.now()));
  if (exact.length < 2 && !force) return "";
  const value = exact.reduce((s,c) => s + effectivePriceSek(c), 0);
  const bids = exact.reduce((s,c) => s +
    ((isVinted(c) ? c.buyerTotalPriceSek : c.currentPriceSek) || 0), 0);
  const ships = exact.map(c => c.shippingSek).filter(v => v != null);
  const oneShip = ships.length ? Math.max(...ships) : null;
  const totalMax = exact.length
    ? Math.max(0, Math.floor(value / 1.35 - (oneShip || 0))) : 0;
  // Utfall vid nuvarande bud totalt (inte vid maxbudet):
  // negativt visas som potentiell förlust med kr och %.
  const outcome = exact.length
    ? outcomeAtPrice(value, bids, oneShip || 0) : null;
  const separate = exact.reduce((s,c) => {
    const mb = maxBidFor(c); return s + (mb ? mb.mb : 0); }, 0);
  // Varje kort redovisas (Robin 2026-12-20): totalsummorna
  // byggs av samma siffror som korten visar på startsidan
  // (effectivePriceSek/maxBidFor/potentialProfitSek), och kort
  // utan exakt värde räknas öppet som ej medräknade i pengar
  // i stället för att tyst försvinna ur uträkningen.
  const notCounted = list.length - exact.length;
  const perCardProfit = exact.reduce((s,c) =>
    s + (potentialProfitSek(c) || 0), 0);
  return `<div class="panel"><strong>📦 Samfrakt — ${esc(title)}</strong>` +
    `<div class="quick">` +
    `<div><span>${exact.some(isVinted) ? "Pris totalt inkl. avgift" : "Nuvarande bud totalt"}</span><strong>${kr(bids)}</strong></div>` +
    `<div><span>Värde totalt</span><strong>${kr(value)}</strong></div>` +
    `<div><span>Maxbud totalt (35%)</span><strong>${kr(totalMax)}</strong></div>` +
    `<div class="${outcome && outcome.amount < 0 ? "q-bad" : outcome && outcome.amount > 0 ? "q-good" : ""}"><span>${outcome && outcome.amount < 0 ? "Potentiell förlust" : "Potentiell vinst"}</span><strong>${outcome ? outcomeText(outcome) : "–"}</strong>${outcome ? `<small>${outcomePctText(outcome)} · vid nuvarande bud totalt${oneShip != null ? " inkl. en frakt" : " före frakt"}</small>` : ""}</div></div>` +
    `<div class="small">Räknat per kort som på startsidan: ${exact.length} av ${list.length} kvarvarande har exakt värde och räknas i totalsummorna` +
    (notCounted ? `; ${notCounted} utan exakt värde räknas inte i pengar men visas nedan` : "") +
    `. Kortens egna maxbud summerar ${kr(separate)} och eget utfall vid nuvarande pris ${perCardProfit < 0 ? "−" + kr(-perCardProfit) : kr(perCardProfit)} (vinst/förlust per kort som på korten). Samfrakt räknar EN frakt` +
    (oneShip != null ? ` (${kr(oneShip)}, högsta enskilda)` : " (okänd — EXKLUSIVE FRAKT)") +
    ` i stället för ${exact.length} separata` +
    (separate && totalMax > separate
      ? ` — samfrakt höjer maxbudet med ${kr(totalMax - separate)}` : "") +
    `. Kontrollera säljarens samfraktvillkor; okänd frakt är inte gissad.</div></div>`;
}
function saveConditions(){
  syncStoresFromStorage();
  saveKind("conditions", conditions);
}
function setCondition(c, value){
  const k = cardKey(c);
  if (CONDITION_LABEL[value]) { conditions[k] = value;
    tombstones.conditions.delete(k); }
  else { delete conditions[k]; tombstones.conditions.add(k); }
  saveConditions(); render(k);
}
// Skick bedöms bara i annonsprofilen (Robin 2026-12-20):
// listing-profile.js bygger väljaren därifrån via denna brygga.
// Bedömt skick syns som badge på korten på alla sidor
// (Tradera/Vinted/Mix delar samma lagring per källa).
window.PokeCondition = {
  options: CONDITIONS,
  setByKey(key, value){
    const c = visibleCards().find(x => cardKey(x) === key);
    if (c) setCondition(c, value);
    return !!c;
  },
};
function setMark(c, mark){
  const k = cardKey(c);
  if (marks[k] === mark) { delete marks[k]; delete markedCards[k];
    tombstones.marks.add(k); tombstones.markedCards.add(k); } // klick igen = ångra
  else {
    tombstones.marks.delete(k); tombstones.markedCards.delete(k);
    marks[k] = mark; markedCards[k] = c;
    // Diskret tillståndsflöde utan egen knapp: be om notistillstånd
    // när en annons markeras intressant (5-minutersnotisen).
    if (mark === "interested" && window.Notification &&
        Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
  }
  saveMarks(); render(k);
}
// ♥ intresse i annonsprofilen (Robin 2026-12-21): listing-profile.js
// togglar intresse via samma setMark som listknappen.
window.PokeInterested = {
  toggleByKey(key){
    const c = visibleCards().find(x => cardKey(x) === key);
    if (!c) return null;
    setMark(c, "interested");
    return marks[key] === "interested";
  },
};
function updateMarkCounts(){
  let ni = 0, nu = 0, ne = 0, nm = 0;
  const now = Date.now();
  for (const c of visibleCards()) {
    const m = markOf(c);
    const ended = isEndedCard(c);
    // Felmatchade: misstänkta + manuellt korrigerade, även korrigerade.
    if (c.suspect || manualOf(c)) nm++;
    // Märkta avslutade hör hemma i Avslutade-fliken, ingen annanstans.
    if (ended && m) ne++;
    else if (m === "interested") ni++;
    else if (m === "uninterested") nu++;
  }
  $("nInterested").textContent = ni;
  $("nUninterested").textContent = nu;
  $("nEnded").textContent = soldIndex ? (soldIndex.visible ?? soldIndex.total) : ne;
  $("nMismatched").textContent = nm;
  $("nFavorites").textContent = favorites.length;
}

function timeLeft(end){
  const ms = new Date(end) - Date.now();
  if (ms <= 0) return "Avslutad";
  const s = Math.floor(ms/1000), m = Math.floor(s/60), h = Math.floor(m/60);
  if (h) return `${h} h ${m%60} min`; // sekunder bort över 1 h så ♥ får plats bredvid tiden
  if (m) return `${m} min ${s%60} s kvar`;
  return `${s} s kvar`;
}
function esc(s){const d=document.createElement("div");d.textContent=s??"";return d.innerHTML.replace(/"/g,"&quot;")}
// Bara säljarbilder visas (ingen kortbild, Robin 2026-12-19).
// Faller den stora säljarbilden: Traderas thumbnail som reserv,
// annars platshållare — aldrig en kortbild.
function imgFallback(img){
  const thumb = img.dataset.thumb;
  if (thumb && img.src !== thumb && !img.dataset.triedThumb) {
    img.dataset.triedThumb = "1"; img.src = thumb;
    img.classList.remove("cardimg"); img.classList.add("thumb"); return;
  }
  // Pröva annonsens övriga säljarfoton innan platshållaren
  // (Vinted-bilder, Robin 2026-12-20): ett trasigt huvudfoto
  // ska inte dölja resten av galleriet.
  try {
    const wrap = img.closest(".imgwrap");
    const slides = JSON.parse(decodeURIComponent(
      wrap?.dataset.gallerySlides || "[]"));
    const tried = new Set((img.dataset.triedSlides || "")
      .split("\n").filter(Boolean));
    tried.add(img.src);
    const next = slides.map(s => s.src).find(u => u && !tried.has(u));
    if (next) {
      img.dataset.triedSlides = [...tried].join("\n");
      img.src = next; return;
    }
  } catch {}
  img.outerHTML = `<div class="noimg"><span>🃏</span><small>Säljarfoto saknas</small></div>`;
}

// Samma nyckel som fetch.py: id först, annars namn.
function sellerKey(c){
  const base = c.sellerId != null ? "id:" + c.sellerId
    : c.seller ? "name:" + c.seller.trim().toLowerCase() : "";
  // I mix-vyn är samma säljarnamn på Tradera och Vinted olika säljare.
  return base && MIX ? (c.source || "tradera") + "|" + base : base;
}
// Kvarvarande per säljare räknas live i klienten (Robin
// 2026-12-20: uträkningarna i säljarvyn stämde inte). Serverns
// sellerCount räknar hela dagens lista inklusive redan
// avslutade, så kortet kunde säga "12 kvar" medan säljarvyn
// visade färre. Samma urval som säljarvyn: visibleCards utan
// avslutade. Cache byggs en gång per render, inte per kort.
let sellerRemainingCache = null;
function sellerRemainingCount(c){
  if (!sellerRemainingCache) {
    sellerRemainingCache = new Map();
    for (const x of visibleCards()) {
      if (isEndedCard(x)) continue;
      const k = sellerKey(x);
      if (k) sellerRemainingCache.set(k,
        (sellerRemainingCache.get(k) || 0) + 1);
    }
  }
  return sellerRemainingCache.get(sellerKey(c)) || 0;
}
function fillSellers(){
  sellerRemainingCache = null;
  const counts = new Map();
  for (const c of cards) {
    const k = sellerKey(c);
    if (!k) continue;
    const e = counts.get(k) || {name: (c.seller || ("Säljare " + c.sellerId)) +
      (MIX ? " (" + SOURCE_LABEL[c.source || "tradera"] + ")" : ""), n: 0, total: 0};
    e.total++;
    if (!isEndedCard(c)) e.n++;
    counts.set(k, e);
  }
  // Bara säljare med minst 2 auktioner idag i listan (annars tusentals
  // rader); enstaka säljare nås via säljarnamnet på kortet/sökningen.
  const opts = [...counts.entries()].filter(([,e]) => e.total >= 2)
    .sort((a,b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name, "sv"));
  const prevSeller = $("seller").value;
  $("seller").innerHTML = `<option value="">Alla säljare (${counts.size})</option>` +
    opts.map(([k,e]) => `<option value="${esc(k)}">${esc(e.name)} (${e.n} st)</option>`).join("");
  if (prevSeller && [...$("seller").options].some(o => o.value === prevSeller))
    $("seller").value = prevSeller;
}
// Säljarvy (Robin 2026-12-20): tryck på säljaren samlar ALLA
// säljarens kvarvarande annonser på ett ställe, närmast avslut
// först — andra filter/vyer får inte gömma några av dem.
function sellerRemainingPanel(list, name){
  const next = list.filter(c => !isVinted(c) && c.endDate)
    .sort((a,b) => endTime(a) - endTime(b))[0];
  const source = list[0] ? SOURCE_LABEL[list[0].source || "tradera"] : "";
  return `<div class="panel seller-panel"><strong>👤 ${esc(name)}${source ? " · " + source : ""}</strong>` +
    `<div class="small">${list.length} kvarvarande ${list.some(isVinted) ? "annonser" : "auktioner"} samlade` +
    (next ? ` · nästa avslut om ${timeLeft(next.endDate)}` : "") +
    ` · närmast avslut först.</div>` +
    `<button type="button" data-clear-seller>Visa alla säljare</button></div>`;
}
function filterSeller(key){
  endedKept.clear();
  const sel = $("seller");
  if (key && ![...sel.options].some(o => o.value === key)) {
    const c = cards.find(x => sellerKey(x) === key);
    const o = document.createElement("option");
    o.value = key;
    o.textContent = `${c?.seller || "Säljare"}${MIX && c ? " (" + SOURCE_LABEL[c.source || "tradera"] + ")" : ""} (${c ? sellerRemainingCount(c) : 1} kvar)`;
    sel.appendChild(o);
  }
  sel.value = key;
  // Samla allt kvar: nollställ filter som kan gömma säljarens
  // annonser, gå till huvudvyn och sortera på närmast avslut.
  view = "all";
  document.querySelectorAll("[data-view]").forEach(x =>
    x.classList.toggle("active", x.dataset.view === "all"));
  for (const id of ["q","kind","condition"]) if ($(id)) $(id).value = "";
  for (const id of ["onlyMatched","hideOverMaxbid","profitFirst",
      "quickBuy","dupCheapest","hideOwned"])
    if ($(id)) $(id).checked = false;
  if ($("sort")) $("sort").value = "end";
  shown = Math.max(PAGE, cards.filter(c =>
    sellerKey(c) === key && !isEndedCard(c)).length);
  render();
  window.scrollTo({top: 0, behavior: "smooth"});
}

window.PokeFilterSeller = filterSeller;
function verifiedComparison(c) {
  const cm=c.cardmarket;
  // Japanskt kort: exakt identitet (promokod/namn+nummer) räcker
  // — värdet kommer från japanska priser, Cardmarket-produkten
  // kan saknas när den inte är entydig (Robin 2026-12-20).
  const japaneseExact = window.pcIsJapanese && window.pcIsJapanese(c) &&
    c.kind==="ungraded" && !isNonSingle(c) && !c.suspect &&
    !c.priceUncertain && !(cm && cm.priceUncertain) &&
    !flagBlocked(c) &&
    ((cm && cm.language==="ja" && cm.confidence==="exact" &&
      cm.candidates===1) ||
     (window.pcJapaneseEntry && !!window.pcJapaneseEntry(c)));
  // Shadowless/1st edition: exakt identitet + hämtat
  // PriceCharting-variantpris räcker (Robin 2026-12-20);
  // Cardmarket-produkten i datan är unlimited-trycket.
  const variantExact = window.pcVariantExact &&
    window.pcVariantExact(c) && c.kind==="ungraded" &&
    !isNonSingle(c) && !flagBlocked(c) &&
    Number.isFinite(basePriceSek(c));
  return japaneseExact || variantExact || (!!cm && cm.confidence==="exact" && Number.isInteger(cm.idProduct) &&
    (cm.candidates===1 || cm.productMatch==="verified-id" || cm.productMatch==="manual") && c.kind==="ungraded" && !isNonSingle(c) && !c.suspect && !c.priceUncertain && !cm.priceUncertain && !flagBlocked(c));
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
  // Classic-nytryck: det räcker att skriva 30th (eller
  // celebrations/classic collection) efter kortnumret, t.ex.
  // "203/193 30th" = Magikarp 030/30 i 30th Classic Collection,
  // inte Paldea Evolved-originalet 203/193 (Robin 2026-12-18).
  // Fraktionen är originalets tryckta nummer; indexlabeln
  // (030/30) fungerar också. Huvudsetets nämnare (138/128) är
  // huvudsetet och går den vanliga vägen nedan.
  const nt = normText(input);
  const classicTargets = /\b(30th|30 (arsjubileum|ars|ar|anniversary))\b/.test(nt)
      ? ["30th-c"]
    : /\bcelebrations\b/.test(nt) ? ["cel25cc"]
    : nt.includes("classic collection") ? ["30th-c", "cel25cc"] : null;
  if (classicTargets && window.classicPrintedNum) {
    const cfm = /\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*(\d{2,3})\b/.exec(input);
    if (!(cfm && classicTargets[0] === "30th-c" && Number(cfm[2]) === 128)) {
      for (const s of sets) {
        if (!classicTargets.includes(s.id)) continue;
        for (const [lid, name] of s.cards) {
          const printed = window.classicPrintedNum(s.id, lid);
          const byFrac = cfm && (printed === parseInt(cfm[1], 10) ||
            (Number(cfm[2]) === s.official && lidKey(lid) === lidKey(cfm[1])));
          const byName = !cfm && text.includes(" " + normText(name) + " ");
          const bare = !cfm && !byName && printed != null &&
            new RegExp("\\b0*" + printed + "\\b").test(nt.replace(/\b30th\b/g, " "));
          if (byFrac || byName || bare) add(s, lid, name);
        }
      }
      const cscore = h => text.includes(" " + normText(h.name) + " ") ? 1 : 0;
      return hits.sort((a, b) => cscore(b) - cscore(a));
    }
  }
  // Nummer/setstorlek: 4/102 (ev. med set-/kortnamn för att skilja åt)
  const fm = /\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*(\d{2,3})\b/.exec(input);
  if (fm) {
    // Angivet set vinner över nämnaren (Robin 2026-12-20):
    // "Charizard 4/102 Base Set 2" är Base Set 2 (tryckt 4/130),
    // utan setangivelse är 4/102 Base Set. Bara längsta setnamnet
    // räknas, annars kapas "Base Set 2" av delsträngen "Base Set".
    const stated = sets.filter(s => normText(s.name).length >= 5 &&
      text.includes(" " + normText(s.name) + " "));
    const longest = stated.length
      ? Math.max(...stated.map(s => normText(s.name).length)) : 0;
    const statedIds = new Set(stated
      .filter(s => normText(s.name).length === longest).map(s => s.id));
    for (const s of sets) {
      if (!statedIds.has(s.id)) continue;
      for (const [lid, name] of s.cards)
        if (lidKey(lid) === lidKey(fm[1]) &&
            text.includes(" " + normText(name) + " ")) add(s, lid, name);
    }
    for (const s of sets) {
      if (s.official !== Number(fm[2])) continue;
      for (const [lid, name] of s.cards)
        if (lidKey(lid) === lidKey(fm[1])) add(s, lid, name);
    }
    // Alla alternativ med samma nummer/setstorlek listas numrerade
    // (max 15 i setdb, t.ex. 1/30) — mest relevanta först, men inget
    // döljs av namnmatchningen.
    const score = h =>
      (statedIds.has(h.set.id) ? 2 : 0) +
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
// Setbyte på plats (Robin 2026-12-20): bara registrerade set där
// BÅDE kortnamnet och det tryckta numret stämmer med annonsen.
// Classic-nytryck räknas på originalets tryckta nummer (Misty
// 18/132 finns i Gym Heroes och som 018/30 i 30th Classic).
function setSwitchCandidates(c, sets){
  const cm = c.cardmarket || {};
  const name = normText(cm.name || "");
  const frac = /\b([A-Za-z]{0,4}\d{1,3})\s*\/\s*\d{2,3}\b/
    .exec(cm.cardNumber || c.title || "");
  const num = frac ? lidKey(frac[1]) : lidKey(cm.cardNumber || "");
  if (!name || !num) return [];
  const hits = [];
  for (const s of sets) for (const [lid, n] of s.cards) {
    if (normText(n) !== name) continue;
    const printed = window.classicPrintedNum
      ? window.classicPrintedNum(s.id, lid) : null;
    if (lidKey(lid) === num || (printed != null && lidKey(String(printed)) === num))
      hits.push({set:s, lid, name:n});
  }
  const cur = normText(cm.setName || "");
  return hits.sort((a,b) =>
    (normText(b.set.name) === cur) - (normText(a.set.name) === cur) ||
    a.set.name.localeCompare(b.set.name, "sv"));
}
async function manualMatchPrompt(c, setSwitch = false){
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
  if (setSwitch) {
    hits = setSwitchCandidates(c, sets);
    input = [cm.name, cm.cardNumber].filter(Boolean).join(" ");
    if (!hits.length) {
      alert("Inget registrerat set har både namnet " + (cm.name || "?") +
        " och numret " + (cm.cardNumber || "?") +
        ". Setbyte kräver att namn och nummer stämmer — flagga " +
        "matchningen eller rätta via ⚠️ i stället.");
      return;
    }
  }
  for (const seed of setSwitch ? [] : seeds) {
    if (!seed) continue;
    hits = resolveManualInput(seed, sets);
    if (hits.length) { input = seed; break; }
  }
  if (!setSwitch && !hits.length) {
    const fm = /\b[A-Za-z]{0,4}\d{1,3}\s*\/\s*\d{2,3}\b/.exec(c.title || "");
    if (fm) { hits = resolveManualInput(fm[0], sets); input = fm[0]; }
  }
  if (!setSwitch && !hits.length && cm.name) {
    hits = nameCandidates(cm.name, sets, c.title);
    if (hits.length) input = cm.name;
  }
  // Samma kort i andra set listas också (set som passar), exakt
  // träff först — t.ex. Shining Celebi: Neo Destiny 106/105,
  // sedan 30th Classic Collection och SM Black Star Promos.
  if (!setSwitch && cm.name)
    for (const h of nameCandidates(cm.name, sets, c.title))
      if (!hits.some(x => x.set.id === h.set.id && lidKey(x.lid) === lidKey(h.lid)))
        hits.push(h);
  const removeNote = existing
    ? `\nNuvarande manuell matchning: ${existing.name} · ${existing.setName} ${existing.label}. Skriv "ta bort" för att ta bort den.`
    : "";
  let picked = null;
  while (!picked) {
    if (!hits.length) {
      const typed = prompt(
        "Hittade inga alternativ från annonsen. Skriv kortnummer/set " +
        "för rätt kort, t.ex. 4/102, 203/193 30th eller SVP 85." + removeNote, "");
      if (typed == null) return;
      if (/^ta bort$/i.test(typed.trim()) && existing) {
        delete manualMatches[key]; tombstones.manual.add(key); saveManual();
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
      `${i+1}. ${h.set.name} · ${h.name} ${h.lid}/${h.set.official ?? "?"}` +
      (setSwitch && normText(h.set.name) === normText(cm.setName || "")
        ? " (nuvarande)" : "")).join("\n");
    const moreNote = hits.length > shownHits.length
      ? `\nVisar ${shownHits.length} av ${hits.length} alternativ — skriv kortnummer/set för att smalna av.`
      : "";
    // Det räcker att skriva bara numret (1, 2, ...). Även "1." eller
    // hela raden accepteras. Saknas rätt kort går det att skriva eget
    // kortnummer/set direkt i samma ruta.
    const choice = prompt(setSwitch
      ? `Byt set för ${cm.name || "kortet"} ${cm.cardNumber || ""} — ` +
        `bara registrerade set där namn och nummer stämmer. ` +
        `Skriv bara numret (1–${shownHits.length}):\n${list}` + moreNote +
        `\n\nBytet gäller direkt för alla — ingen acceptans behövs. ` +
        `Det delas med ditt namn (admin ser vem som bytt).`
      : `Lägg till set / välj rätt kort — set som passar, exakt först. Skriv bara numret (1–${shownHits.length}), t.ex. 1:\n${list}` +
        moreNote +
        `\n\nSaknas rätt kort? Skriv eget kortnummer/set, t.ex. 4/102 eller 203/193 30th.` + removeNote,
      "1");
    if (choice == null) return;
    const t = choice.trim();
    if (/^ta bort$/i.test(t) && existing) {
      delete manualMatches[key]; tombstones.manual.add(key); saveManual();
      location.reload(); return;
    }
    const pure = /^(\d{1,3})\.?$/.exec(t) || /^(\d{1,3})\.\s+\S/.exec(t);
    if (pure && shownHits[Number(pure[1]) - 1]) { picked = shownHits[Number(pure[1]) - 1]; break; }
    const nt = normText(t);
    const named = shownHits.filter(h => nt && nt.includes(normText(h.name)) &&
      nt.includes(normText(h.set.name)));
    if (named.length === 1) { picked = named[0]; break; }
    if (setSwitch) {
      // Säkerhet: inget fritt val vid setbyte — bara listan, där
      // namn + nummer redan kontrollerats.
      alert(`Skriv bara numret 1–${shownHits.length} ur listan. ` +
        `Setbyte tillåter bara set där namn och nummer stämmer.`);
      continue;
    }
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
  tombstones.manual.delete(key);
  manualMatches[key] = {input: setSwitch
      ? `setbyte: ${cm.setName || "saknas"} ${cm.cardNumber || ""} → ${setName} ${label}`.slice(0, 100)
      : String(input).trim().replace(/^setbyte:/i, "manuell:"), name, setName, setId:h.set.id,
    label, idProduct, trendEur, avg30Eur, trendHoloEur, avg30HoloEur,
    cardImage, cardImageStandard, card:{...c, suspect:c.suspect}};
  saveManual();
  // Dela rättningen: setbyte gäller direkt för alla (Robin
  // 2026-12-21, ingen acceptans); annan manuell matchning visas
  // gul tills en annan medlem accepterat den.
  if (window.PokeCorrections)
    window.PokeCorrections.publish(c.source || "tradera", c, manualMatches[key])
      .catch(err => alert("Rättningen sparades hos dig, men kunde inte delas med andra: " +
        (err.message || err) + ". Firestore-reglerna för rättningar kan behöva publiceras (se firestore.rules i repot)."));
  applyManual(c);
  if (markedCards[key]) { markedCards[key] = c; saveMarks(); }
  render();
}
// Scroll-bevarande: omritning (skick/märkning) ska inte flytta vyn.
// Fånga översta synliga kortet + dess läge före omritning, återställ efter.
function captureAnchor(keepKey){
  if (window.scrollY < 10) return null;
  const cards=[...document.querySelectorAll("#grid article.card[data-key]")];
  const ki = keepKey ? cards.findIndex(c=>c.dataset.key===keepKey) : -1;
  if (ki >= 0) return {keys:cards.slice(ki,ki+6).map(c=>c.dataset.key),
    top:cards[ki].getBoundingClientRect().top};
  for (let i=0;i<cards.length;i++){
    const r=cards[i].getBoundingClientRect();
    if (r.bottom > 90) return {keys:cards.slice(i,i+6).map(c=>c.dataset.key), top:r.top};
  }
  return null;
}
function restoreAnchor(a){
  if (!a) return;
  for (const k of a.keys){
    const el=document.querySelector(`#grid article.card[data-key="${CSS.escape(k)}"]`);
    if (el){ window.scrollBy(0, el.getBoundingClientRect().top - a.top); return; }
  }
}
// Kortets HTML (utbruten ur render 2026-12-20 så annonsprofilen
// kan byggas även för kort utanför visade listan, t.ex. från en
// notislänk — samma mall/priser som i listan, ingen kopia).
function cardHtml(c, dupGroups){
    const cm = c.cardmarket;
    // Jämförelsepris/% bara vid exakt matchning, ograderat och ej flaggat.
    // Osäker/flaggad/förseglad/graderad: inget pris som ser exakt ut.
    const showPrice = verifiedComparison(c);
    const cond = conditionOf(c);
    const effPrice = effectivePriceSek(c);
    const effDiff = effectiveDiffPct(c);
    // Avslutad men slutpris okänt: sista hämtade bud kan vara
    // timmar gammalt — diff/under-maxbud/vinst mot det vore
    // felaktiga siffror (Charizard ex 111 kr, -95% mot värde).
    const endedPendingFinal = isEndedCard(c) && !isVinted(c) &&
      c.finalPriceSek == null &&
      finalPrices[String(c.id)]?.soldPriceSek == null;
    const diff = (!showPrice || effDiff == null || endedPendingFinal) ? "" :
      `<span class="diff ${effDiff<0?"good":"bad"}">${effDiff>0?"+":""}${effDiff}%</span>`;
    const reason = cm && cm.method ? ` · matchad via ${METHOD[cm.method]||cm.method}${cm.cardNumber?` ${esc(cm.cardNumber)}`:""}` : "";
    const cmLine = cm && !isNonSingle(c) ? `<div class="small">Cardmarket: ${esc(cm.name)}` +
      (cm.setName?` · ${esc(cm.setName)}`:"") + reason +
      ((showPrice||c.priceUncertain) && cm.trendEur!=null?` · trend ${esc(cm.trendEur)} €`:"") +
      ((showPrice||c.priceUncertain) && cm.avg30Eur!=null?` · 30d ${esc(cm.avg30Eur)} €`:"") +
      (c.priceUncertain?` · ⚠️ osäkert pris (trend/30d avviker >10×) — inget diff/maxbud`:"") +
      (window.pcVariantExact && window.pcVariantExact(c)
        ? ` · ${esc(window.pcPrintVariant(c))} — eget variantpris från PriceCharting, Cardmarket-länken söker varianten`
        : cm.confidence==="uncertain"?` · ⚠️ osäker matchning (${esc(cm.reason||`${cm.candidates} varianter`)}) — inget jämförelsepris`:"") +
      (c.suspect?` · ⚠️ misstänkt felmatchning (${esc(c.suspect)})`:"") +
      (c.traderaSuggestion?.suggested?` · Tradera-median sålt: ${kr(c.traderaSuggestion.suggested)}`:"") +
      `</div>` : "";
    // PriceCharting-pris utskrivet likt sökfunktionen (Robin
    // 2026-12-19), bara vid exakt matchning — graderat exakt får
    // också raden (Grade 9/PSA 10 är relevanta där).
    const pcShow = showPrice || (c.kind === "graded" &&
      !isNonSingle(c) && !c.suspect &&
      ((window.pcVariantExact && window.pcVariantExact(c)) ||
       (!!cm && cm.confidence === "exact" &&
        Number.isInteger(cm.idProduct) &&
        (cm.candidates === 1 || cm.productMatch === "verified-id" ||
         cm.productMatch === "manual")) ||
       (window.pcIsJapanese && window.pcIsJapanese(c))));
    const pcLine = window.pcPriceLine ? window.pcPriceLine(c, pcShow) : "";
    // Sålda-snitt likt Cardmarket/PriceCharting-raderna (Robin
    // 2026-12-19), bara verifierade slutpriser ur sålda-arkivet.
    const soldLine = window.SoldArchive?.avgLine
      ? window.SoldArchive.avgLine(c, showPrice) : "";
    const blend = showPrice && window.blendedValueSek
      ? window.blendedValueSek(c) : null;
    // Frakt alltid synlig; okänd visas ärligt, aldrig gissad.
    const shipLine = `<div class="small">🚚 Frakt: ` +
      (c.shippingSek != null ? (c.shippingSek === 0 ? "gratis" : kr(c.shippingSek))
        : c.pickupOnly ? "bara avhämtning" : "okänd — se annonsen") + `</div>` +
      (isVinted(c) && c.buyerTotalPriceSek != null
        ? `<div class="small">Annonspris: ${kr(c.listingPriceSek)} · Vinted-avgift: ${kr(c.buyerProtectionSek)}</div>`
        : "");
    // Maxbud vid exakt matchning, ej flaggat. Äldre data har
    // {low,high} (30–35 %); low är 35 %-värdet. Saknas maxbud i
    // äldre data men frakten är okänd räknas det här, exkl. frakt.
    // Robin 2026-12-20: maxbud/vinst skrivs ut även när budet
    // redan är över — och även när frakten äter hela marginalen
    // (maxbudet blir då 0 eller negativt, förut bara "–").
    // Graderat exakt får värde/maxbud/vinst från PriceChartings
    // pris för betyget (pcGradedSek), aldrig mot löst pris.
    const disp = displayNumbers(c);
    const graded = disp ? disp.graded : null;
    const dispValue = disp ? disp.value : null;
    let mb = disp ? disp.mb : null;
    const exclShip = disp ? disp.exclShip : false;
    const marginEaten = disp ? disp.marginEaten : false;
    // Utfall = värde minus total kostnad vid nuvarande pris
    // (Robin 2026-12-20) — negativt heter Potentiell förlust
    // med kr och %, aldrig "vinst vid maxbud" när priset redan
    // äter värdet. Vid okänd frakt före frakt.
    const isEnded = isEndedCard(c);
    const final = c.finalPriceSek ??
      ((c.source && c.source !== "tradera") ? null : finalPrices[String(c.id)]?.soldPriceSek ?? null);
    const finalBids = c.finalBidCount ??
      ((c.source && c.source !== "tradera") ? null : finalPrices[String(c.id)]?.bidCount ?? null);
    // Snabb-läsning: fyra stora siffror direkt under titeln —
    // nuvarande bud/slutpris, värde, maxbud, potentiell vinst.
    // Grönt = budet under maxbudet, rött = redan över.
    const nowPrice = isEnded && final != null ? final : c.currentPriceSek;
    const nowBids = isEnded && final != null ? finalBids : c.bidCount;
    // Vinted: under/över maxpris kan bara avgöras mot total inkl.
    // avgift; okänd total = neutralt, aldrig "under maxpriset" på
    // annonspriset ensamt.
    const priceComparable = !isVinted(c) || c.buyerTotalPriceSek != null;
    const underMax = mb != null && mb > 0 && priceComparable && !endedPendingFinal && nowPrice != null && nowPrice <= mb;
    const gradedDiff = graded && !endedPendingFinal && nowPrice != null &&
      priceComparable
      ? Math.round((nowPrice / graded.value - 1) * 100) : null;
    const dispDiff = showPrice ? diff
      : gradedDiff != null
        ? `<span class="diff ${gradedDiff<0?"good":"bad"}">${gradedDiff>0?"+":""}${gradedDiff}%</span>`
        : "";
    const noMaxReason = flagBlocked(c)
      ? "felaktig matchning godkänd av admin — tryck ⚠️ för att rätta"
      : c.kind === "graded"
        ? (window.pcIsJapanese && window.pcIsJapanese(c)
          ? "graderat japanskt — japanskt PriceCharting-pris för betyget hämtas vid nästa uppdatering"
          : "graderat — inget hämtat pris ännu (betygstabellen hämtas vid nästa uppdatering)")
      : window.pcIsJapanese && window.pcIsJapanese(c)
        ? "japanskt kort — japanskt pris hämtas vid nästa uppdatering (aldrig engelska priset)"
      : c.kind === "sealed" ? "förseglat — jämförs ej mot löst pris"
      : isNonSingle(c) ? `${kindLabel(c).replace(/^\S+\s/, "")} — inget uppskattat värde för icke-singel`
      : c.kind === "lot" ? "lot — inget exakt jämförelsepris"
      : c.suspect ? "misstänkt felmatchning — tryck ⚠️ för att rätta"
      : "osäker matchning — tryck ⚠️ för att rätta";
    // 0 bud: priset är utropspriset, inte ett bud (Robin
    // 2026-12-20) — etiketten säger Utropspris (0 bud).
    // Tomma boxar döljs (Robin 2026-12-20): en box med bara
    // "–" (bulk/osäkert/graderat utan pris, vinst som väntar
    // slutpris) renderas inte alls — bara siffror som finns
    // visas. Annonsprofilen klonar kortet och ärver regeln.
    // Stor PC/CM-skillnad (Robin 2026-12-20): maxbud + vinst
    // räknas på BÅDA källorna var för sig, inte bara snittet.
    const srcFactor = cond ? CONDITION_FACTOR[cond] : 1;
    const srcShip = exclShip ? 0 : (c.shippingSek || 0);
    const srcRows = blend && blend.bigGap && blend.cmSek && blend.pcSek
      ? [["CM", blend.cmSek], ["PC", blend.pcSek]].map(([n, v]) => {
          const val = Math.round(v * srcFactor);
          return {n, mb: Math.floor(val / 1.35 - srcShip),
            out: outcomeAtPrice(val, nowPrice, srcShip)};
        }) : null;
    const srcMbLine = srcRows
      ? `<small>${srcRows.map(r => `${r.n} maxbud ${kr(r.mb)}`).join(" · ")}</small>` : "";
    const srcOutLine = srcRows && nowPrice != null && !endedPendingFinal
      ? `<small>${srcRows.map(r => `${r.n} ${r.out.amount < 0 ? "förlust" : "vinst"} ${outcomeText(r.out)}`).join(" · ")}</small>` : "";
    const quickCells = [];
    if (nowPrice != null) quickCells.push(
      `<div data-live-cell class="${mb != null && !endedPendingFinal ? (underMax ? "q-good" : "q-bad") : ""}"><span data-live-label>${isEnded
          ? (final != null ? "Slutpris" : nowBids === 0 ? "Utropspris" : "Sista hämtade bud")
          : isVinted(c) ? (c.buyerTotalPriceSek != null ? "Pris inkl. avgift" : "Annonspris")
          : nowBids === 0 ? "Utropspris" : "Nuvarande bud"}` +
        `${nowBids != null ? ` (${nowBids} bud)` : ""}</span>` +
        `<strong data-live-price>${kr(nowPrice)}</strong>` +
        `<small class="live-dot" data-live-dot hidden>● live</small></div>`);
    if (dispValue != null) quickCells.push(
      `<div><span>Värde${graded ? ` (graderat ${esc(graded.gradeLabel)})` : cond ? " (skickpris)" : blend ? ` (${blend.label})` : ""}</span>` +
        `<strong>${kr(dispValue)}</strong>` +
        (graded ? `<small>${esc(graded.detail)}${graded.date ? ` · hämtat ${esc(graded.date)}` : ""}</small>`
          : blend && showPrice ? `<small>${blend.detail}</small>` : "") +
        (dispDiff ? `<small data-live-diff>${dispDiff} mot värde</small>` : "") + `</div>`);
    if (mb != null) quickCells.push(
      `<div data-live-maxcell class="${!endedPendingFinal ? (underMax ? "q-good" : "q-bad") : ""}"><span>${isFixedPrice(c) ? "Maxpris" : "Maxbud"} 35%${exclShip ? " EXKL. FRAKT" : ""}</span>` +
        `<strong>${kr(mb)}</strong>` +
        (!isEnded ? `<small data-live-maxnote>${marginEaten ? "frakten äter 35% marginal ✕" : !priceComparable ? "avgift okänd — maxpriset gäller totalen" : underMax ? (isFixedPrice(c) ? "priset under maxpriset ✓" : nowBids === 0 ? "utropspriset under maxbudet ✓" : "budet under maxbudet ✓") : (isFixedPrice(c) ? "priset redan över ✕" : nowBids === 0 ? "utropspriset redan över ✕" : "budet redan över ✕")}</small>`
          : final != null
            ? `<small>slutpris ${final <= mb ? "under" : "över"} maxbudet</small>`
          : endedPendingFinal
            ? `<small>väntar slutpris</small>` : "") + srcMbLine +
        `</div>`);
    const outcome = mb != null && !endedPendingFinal
      ? outcomeAtPrice(dispValue, nowPrice,
          exclShip ? 0 : (c.shippingSek || 0)) : null;
    if (outcome) quickCells.push(
      `<div data-live-outcome class="${outcome.amount < 0 ? "q-bad" : outcome.amount > 0 ? "q-good" : ""}"><span data-live-outcome-label>${isEnded && final != null ? (outcome.amount < 0 ? "Förlust mot värde" : "Vinst mot värde") : outcome.amount < 0 ? "Potentiell förlust" : "Potentiell vinst"}</span><strong data-live-outcome-amount>${outcomeText(outcome)}</strong>` +
        `<small data-live-outcome-note>${outcomePctText(outcome)} · vid ${isEnded && final != null ? "slutpris" : isVinted(c) ? "priset" : nowBids === 0 ? "utropspriset" : "nuvarande bud"}${exclShip ? (isVinted(c) && !priceComparable ? " före avgift/frakt" : " före frakt") : " inkl. frakt"}</small>${srcOutLine}</div>`);
    const quickGrid = quickCells.length
      ? `<div class="quick${quickCells.length === 1 ? " quick-one" : ""}">${quickCells.join("")}</div>`
      : "";
    const gradedExplain = graded && graded.explain
      ? `<div class="small">🏷️ ${esc(graded.explain)}</div>` : "";
    const quickNote = (mb != null
        ? `<div class="small">${isFixedPrice(c) ? "Maxpris" : "Maxbud"} = ${graded ? `graderat värde (${esc(graded.detail)})` : cond ? "skickpris" : blend ? "snittpris" : "standardpris"}/1,35 ` +
          `${exclShip ? "utan fraktavdrag — frakten okänd, dra av den själv" : "minus frakt"}` +
          ` · 35% profit före ev. försäljningsavgifter` +
          `${marginEaten ? " · frakten äter hela marginalen, därför blir maxbudet 0 kr eller negativt" : ""}</div>`
        : `<div class="small">💡 Inget maxbud: ${noMaxReason}</div>`);
    // Pris per skick (punkt 6): standard/snitt -> skickpris öppet,
    // maxbud/vinst räknas på skickpriset (effectivePriceSek).
    const condLine = cond && showPrice && basePriceSek(c) != null
      ? `<div class="small">Skickpris: ${CONDITION_LABEL[cond]} ` +
        `${Math.round(CONDITION_FACTOR[cond]*100)}% av ${kr(basePriceSek(c))} = ` +
        `<strong>${kr(effPrice)}</strong> — maxbud räknat på skickpriset</div>` : "";
    const sellerUrl = isVinted(c) ? sellerCardsUrl(c)
      : isEbay(c) && c.sellerUrl ? c.sellerUrl : null;
    // Säljarens namn + antal annonser under raden
    // ograderat/tid/Följer (Robin 2026-12-19 19:00; förut pill på
    // bilden ovanför säljarfoto-raden). Tryck på namnet filtrerar
    // på säljaren som förut; omdöme/risk under Visa mer.
    // Set synligt direkt på annonsen (Robin 2026-12-20), inte
    // bara under Visa mer. Saknas set: tryck för att lägga till
    // det ur listan med passande set (manuell matchning).
    // Varianten (shadowless m.fl.) listas bredvid setet
    // (Robin 2026-12-20), inte på egen rad. Tryck på setet
    // byter set på plats: listan innehåller bara registrerade
    // set där namn + tryckt nummer stämmer — inget fritt val.
    const variantLabel = c.variantNote
      ? c.variantNote.charAt(0).toUpperCase() + c.variantNote.slice(1) : "";
    const variantPart = variantLabel
      ? ` · <strong>${esc(variantLabel)}</strong>` : "";
    const setRow = isNonSingle(c) ? ""
      : cm && cm.setName
        ? `<button type="button" class="small set-row set-switch" data-manual="${esc(cardKey(c))}" data-set-switch="1" title="Tryck för att byta set — bara set där namn och nummer stämmer listas">Set: <strong>${esc(cm.setName)}</strong>${variantPart}${cm.cardNumber ? ` · ${esc(cm.cardNumber)}` : ""}${cm.confidence === "uncertain" ? " · osäker matchning" : ""} · byt set ▾</button>`
        : cm && (cm.name || cm.cardNumber)
          ? `<button type="button" class="small set-row set-missing" data-manual="${esc(cardKey(c))}" data-set-switch="1" title="Tryck för att lägga till set ur listan med passande set">Set: saknas${variantPart} — tryck för att lägga till set</button>`
          : "";
    const sellerRow = c.seller
      ? `<div class="small seller seller-row">👤 <button type="button" data-seller="${esc(sellerKey(c))}" title="Visa bara den här säljarens ${isVinted(c) ? "annonser" : "auktioner"} här">${esc(c.seller)}</button>` +
        (sellerRemainingCount(c) > 1
          ? ` · ${sellerRemainingCount(c)} kvar · visa alla`
          : ` · 1 ${isVinted(c) ? "annons" : "auktion idag"}`) +
        (sellerUrl ? ` · <a href="${esc(sellerUrl)}" aria-label="Alla säljarens Pokémonkort på Vinted">alla ↗</a>` : "") + `</div>`
      : sellerUrl
        ? `<div class="small seller seller-row">👤 <a href="${esc(sellerUrl)}">alla säljarens Pokémonkort på Vinted ↗</a></div>`
        : "";
    const slides0 = gallerySlides(c, c.thumbnail || c.sellerImage);
    const img = slides0[0]?.src || null;
    const sellerFirst = !!slides0[0]?.seller;
    const mark = markOf(c);
    // I Intresserade-listan blinkar kort med ≤5 min kvar (ram + badge).
    // Sekundtickern nedan slår på/av klassen när gränsen passeras och
    // släcker den efter sluttid, utan omritning av listan.
    const msLeft = c.endDate ? new Date(c.endDate) - Date.now() : Infinity;
    const watch = view === "interested" && mark === "interested";
    const endingSoon = watch && msLeft > 0 && msLeft <= 5 * 60 * 1000;
    // ♥ intresse bredvid tiden (Robin 2026-12-21; förut ⭐ Följer): primärraden är nowrap
    // så knappen aldrig flyttar ner till en egen rad.
    const markBadge = mark === "uninterested" ? '<span class="badge uninterested">🚫 ointressant</span>' : "";
    const markStar = `<button type="button" class="badge mark-star${mark==="interested"?" active":""}" data-mark="interested" data-key="${esc(cardKey(c))}" aria-pressed="${mark==="interested"}" aria-label="${mark==="interested"?"Ta bort intresse":"Markera intresse"}" title="${mark==="interested"?"Intresserad — tryck för att ta bort":"Markera intresse"}"><span class="heart" aria-hidden="true">♥</span></button>`;
    const condBadge = cond ? `<span class="badge condition condition-${cond}">Skick: ${CONDITION_LABEL[cond]} · ${Math.round(CONDITION_FACTOR[cond]*100)}% av standardpris</span>` : "";
    const markBtns = `<div class="marks">
          <button type="button" data-mark="uninterested" data-key="${esc(cardKey(c))}" class="${mark==="uninterested"?"active":""}" aria-pressed="${mark==="uninterested"}">🚫 Ointressant</button>
        </div>`;
    const dupGroup = showPrice && cm?.idProduct ? dupGroups.get(cm.idProduct) : null;
    const dupBadge = dupGroup && dupGroup.length > 1
      ? `<span class="badge dup">🔁 ${dupGroup.length} annonser · ${dupGroup[0] === c ? "billigast här ✓" : "billigast " + kr(dupGroup[0].currentPriceSek)}</span>` : "";
    const alarmBadge = isFavorite(c) && mb && underMax
      ? `<span class="badge alarm">🔔 favorit under ${isFixedPrice(c) ? "maxpris" : "maxbud"}</span>` : "";
    const ownedBadge = isOwned(c) ? `<span class="badge owned">📚 äger</span>` : "";
    const corrBadge = correctionBadge(c);
    const flgBadge = flagBadge(c);
    const flagReview = window.PokeCorrections?.flagReviewFor(c.source || "tradera", c.id) || "";
    const soldExact = cm && cm.confidence === "exact" &&
      Number.isInteger(cm.idProduct) && cm.name &&
      (cm.candidates === 1 || cm.productMatch === "verified-id" ||
       cm.productMatch === "manual");
    return `<article class="card${mark?" marked-"+mark:""}${endingSoon?" ending-soon":""}${keptEnded(c) && isEndedCard(c)?" ended-kept":""}" data-key="${esc(cardKey(c))}" data-condition-value="${cond}"${isNonSingle(c) ? "" : ' data-condition-eligible="1"'}${watch?' data-watch="1"':""}${soldExact ? ` data-sold-id="${cm.idProduct}" data-sold-name="${esc(cm.name)}" data-sold-label="${esc(cm.cardNumber || "")}" data-sold-set="${esc(cm.setId || "")}" data-sold-set-name="${esc(cm.setName || "")}" data-sold-variant="${esc(window.PokeCorrections?.variantFromTitle?.(c.title) || "")}" data-sold-grade="${esc(window.PokeCorrections?.normalizeGradeLabel?.(c.grade || "") || window.PokeCorrections?.gradeFromTitle?.(c.title)?.label || "")}"` : ""}>
      <div class="title card-title-top"><a href="${esc(listingUrl(c))}" title="${esc(c.title)}">${esc(c.title)}</a></div><div class="imgwrap"${galleryAttrs(c,img)}>${img?`<img loading="lazy" class="cardimg" src="${esc(img)}" data-thumb="${esc(sharpPhoto(c.thumbnail||""))}" onerror="imgFallback(this)" alt="${esc(cm?cm.name:c.title)}">`:`<div class="noimg"><span>🃏</span><small>Säljarfoto saknas</small></div>`}<button type="button" class="star${isFavorite(c)?" active":""}" data-star="${esc(cardKey(c))}" title="${isFavorite(c)?"Ta bort från favoriter":"Lägg kortet som favoritsökord — notis när nytt sånt kort läggs upp"}" aria-label="Favorit" aria-pressed="${isFavorite(c)}">★</button>${galleryArrows(c,img)}${sellerFirst?`<div class="small imgcredit imgcredit-overlay">Säljarens foto · <a href="${esc(listingUrl(c))}" aria-label="Öppna annonsen på ${SOURCE_LABEL[c.source || "tradera"]}">öppna ↗</a></div>`:""}</div>
      ${c.variantNote&&!setRow?`<div class="small">⚠️ Variant enligt annonsen: <strong>${esc(c.variantNote)}</strong></div>`:""}
      <div class="body">
        <div class="badge-row-primary">${MIX?`<span class="badge source source-${c.source || "tradera"}">${SOURCE_LABEL[c.source || "tradera"]}</span>`:""}<span class="badge badge-kind ${c.kind}">${kindLabel(c)}${c.grade?" · "+esc(c.grade):""}</span>${isFixedPrice(c) ? `<span class="badge time-badge">Fast pris</span>`
          : `<span class="badge time-badge" data-end="${esc(c.endDate)}">${msLeft>0?"⏳ "+timeLeft(c.endDate):"🏁 Avslutad"}</span>`}${markStar}${flgBadge}</div>
        ${sellerRow}
        ${setRow}
        ${markBadge||condBadge||dupBadge||alarmBadge||ownedBadge||corrBadge||flagReview||(watch&&msLeft>0)||c.suspect||manualOf(c)||flagBlocked(c)||(cm&&cm.confidence==="uncertain")?`<div class="badge-row-secondary">${corrBadge}${flagReview}${markBadge}${condBadge}${dupBadge}${alarmBadge}${ownedBadge}${watch&&msLeft>0?`<span class="badge ending-soon-badge" data-soon-badge${endingSoon?"":" hidden"}>🔥 slutar snart</span>`:""}${c.suspect?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ misstänkt felmatchning — tryck för att rätta</button>`:manualOf(c)?`<button type="button" class="badge manual" data-manual="${esc(cardKey(c))}" title="Manuellt matchad av dig — tryck för att ändra/ta bort">✏️ manuellt matchad: ${esc(manualOf(c).label)}</button>`:flagBlocked(c)?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Matchningen är godkänt felaktig av admin — tryck för att skriva in rätt kortnummer/set; en annan medlem accepterar den nya matchningen">⚠️ rätta matchningen</button>`:cm&&cm.confidence==="uncertain"?`<button type="button" class="badge suspect" data-manual="${esc(cardKey(c))}" title="Tryck för att skriva in kortnummer/set själv">⚠️ osäker matchning — tryck för att rätta</button>`:""}</div>`:""}
        ${c.titleSource==="url"?`<div class="small">Rubrik från annonslänken – kontrollera kortnummer och variant på Vinted</div>`:""}
        ${quickGrid}
        <div class="links">${mb && underMax && !isEnded
          ? `<a class="bid-btn" data-live-bidbtn href="${esc(listingUrl(c))}">Till annonsen · max ${kr(mb)} ↗</a>`
          : `<a data-live-bidbtn href="${esc(listingUrl(c))}">${SOURCE_LABEL[c.source || "tradera"]} ↗</a>`}
</div>
        <button type="button" class="card-more-btn" data-card-more="${esc(cardKey(c))}" aria-expanded="${expandedCards.has(cardKey(c))}">${expandedCards.has(cardKey(c)) ? "Visa mindre ⌃" : "Visa mer ⌄"}</button>
        <div class="card-details"${expandedCards.has(cardKey(c)) ? "" : " hidden"}>
        ${quickNote}${gradedExplain}
        ${isEnded && final == null && !isVinted(c)
          ? `<div class="small">⏳ Slutpris hämtas från Tradera — budet ovan är sista hämtade före avslut och kan ha höjts efteråt.</div>` : ""}
        ${c.finalPriceOnly
          ? `<div class="small">Bara slutpriset sparat (äldre såld annons — titel/matchning saknas i arkivet).</div>` : ""}
        ${bidHistoryLine(c) || `<div data-bidhist-slot></div>`}
        ${priceTrendLine(c)}
        ${cmLine}
        ${pcLine}
        ${soldLine}
        ${window.sellerFeedbackLine?window.sellerFeedbackLine(c):""}${window.sellerRiskLine?window.sellerRiskLine(c):""}
        ${shipLine}
        ${condLine}
        ${markBtns}
        ${upgradeActions(c)}
        <div class="links"><a href="${esc(priceChartingUrl(c))}" target="_blank" rel="noopener">PriceCharting ↗</a>
        <a href="${esc(cardmarketUrl(c))}" target="_blank" rel="noopener">Cardmarket ↗</a>${cm?.idProduct && cm?.name && cm.confidence === "exact"
          ? `<button type="button" class="sold-table-btn" data-sold-card="${esc(cm.name + " " + (cm.cardNumber || ""))}">📊 Sålda för kortet — tabell</button>` : ""}</div>
        </div>
      </div></article>`;
}
// Notislänk -> annonsprofil: hitta annonsen i datan (även
// paginerad/bortfiltrerad/avslutad i arkivet) och bygg kortet.
window.PokeListingCardByUrl = function(url){
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    const id = (path.match(/\/(?:item|items)\/(\d+)/) || [])[1];
    const source = /vinted\./.test(u.hostname) ? "vinted"
      : /(^|\.)ebay\./.test(u.hostname) ? "ebay" : "tradera";
    const pool = [...visibleCards()];
    try { for (const c of endedMergedList(visibleCards()))
      if (!pool.some(x => cardKey(x) === cardKey(c))) pool.push(c); } catch {}
    const c = pool.find(x => (x.source || "tradera") === source &&
      ((id && String(x.id) === id) ||
       (() => { try { return new URL(listingUrl(x)).pathname
         .replace(/\/+$/, "") === path; } catch { return false; } })()));
    if (!c) return null;
    const t = document.createElement("template");
    t.innerHTML = cardHtml(c, new Map()).trim();
    return t.content.firstElementChild;
  } catch { return null; }
};
function render(keepKey){
  sellerRemainingCache = null;
  const anchor = captureAnchor(keepKey);
  const q = $("q").value.toLowerCase(), kind = $("kind").value,
        only = $("onlyMatched").checked, sort = $("sort").value,
        hideOver = $("hideOverMaxbid").checked,
        profitFirst = $("profitFirst").checked,
        seller = $("seller").value, condition = $("condition").value,
        quickBuy = $("quickBuy")?.checked, dupCheapest = $("dupCheapest")?.checked,
        hideOwned = $("hideOwned")?.checked;
  updateMarkCounts();
  const allVisible = visibleCards();
  // Dygnsskifte/gammal data: alla Tradera-auktioner i datan har
  // slutat (t.ex. datan från igår 23:24, nu efter midnatt och
  // nästa serverhämtning har inte landat). Då är listan tom för
  // att inget pågår — inte för att filtret är fel. Säg det rakt
  // i tomläget i stället för "Inga kort matchar filtret."
  const activeCount = allVisible.filter(c => !isEndedCard(c)).length;
  const allEnded = cards.length > 0 && activeCount === 0;
  const sourceList = view === "ended" ? endedMergedList(allVisible) : allVisible;
  let list = sourceList.filter(c =>
    // Huvudlistan döljer ointressanta och alla avslutade (avslutade
    // syns bara i Avslutade-arkivet); märkta vyer visar bara sina egna.
    (view === "all" ? (seller || markOf(c) !== "uninterested") && (!isEndedCard(c) || keptEnded(c))
      : view === "ended" ? isEndedCard(c)
      : view === "mismatched" ? !!(c.suspect || manualOf(c) ||
          window.PokeCorrections?.flagFor(c.source || "tradera", c.id))
      : view === "favorites" ? isFavorite(c) && (!isEndedCard(c) || keptEnded(c))
      : markOf(c) === view && (!isEndedCard(c) || keptEnded(c))) &&
    (!q || c.title.toLowerCase().includes(q) ||
      (c.seller || "").toLowerCase().includes(q) ||
      normText([c.cardmarket?.name, c.cardmarket?.setName]
        .filter(Boolean).join(" ")).includes(normText(q))) &&
    (!kind || (kind === "nonsingle" ? isNonSingle(c)
      : kind === "lot" ? c.kind === "lot"
      : catOf(c) === kind || c.kind === kind)) &&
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
        c.currentPriceSek > maxBidFor(c).mb)))) &&
    (!quickBuy || (priceRatio(c) != null && priceRatio(c) < 0.5)) &&
    (!hideOwned || !isOwned(c)));
  const by = {
    // Fyndsortering (valbar; standard på Tradera/Mix är slutar
    // snart, Robin 2026-12-20): exakt matchade störst underpris
    // först, lika underpris högst potentiell vinst, sedan slutar
    // snart; osäkra/graderade utan jämförelse sist i sluttidsordning.
    deal:(a,b)=>{
      const da=verifiedComparison(a)?effectiveDiffPct(a):null,
            db=verifiedComparison(b)?effectiveDiffPct(b):null;
      if(da==null&&db==null)return endTime(a)-endTime(b);
      if(da==null)return 1; if(db==null)return -1;
      return da-db || (potentialProfitSek(b)??-Infinity)-(potentialProfitSek(a)??-Infinity)
        || endTime(a)-endTime(b); },
    end:(a,b)=>endTime(a)-endTime(b),
    // Datum/tid omvänt: slutar senast först; utan sluttid (Vinted
    // i Mix) sist, aldrig först.
    endDesc:(a,b)=>{const ta=endTime(a),tb=endTime(b);
      if(ta===Infinity&&tb===Infinity)return 0;
      if(ta===Infinity)return 1; if(tb===Infinity)return -1;
      return tb-ta;},
    priceAsc:(a,b)=>(a.currentPriceSek??1e12)-(b.currentPriceSek??1e12),
    priceDesc:(a,b)=>(b.currentPriceSek??-1)-(a.currentPriceSek??-1),
    // Maxbud/värde (Robin 2026-12-20, sorteringsikonen): samma
    // siffror som kortet visar; kort utan siffra sist åt båda håll.
    maxBidDesc:(a,b)=>((displayNumbers(b)?.mb??-Infinity)-
      (displayNumbers(a)?.mb??-Infinity))||endTime(a)-endTime(b),
    maxBidAsc:(a,b)=>{const ma=displayNumbers(a)?.mb,mb=displayNumbers(b)?.mb;
      if(ma==null&&mb==null)return endTime(a)-endTime(b);
      if(ma==null)return 1; if(mb==null)return -1;
      return ma-mb||endTime(a)-endTime(b);},
    valueDesc:(a,b)=>((displayNumbers(b)?.value??-Infinity)-
      (displayNumbers(a)?.value??-Infinity))||endTime(a)-endTime(b),
    valueAsc:(a,b)=>{const va=displayNumbers(a)?.value,vb=displayNumbers(b)?.value;
      if(va==null&&vb==null)return endTime(a)-endTime(b);
      if(va==null)return 1; if(vb==null)return -1;
      return va-vb||endTime(a)-endTime(b);},
    bidsDesc:(a,b)=>((b.bidCount??0)-(a.bidCount??0))||
      endTime(a)-endTime(b),
    // Gruppera samma säljare: flest auktioner idag först, sedan namn,
    // inom säljaren närmast sluttid (bra för samfrakt).
    seller:(a,b)=>(sellerRemainingCount(b)-sellerRemainingCount(a)) ||
      (a.seller||"￿").localeCompare(b.seller||"￿", "sv") ||
      String(a.source||"").localeCompare(String(b.source||"")) ||
      endTime(a)-endTime(b),
  };
  // "Högst potentiell vinst först": sortera på samma vinstsiffra som
  // kortet visar, högst först; kort utan vinst (osäker matchning m.m.)
  // hamnar sist, lika vinst i sluttidsordning. Kryssrutan vinner över
  // sorteringsvalet och gäller alla vyer.
  by.profit = (a,b)=>((potentialProfitSek(b) ?? -Infinity) -
      (potentialProfitSek(a) ?? -Infinity)) ||
    endTime(a)-endTime(b);
  by.profitAsc = (a,b)=>{const pa=potentialProfitSek(a),
      pb=potentialProfitSek(b);
    if(pa==null&&pb==null)return endTime(a)-endTime(b);
    if(pa==null)return 1; if(pb==null)return -1;
    return pa-pb||endTime(a)-endTime(b);};
  // Märkta listor alltid i sluttidsordning (närmast sluttid först),
  // oavsett vald sortering — det är bevakningslistan inför avslut.
  // Avslutade: senaste avslutade först.
  // 9 Dubletter: samma exakt matchade produkt i flera annonser.
  const dupGroups = new Map();
  for (const c of list) {
    if (!verifiedComparison(c) || !c.cardmarket?.idProduct) continue;
    const k = c.cardmarket.idProduct;
    if (!dupGroups.has(k)) dupGroups.set(k, []);
    dupGroups.get(k).push(c);
  }
  for (const group of dupGroups.values())
    group.sort((a,b) => (a.currentPriceSek ?? 1e12) - (b.currentPriceSek ?? 1e12));
  if (dupCheapest)
    list = list.filter(c => !verifiedComparison(c) || !c.cardmarket?.idProduct ||
      dupGroups.get(c.cardmarket.idProduct)[0] === c);
  by.quick = (a,b) => ((priceRatio(a) ?? 9) - (priceRatio(b) ?? 9)) ||
    endTime(a) - endTime(b);
  // Säljarvyn alltid närmast avslut först (Robin 2026-12-20),
  // oavsett sorteringsval/fyndkryssrutor — panelen lovar det.
  list.sort(seller && view === "all" ? by.end
    : quickBuy ? by.quick : profitFirst ? by.profit
    : view === "all" ? (by[sort]||by.end)
    : view === "ended" ? (a,b)=>endTime(b)-endTime(a)
    : by.end); // Felmatchade/Intresserade/Ointressanta: närmast sluttid först
  const total = list.length;
  // Paneler ovanför listan: samfrakt (vald säljare / intressanta hos
  // samma säljare) och arkivinfo i Avslutade (statistik: egen sida).
  let panels = "";
  if (view === "ended") {
    // Statistik (säljaktivitet, POKÉX, träffsäkerhet) har egen
    // sida sedan Robin 2026-12-20, utan egen flik — grafen
    // bredvid 🔔 är ingången. Se statistik.html.
    // Här kvar: arkivinfo + tabell per kort + listan.
    if (soldIndex) {
      const older = (soldIndex.months || []).some(m => !soldLoadedMonths.has(m.month));
      panels += `<div class="panel"><strong>🏁 Sålda-arkiv</strong>` +
        `<div class="small">${soldIndex.visible ?? soldIndex.total} sålda med bud visas · ` +
        (soldIndex.minimal ? `${soldIndex.minimal} äldre utan titel/bild berikas från Tradera och visas när de är klara · ` : "") +
        `${soldIndex.withFinalPrice} med faktiskt slutpris` +
        (soldIndex.pending ? ` · ${soldIndex.pending} väntar på slutpris` : "") +
        ` · visar ${soldArchive.length} laddade (senaste månaden först). ` +
        `Sökfältet söker i laddade arkivet.</div>` +
        `<div class="small">📊 <strong>Tabell per kort:</strong> sök kortnamn + nummer ` +
        `i sökfältet (t.ex. Pikachu 6/12) eller tryck <strong>📊 Sålda för kortet</strong> ` +
        `på ett kort — tabellen med datum, slutpris och snitt visas överst här. ` +
        `Den finns också i kortsöken överst på sidan. ` +
        `📊 <a href="statistik.html">Statistik (säljaktivitet, POKÉX, träffsäkerhet)</a> öppnas via grafen uppe bredvid 🔔.</div>` +
        (older ? `<button type="button" id="loadOlderSold">Ladda äldre månad</button>` : "") +
        `</div>`;
    } else if (soldLoading)
      panels += `<div class="panel"><div class="small">Laddar sålda-arkivet…</div></div>`;
    // Per kort (t.ex. sök Pikachu 6/12): tabell datum/slutpris/bud/
    // säljare/mot värde + snittvärde, bara verifierade i snittet.
    if (q && window.SoldArchive && soldArchive.length) {
      const groups = new Map();
      for (const r of soldArchive) {
        // Tabellen matchar identiteten: variant och gradering
        // (bolag+nummer) får var sin tabell, aldrig blandat med
        // ograderat/standard (Robin 2026-12-21).
        const eff = window.SoldArchive.effective
          ? window.SoldArchive.effective(r) : r;
        const cm = eff.cardmarket || {};
        if (!cm.idProduct || !cm.name) continue;
        const label = `${cm.name} ${cm.cardNumber || ""} ${cm.setName || ""} ${cm.variant || ""} ${cm.grade || ""}`;
        if (!normText(label).includes(normText(q)) &&
            !r.title.toLowerCase().includes(q)) continue;
        const gkey = cm.idProduct + "|" + (cm.variant || "") +
          "|" + (cm.grade || "");
        if (!groups.has(gkey))
          groups.set(gkey, {cand:{name:cm.name, label:cm.cardNumber,
            setId:cm.setId, idProduct:cm.idProduct,
            variant:cm.variant || "", grade:cm.grade || ""}, title:
            `${cm.name} ${cm.cardNumber || ""} · ${cm.setName || ""}` +
            (cm.variant ? ` · ${cm.variant}` : "") +
            (cm.grade ? ` · ${cm.grade}` : "")});
      }
      for (const g of [...groups.values()].slice(0, 3)) {
        const rows = window.SoldArchive.rowsFor(g.cand);
        if (rows.length)
          panels += `<div class="panel sold-table-panel" id="soldTablePanel">${window.SoldArchive.tableHtml(rows, g.title)}</div>`;
      }
    }
  }
  if (seller && view === "all") {
    const name = list.find(c => c.seller)?.seller ||
      cards.find(c => sellerKey(c) === seller)?.seller || "vald säljare";
    panels += sellerRemainingPanel(list, name);
    if (list.length)
      panels += combinedShippingPanel(list, name, true);
  }
  else if (view === "interested") {
    const bySeller = new Map();
    for (const c of list) {
      const k = sellerKey(c); if (!k) continue;
      if (!bySeller.has(k)) bySeller.set(k, []);
      bySeller.get(k).push(c);
    }
    for (const group of bySeller.values())
      if (group.length >= 2)
        panels += combinedShippingPanel(group,
          group.find(c => c.seller)?.seller || "säljare");
  }
  list = list.slice(0, shown);
  const favChips = view === "favorites"
    ? `<div class="fav-chips"><strong>Favoritsökord:</strong> ` +
      (favorites.length ? favorites.map((f,i) =>
        `<button type="button" class="chip" data-fav-remove="${i}" title="Ta bort sökordet">★ ${esc(f.keyword)} ✕</button>`).join("")
        : "inga än — tryck på stjärnan på en annonsbild") + `</div>`
    : "";
  $("grid").innerHTML = panels + favChips + (total ? list.map(c => cardHtml(c, dupGroups)).join("") + (total > list.length
    ? `<div class="empty">Visar ${list.length} av ${total} kort<br><button id="more" type="button">Visa fler</button></div>` : "")
    : `<div class="empty">${view === "interested"
        ? "Inga intressanta kort än — tryck ♥ bredvid tiden på ett kort så hamnar det här, i sluttidsordning."
        : view === "uninterested"
        ? "Inga ointressanta kort — kort du märker 🚫 Ointressant döljs ur huvudlistan och hamnar här."
        : view === "ended"
        ? (soldLoading ? "Laddar sålda-arkivet…"
          : "Inga sålda i arkivet än — avslutade auktioner sparas här med faktiskt slutpris.")
        : view === "mismatched"
        ? "Inga felmatchade kort — misstänkta felmatchningar och manuellt korrigerade kort hamnar här."
        : view === "favorites"
        ? "Inga pågående annonser matchar dina favoritsökord just nu."
        : allEnded
        ? "Alla auktioner i datan har slutat — dagens auktioner har inte hämtats än. Sidan laddar om själv så fort ny data landar."
        : "Inga kort matchar filtret."}</div>`);
  const more = $("more");
  if (more) more.addEventListener("click", () => { shown += PAGE; render(); });
  document.querySelectorAll("[data-card-more]").forEach(b =>
    b.addEventListener("click", () => {
      const key = b.dataset.cardMore;
      const details = b.parentElement.querySelector(".card-details");
      const open = details.hidden;
      details.hidden = !open;
      b.setAttribute("aria-expanded", String(open));
      b.textContent = open ? "Visa mindre ⌃" : "Visa mer ⌄";
      if (open) expandedCards.add(key); else expandedCards.delete(key);
    }));
  const olderBtn = $("loadOlderSold");
  if (olderBtn) olderBtn.addEventListener("click", loadOlderSoldMonth);
  document.querySelectorAll("[data-sold-card]").forEach(b =>
    b.addEventListener("click", async () => {
      // Tabellen bor i Avslutade (överst) + kortsöken. Byt vy,
      // sök kortet och scrolla rakt till tabellen (Robin frågade
      // var tabellen syns 2026-12-19).
      view = "ended"; shown = PAGE;
      document.querySelectorAll("[data-view]").forEach(x =>
        x.classList.toggle("active", x.dataset.view === "ended"));
      $("q").value = b.dataset.soldCard;
      await ensureSoldArchive();
      render();
      const panel = document.getElementById("soldTablePanel");
      if (panel) panel.scrollIntoView({behavior:"smooth", block:"start"});
      else window.scrollTo({top:0, behavior:"smooth"});
    }));
  restoreAnchor(anchor);
  document.querySelectorAll("button[data-seller]").forEach(b =>
    b.addEventListener("click", () => filterSeller(b.dataset.seller)));
  document.querySelectorAll("[data-clear-seller]").forEach(b =>
    b.addEventListener("click", () => {
      $("seller").value = ""; shown = PAGE; render();
      window.scrollTo({top: 0, behavior: "smooth"});
    }));
  document.querySelectorAll("[data-mark]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.key);
      if (c) setMark(c, b.dataset.mark);
    }));
  document.querySelectorAll("[data-manual]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.manual);
      if (c) manualMatchPrompt(c, b.dataset.setSwitch === "1");
    }));
  document.querySelectorAll("[data-star]").forEach(b =>
    b.addEventListener("click", () => {
      const c = visibleCards().find(x => cardKey(x) === b.dataset.star);
      if (c) toggleFavorite(c);
    }));
  document.querySelectorAll("[data-fav-remove]").forEach(b =>
    b.addEventListener("click", () => {
      const removed = favorites.splice(Number(b.dataset.favRemove), 1)[0];
      if (removed) tombstones.favorites.add(normText(removed.keyword));
      saveFavorites(); render();
    }));
}

// Realtidsbud från serverproxyn (assets/realtime-bids.js): uppdatera
// kortobjekten + budcellerna på plats. Ingen omritning — scrollen
// flyttas inte, bilder laddas inte om och listan sorteras inte om
// under fingret. Diff/under-över-maxbud räknas om med samma
// hjälpare som render; maxbudet självt ändras inte av ett nytt bud.
window.poketraderaApplyLiveBids = function(items){
  let changed = 0;
  for (const [id, live] of Object.entries(items || {})) {
    if (!live || live.currentPriceSek == null) continue;
    const targets = cards.filter(c => (!c.source || c.source === "tradera") && String(c.id) === id);
    const marked = markedCards[MIX ? "tradera:" + id : id];
    if (marked && !targets.includes(marked)) targets.push(marked);
    for (const c of targets) {
      const was = c.currentPriceSek, wasBids = c.bidCount;
      c.currentPriceSek = live.currentPriceSek;
      if (live.bidCount != null) c.bidCount = live.bidCount;
      if (live.endDate) c.endDate = live.endDate;
      c.liveAt = Date.now();
      // Avslutad med bud: livepriset ÄR slutpriset (proxyn skickar
      // aldrig nextBid/utrop som slutpris) — fyll i direkt i
      // stället för att vänta på nästa serverhämtning.
      if (live.isEnded && c.bidCount) {
        c.finalPriceSek = live.currentPriceSek;
        c.finalBidCount = c.bidCount;
      }
      c.diffPct = (c.normalPriceSek)
        ? Math.round((c.currentPriceSek / c.normalPriceSek - 1) * 100) : null;
      const moved = was !== c.currentPriceSek || wasBids !== c.bidCount;
      if (moved) {
        changed++;
        // Budhistoriken i realtid (Robin 2026-12-19): lägg livepunkten
        // till historiken så grafen/raderna rör sig direkt, inte först
        // vid nästa serverhämtning. Samma tak som servern (48).
        const hist = Array.isArray(c.bidHistory) ? c.bidHistory : [];
        const last = hist[hist.length - 1];
        if (!last || last.priceSek !== c.currentPriceSek ||
            (last.bidCount ?? null) !== (c.bidCount ?? null)) {
          hist.push({t: new Date().toISOString(),
            priceSek: c.currentPriceSek, bidCount: c.bidCount ?? null});
          c.bidHistory = hist.slice(-48);
        }
      }
      const key = MIX ? "tradera:" + id : id;
      const el = document.querySelector(
        `#grid article.card[data-key="${CSS.escape(key)}"]`);
      if (!el) continue;
      // ● live visas vid varje lyckat live-svar, även oförändrat bud —
      // annars ser Robin aldrig att realtiden är på.
      const priceEl = el.querySelector("[data-live-price]");
      if (priceEl) priceEl.textContent = kr(c.currentPriceSek);
      const labelEl = el.querySelector("[data-live-label]");
      if (labelEl) labelEl.textContent =
        ((live.isEnded || isEndedCard(c)) && c.bidCount ? "Slutpris"
          : c.bidCount === 0 ? "Utropspris" : "Nuvarande bud") +
        (c.bidCount != null ? ` (${c.bidCount} bud)` : "");
      const dot = el.querySelector("[data-live-dot]");
      if (dot) dot.hidden = false;
      const mbInfo = displayNumbers(c);
      const under = mbInfo && mbInfo.mb > 0 &&
        c.currentPriceSek <= mbInfo.mb;
      for (const cell of el.querySelectorAll("[data-live-cell],[data-live-maxcell]")) {
        cell.classList.toggle("q-good", !!(mbInfo && under));
        cell.classList.toggle("q-bad", !!(mbInfo && !under));
      }
      const note = el.querySelector("[data-live-maxnote]");
      if (note && mbInfo) note.textContent = mbInfo.marginEaten
        ? "frakten äter 35% marginal ✕"
        : under ? (c.bidCount === 0 ? "utropspriset under maxbudet ✓" : "budet under maxbudet ✓")
        : (c.bidCount === 0 ? "utropspriset redan över ✕" : "budet redan över ✕");
      // Utfallsboxen följer livebudet: vinst kan bli förlust
      // (och tvärtom) med kr och % direkt, utan omritning.
      const outcomeCell = el.querySelector("[data-live-outcome]");
      if (outcomeCell && mbInfo) {
        const o = outcomeAtPrice(mbInfo.value, c.currentPriceSek,
          mbInfo.exclShip ? 0 : (c.shippingSek || 0));
        if (o) {
          const endedLive = (live.isEnded || isEndedCard(c)) && c.bidCount;
          outcomeCell.classList.toggle("q-bad", o.amount < 0);
          outcomeCell.classList.toggle("q-good", o.amount > 0);
          const oLabel = outcomeCell.querySelector("[data-live-outcome-label]");
          if (oLabel) oLabel.textContent = endedLive
            ? (o.amount < 0 ? "Förlust mot värde" : "Vinst mot värde")
            : (o.amount < 0 ? "Potentiell förlust" : "Potentiell vinst");
          const oAmount = outcomeCell.querySelector("[data-live-outcome-amount]");
          if (oAmount) oAmount.textContent = outcomeText(o);
          const oNote = outcomeCell.querySelector("[data-live-outcome-note]");
          if (oNote) oNote.textContent = `${outcomePctText(o)} · vid ` +
            (endedLive ? "slutpris" : c.bidCount === 0 ? "utropspriset" : "nuvarande bud") +
            (mbInfo.exclShip ? " före frakt" : " inkl. frakt");
        }
      }
      const diffEl = el.querySelector("[data-live-diff]");
      const effDiff = mbInfo && mbInfo.graded
        ? Math.round((c.currentPriceSek / mbInfo.value - 1) * 100)
        : effectiveDiffPct(c);
      if (diffEl && effDiff != null)
        diffEl.innerHTML = `<span class="diff ${effDiff<0?"good":"bad"}">` +
          `${effDiff>0?"+":""}${effDiff}%</span> mot värde`;
      // Budhistorik-raden på plats (skapas om den saknades).
      const histHtml = bidHistoryLine(c);
      const histEl = el.querySelector("[data-bidhist]");
      if (histHtml && histEl) histEl.outerHTML = histHtml;
      else if (histHtml) {
        const slot = el.querySelector("[data-bidhist-slot]");
        if (slot) slot.outerHTML = histHtml;
      }
      // Budknappen följer livebudet: över maxbud = ingen huvudhandling.
      const btn = el.querySelector("[data-live-bidbtn]");
      if (btn && mbInfo && !live.isEnded) {
        if (under) {
          btn.className = "bid-btn";
          btn.textContent = `Till annonsen · max ${kr(mbInfo.mb)} ↗`;
        } else {
          btn.className = "";
          btn.textContent = "Tradera ↗";
        }
      }
      if (moved) {
        el.classList.remove("live-flash");
        void el.offsetWidth;
        el.classList.add("live-flash");
      }
    }
  }
  return changed;
};


document.querySelectorAll("[data-view]").forEach(b =>
  b.addEventListener("click", () => {
    endedKept.clear();
    view = b.dataset.view; shown = PAGE;
    if (view === "ended") ensureSoldArchive();
    document.querySelectorAll("[data-view]").forEach(x =>
      x.classList.toggle("active", x === b));
    render();
  }));
// Djup-länk #avslutade (från Statistik-sidan): markera fliken och
// ladda arkivet direkt, som om Avslutade tryckts. Med
// #avslutade=<kort> söks kortet och vyn scrollar till tabellen.
if (view === "ended") {
  document.querySelectorAll("[data-view]").forEach(x =>
    x.classList.toggle("active", x.dataset.view === "ended"));
  if (soldHashMatch && soldHashMatch[1]) {
    try { $("q").value = decodeURIComponent(soldHashMatch[1]); } catch {}
    ensureSoldArchive().then(() => {
      render();
      const panel = document.getElementById("soldTablePanel");
      if (panel) panel.scrollIntoView({behavior: "smooth", block: "start"});
    });
  } else ensureSoldArchive();
}

let tickerStarted = false;
// Vinted-kort normaliseras till samma form som Tradera-kort:
// priset som jämförs är total inkl. köparskydd, ingen sluttid,
// frakt okänd (maxpris EXKLUSIVE FRAKT som på Vinted-sidan).
function normalizeVinted(c){
  const total = Number.isFinite(c.buyerTotalPriceSek) &&
    c.buyerTotalPriceSek >= c.currentPriceSek ? c.buyerTotalPriceSek : null;
  return {...c, source:"vinted", endDate:null, bidCount:null,
    listingPriceSek:c.currentPriceSek,
    currentPriceSek: total ?? c.currentPriceSek,
    shippingSek:null, thumbnail:c.thumbnail || c.sellerImage || null};
}
function normalizeEbay(c){
  return {...c, source:"ebay",
    thumbnail:c.thumbnail || c.sellerImage || null};
}
function validEbay(c){
  try {
    const u = new URL(c?.url);
    return c && typeof c.title === "string" &&
      Number.isFinite(c.currentPriceSek) && u.protocol === "https:" &&
      /(^|\.)ebay\.[a-z.]+$/.test(u.hostname);
  } catch { return false; }
}
function validVinted(c){
  try {
    const u = new URL(c?.url);
    return c && typeof c.title === "string" &&
      Number.isFinite(c.currentPriceSek) && u.protocol === "https:" &&
      ["www.vinted.se","vinted.se"].includes(u.hostname);
  } catch { return false; }
}
async function fetchJson(url){
  const r = await fetch(url, {cache:"no-store"});
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
let loadDataRunning = false, lastLoadDataAt = 0;
async function loadData(){
  // Snabbare hämtning (Robin 2026-12-20 "Alla 3"): poll var
  // 2:a minut + direkt vid återkomst till fliken. Vakten hindrar
  // överlappande hämtningar att skriva över varandra.
  if (loadDataRunning) return;
  loadDataRunning = true;
  lastLoadDataAt = Date.now();
  try { await loadDataInner(); }
  finally { loadDataRunning = false; }
}
async function loadDataInner(){
  reloadStoresFromStorage();
  // Mix-vyn hämtar båda källorna; faller en visas den andra med
  // varning i stället för tom lista.
  const DATA_URL = {tradera:"data/today.json", vinted:"data/vinted.json",
    ebay:"data/ebay.json"};
  const sources = PAGE_SOURCES.map(src => [src, DATA_URL[src]]);
  const results = await Promise.allSettled(
    sources.map(([,url]) => fetchJson(url)));
  const loaded = new Map(), failed = [];
  results.forEach((r,i) => {
    if (r.status === "fulfilled") loaded.set(sources[i][0], r.value);
    else failed.push(sources[i][0]);
  });
  if (!loaded.size) {
    // Misslyckad 5-minutersuppdatering får inte radera listan/scrollen.
    if (cards.length) {
      $("status").textContent = "⚠️ Kunde inte hämta ny data — visar tidigare hämtade annonser.";
      window.dispatchEvent(new Event("poke-data-ready"));
      return;
    }
    $("grid").innerHTML = `<div class="empty">Kunde inte ladda data — ladda om sidan.</div>`;
    window.dispatchEvent(new Event("poke-data-ready"));
    return;
  }
  // PC-priser + sålda-arkivet laddas före render så snittvärdet
  // (CM+PC+sålda) gäller direkt, utan omritning/scrollhopp.
  await Promise.all([refreshManualPrices(),
    window.SoldArchive ? window.SoldArchive.ensureNewest()
      .then(syncSold).catch(() => {}) : null]);
  const fresh = [];
  const warnings = [];
  for (const [source, d] of loaded) {
    eurSek = Number(d.eurSek) || eurSek;
    if (source === "tradera") {
      finalPrices = d.finalPrices || {};
      fresh.push(...(Array.isArray(d.cards) ? d.cards.filter(c => c && typeof c.title === "string") : []).map(c => ({...c, source:"tradera"})));
    } else if (source === "vinted") {
      fresh.push(...(Array.isArray(d.cards) ? d.cards.filter(validVinted) : [])
        .map(normalizeVinted));
      if (d.status && d.status !== "ok" && d.message)
        warnings.push("Vinted: " + d.message);
    } else if (source === "ebay") {
      fresh.push(...(Array.isArray(d.cards) ? d.cards.filter(validEbay) : [])
        .map(normalizeEbay));
      if (d.status && d.status !== "ok" && d.message)
        warnings.push("eBay: " + d.message);
    }
    // Åldersvarning per källa: GitHubs schema kan tappas/försenas
    // timmar; bud/maxbud ska inte se färska ut när datan är gammal.
    const ageMs = d.generatedAt ? Date.now() - new Date(d.generatedAt).getTime() : 0;
    // Dygnsskifte: Tradera-datan är dagens avslut — är den från
    // igår har alla auktioner slutat och listan blir tom direkt
    // efter midnatt, långt före 2-timmarsgränsen. Varna (och låt
    // stale-refresh polla/ladda om) direkt då.
    const todaySe = new Date().toLocaleDateString("sv-SE",
      {timeZone:"Europe/Stockholm"});
    // Rullande hämtfönster från 18:00: gårdagens data kan redan
    // innehålla dagens pågående auktioner — varna då bara om ålder,
    // inte att dagens auktioner saknas.
    const hasActive = (d.cards || []).some(c =>
      c.endDate && new Date(c.endDate) > Date.now());
    if (source === "tradera" && d.date && d.date !== todaySe && !hasActive)
      warnings.push(`⚠️ ${MIX ? "Tradera-datan" : "Datan"} är från ${d.date} (uppdaterad ${new Date(d.generatedAt).toLocaleString("sv-SE")}) — dagens auktioner har inte hämtats än, sidan laddas om själv när de landar.`);
    else if (ageMs > 2*60*60*1000)
      warnings.push(`⚠️ ${MIX ? SOURCE_LABEL[source] + "-datan" : "Datan"} är ${Math.floor(ageMs/3600000)} timmar gammal (uppdaterad ${new Date(d.generatedAt).toLocaleString("sv-SE")}) — bud/maxbud kan vara inaktuella.`);
  }
  for (const source of failed)
    warnings.push(`⚠️ Kunde inte hämta ${SOURCE_LABEL[source]}-data — visar ${cards.some(c => (c.source||"tradera") === source) ? "tidigare hämtade " + SOURCE_LABEL[source] + "-annonser" : "bara den andra källan"}.`);
  // Behåll tidigare kort från en källa som föll den här gången.
  for (const source of failed)
    fresh.push(...cards.filter(c => (c.source || "tradera") === source));
  cards = fresh;
  $("status").textContent = warnings.join(" ");
  applyAllManual();
  checkNewDealNotifications(checkFavoriteNotifications());
  checkPriceAlarms();
  checkEndingSoonNotifications();
  checkEndingDealNotifications();
  // Spara slutpriset i den märkta kopian, så det finns kvar även
  // efter att serverns slutpriscache (14 dagar) rensats.
  // Sista bud = slutpris när det är känt (Robin 2026-12-19: sista
  // bud stämde ej — snapshoten före avslut kan vara timmar gammal).
  // Synka currentPriceSek/bidCount till slutpriset på avslutade
  // kort + märkta kopior; gamla snapshoten sparas som lastKnown*.
  applyArchiveFinals();
  const syncFinal = c => {
    if (!c || (c.source && c.source !== "tradera")) return;
    const f = finalPrices[rawCardKey(c)];
    if (f && c.finalPriceSek == null) {
      c.finalPriceSek = f.soldPriceSek; c.finalBidCount = f.bidCount;
    }
    if (c.finalPriceSek != null && isEndedCard(c)) {
      if (c.lastKnownBidSek == null && c.currentPriceSek != null &&
          c.currentPriceSek !== c.finalPriceSek)
        c.lastKnownBidSek = c.currentPriceSek;
      c.currentPriceSek = c.finalPriceSek;
      if (c.finalBidCount != null) c.bidCount = c.finalBidCount;
      c.diffPct = c.normalPriceSek
        ? Math.round((c.currentPriceSek / c.normalPriceSek - 1) * 100)
        : c.diffPct;
    }
  };
  for (const c of cards) syncFinal(c);
  for (const c of Object.values(markedCards)) syncFinal(c);
  if (cards.length) {
    for (const c of cards) if (markOf(c)) markedCards[cardKey(c)] = c;
    // Rensa ALDRIG märkning/skick för att annonsen lämnat datan:
    // Vinted-katalogen roterar (topp 600) och Tradera-datan är bara
    // dagens avslut, så det raderade Robins skick/märkningar vid
    // 5-minutersuppdateringen. Märkta kort har kopia (Avslutade);
    // skick/märkning ligger kvar om annonsen kommer tillbaka.
    saveMarks();
  }
  fillSellers();
  render();
  // Första datan renderad: dölj laddskärmen (pokebollen).
  window.dispatchEvent(new Event("poke-data-ready"));
  loadSoldIndex();
  if (view === "ended") ensureSoldArchive();
  if (tickerStarted) return;
  tickerStarted = true;
  // Uppdatera bara tidsbadgarna varje sekund — full omritning laddade om
  // alla bilder och frös mobilen med 2000+ kort.
  let tick = 0;
  setInterval(() => {
   if (++tick % 30 === 0) {
     checkEndingSoonNotifications();
     checkEndingDealNotifications();
   }
   for (const el of document.querySelectorAll("[data-end]")) {
    const left = new Date(el.dataset.end) - Date.now();
    // Ett kort som passerar sluttid medan sidan är öppen ligger
    // kvar på sin plats (Robin 2026-12-20: realtidförsvinnandet
    // gjorde listan svårnavigerad). Ingen omritning — kortet
    // tonas ner och märks Avslutad där det står; det försvinner
    // först vid vy-/filter-/sorteringsbyte eller omladdning.
    // Märkta syns samtidigt i Avslutade som förut.
    if (left <= 0 && view !== "ended" && view !== "mismatched") {
      const article = el.closest("article.card[data-key]");
      if (article && !article.classList.contains("ended-kept")) {
        const c = visibleCards().find(x => cardKey(x) === article.dataset.key);
        if (c) endedKept.set(article.dataset.key, {...c});
        article.classList.add("ended-kept");
        article.classList.remove("ending-soon");
        const soonBadge = article.querySelector("[data-soon-badge]");
        if (soonBadge) soonBadge.hidden = true;
      }
      el.textContent = "🏁 Avslutad";
      continue;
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
}
// Andra vyer/flikar (Tradera/Vinted/Mix, Safari + PWA) delar
// localStorage: läs in deras ändringar direkt i stället för att
// skriva över dem med den här vyns gamla minneskopia.
// Extern ändring (annan vy/flik): ersätt minnet med lagringen —
// union skulle återuppliva märkningar som avmarkerats i andra vyn.
// Lokala ändringar sparas alltid direkt, så inget osparat tappas.
function reloadStoresFromStorage(){
  for (const set of Object.values(tombstones)) set.clear();
  marks = loadKind("marks");
  markedCards = loadKind("markedCards");
  conditions = loadKind("conditions");
  manualMatches = loadKind("manual");
  try { favorites = JSON.parse(localStorage.getItem(FAV_KEY)) || []; }
  catch { favorites = []; }
}
window.addEventListener("storage", e => {
  if (!e.key || e.key.startsWith("pokemon-")) {
    reloadStoresFromStorage(); applyAllManual(); render();
  }
});
window.addEventListener("focus", () => {
  reloadStoresFromStorage(); render();
});
// Synklänk (#sync=...): importera direkt och rensa hash så koden
// inte ligger kvar i adressfältet/historiken.
(async () => {
  if (location.hash.startsWith("#sync=")) {
    const code = decodeURIComponent(location.hash.slice(6));
    history.replaceState(null, "", location.pathname + location.search);
    if (code.length > 2000000) throw new Error("synkkoden är för stor");
    if (!confirm("Importera märkningar/skick/favoriter från synklänken?")) { loadData(); return; }
    try { await importSyncCode(code);
      showNotice("🔄 Synkat", "Märkningar/skick/favoriter importerade från länken.");
    } catch (e) { showNotice("Synk misslyckades", e.message); }
  }
  loadData();
  // Färsk data var 2:a minut medan sidan/appen är öppen (Robin
  // 2026-12-20, förut var 5:e): nya favoritträffar, fyndnotiser,
  // prislarm och bud uppdateras utan omladdning. Dold flik
  // hämtar inte; vid återkomst hämtas direkt om >2 min gått.
  setInterval(() => { if (!document.hidden) loadData(); }, 2 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastLoadDataAt > 2 * 60 * 1000)
      loadData();
  });
})();
for (const id of ["q","kind","sort","onlyMatched","hideOverMaxbid","profitFirst","condition","quickBuy","dupCheapest","hideOwned"])
  $(id).addEventListener("input", () => {
    endedKept.clear();
    const sel = $("seller").value;
    shown = sel && view === "all"
      ? Math.max(PAGE, visibleCards().filter(c =>
          sellerKey(c) === sel && !isEndedCard(c)).length)
      : PAGE;
    render(); });
// Säljare vald i menyn ger samma säljarvy som tryck på namnet:
// alla kvarvarande samlade, närmast avslut först (Robin
// 2026-12-20 — förut behöll menyvalet fyndsortering/filter).
$("seller").addEventListener("input", () => {
  endedKept.clear();
  const key = $("seller").value;
  if (key) filterSeller(key);
  else { shown = PAGE; render(); }
});

// Rättningssystemet: nya/godkända rättningar ritar om listan (grön
// rättning börjar gälla för pris/maxbud), Ändra öppnar rätta-rutan.
document.addEventListener("poketradera-corrections", () => {
  if (typeof cards !== "undefined" && cards.length) { applyAllManual(); render(); }
});
document.addEventListener("poketradera-correction-change", e => {
  const c = visibleCards().find(x => cardKey(x) === e.detail.key);
  if (c) manualMatchPrompt(c);
});
