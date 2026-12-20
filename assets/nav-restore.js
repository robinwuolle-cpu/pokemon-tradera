// Behåll platsen vid bakåt från annons (Robin 2026-12-20):
// "Scrollar man runt på Vinted går in på en annons och kollar
// och sedan går bakåt hamnar man på tradera delen. Man vill
// hamna där man var och inte behöva scrolla om allt."
//
// Orsaken: annonslänken lämnar appen (Vinted/Tradera i samma
// fönster). På iPhone-PWA:n öppnas den utanför appens scope,
// och vid bakåt/stängning startar appen om på start_url
// (index.html = Tradera) — eller så laddas listan om från
// toppen med bara första sidan kort. Varken flik, scroll eller
// paginering sparades någonstans.
//
// Fix: spara per flik (Tradera/Vinted/Mix) scroll + ankarkortet
// högst upp i vyn + hur många kort som visades, löpande i
// localStorage. Tryck på extern annonslänk markerar "återvänder
// hit". Landar appen då på fel flik (start_url) skickas man
// tillbaka till fliken man var på; där (eller vid vanlig
// bakåt-navigering till samma flik) expanderas pagineringen
// och scrollen sätts till ankarkortet. Medvetet flikbyte
// rensar markeringen, och den går ut efter 2 timmar så en
// färsk appstart aldrig kapas.
(() => {
  "use strict";
  const KEY = "pokescalpergang-nav-v1";
  const MAX_AGE_MS = 2 * 60 * 60 * 1000;
  const PAGES = ["index", "vinted", "mix"];

  function pageOf(pathname) {
    const m = /(index|vinted|mix)\.html$/.exec(pathname || "");
    if (m) return m[1];
    return /(^|\/)$/.test(pathname || "") ? "index" : null;
  }

  // Ren beslutslogik (testas i node): vad ska hända vid laddning?
  // state = {pages:{vinted:{scrollY,cardKey,offset,shown,ts}},
  //          returning:{page,ts}|null}
  function decide(state, page, navType, now, hash = "") {
    // En uttrycklig djuplänk eller synklänk går före sparad listplats.
    if (/^#(?:annons|sync)=/.test(hash))
      return {action: "none", clearReturning: !!state?.returning};
    if (!state || !page) return {action: "none"};
    const ret = state.returning;
    if (ret && PAGES.includes(ret.page) &&
        now - (ret.ts || 0) <= MAX_AGE_MS) {
      if (ret.page !== page)
        return {action: "redirect", page: ret.page};
      const pos = state.pages?.[page];
      return pos ? {action: "restore", page, pos}
                 : {action: "none", clearReturning: true};
    }
    if (ret) return {action: "none", clearReturning: true};
    // Vanlig bakåt-navigering till samma flik (sidan laddades om
    // i stället för bfcache): återställ den flikens egen plats.
    // Aldrig redirect här — bakåt till Tradera ska stanna där.
    if (navType === "back_forward") {
      const pos = state.pages?.[page];
      if (pos && now - (pos.ts || 0) <= MAX_AGE_MS &&
          (pos.scrollY > 0 || pos.cardKey))
        return {action: "restore", page, pos};
    }
    return {action: "none"};
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {decide, pageOf, MAX_AGE_MS, KEY};
    return;
  }

  const page = pageOf(location.pathname);
  if (!page) return;

  const load = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
    catch { return {}; }
  };
  const save = state => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch {}
  };

  let restoring = false;

  function currentPosition() {
    const cards = [...document.querySelectorAll(
      "#grid article.card[data-key]:not(.profile-card)")];
    // Ankare: kortet som korsar linjen strax under sticky-menyn,
    // annars första kortet under den.
    const line = 180;
    let anchor = cards.find(c => {
      const r = c.getBoundingClientRect();
      return r.top <= line && r.bottom > line;
    }) || cards.find(c => c.getBoundingClientRect().bottom > line);
    return {
      scrollY: Math.round(window.scrollY || 0),
      cardKey: anchor?.dataset.key || null,
      offset: anchor ? Math.round(anchor.getBoundingClientRect().top)
                     : null,
      shown: cards.length,
      ts: Date.now(),
    };
  }

  function savePosition() {
    if (restoring) return;
    const state = load();
    state.pages = state.pages || {};
    // Spara inte tomt läge över en bra plats (t.ex. innan datan
    // laddat vid återkomst).
    const pos = currentPosition();
    if (!pos.cardKey && pos.scrollY === 0 &&
        state.pages[page]?.cardKey) return;
    state.pages[page] = pos;
    save(state);
  }

  let saveTimer = null;
  window.addEventListener("scroll", () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; savePosition(); },
      250);
  }, {passive: true});
  window.addEventListener("pagehide", savePosition);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) savePosition();
  });

  // Extern annonslänk = man kommer tillbaka hit. Flikbyte =
  // medvetet val, rensa återvänd-markeringen.
  document.addEventListener("click", e => {
    if (e.defaultPrevented) return;
    const a = e.target.closest?.("a");
    if (!a) return;
    if (a.closest(".market-tabs")) {
      const state = load();
      if (state.returning) { state.returning = null; save(state); }
      return;
    }
    let host = "";
    try { host = new URL(a.href).hostname; } catch { return; }
    if (/(^|\.)(tradera\.com|vinted\.[a-z]+)$/.test(host)) {
      savePosition();
      const state = load();
      state.returning = {page, ts: Date.now()};
      save(state);
    }
  });

  // --- Återställning vid laddning -------------------------------
  const navType = performance.getEntriesByType?.("navigation")?.[0]
    ?.type || "";
  const decision = decide(load(), page, navType, Date.now(), location.hash);
  if (decision.clearReturning) {
    const state = load();
    state.returning = null;
    save(state);
  }
  if (decision.action === "redirect") {
    // Appen startade om på start_url (Tradera) fast man var på
    // t.ex. Vinted — tillbaka till rätt flik, platsen återställs
    // där. replace så bakåt inte loopar hit igen.
    location.replace(decision.page + ".html");
    return;
  }
  if (decision.action !== "restore") return;

  restoring = true;
  try { history.scrollRestoration = "manual"; } catch {}
  const pos = decision.pos;
  const started = Date.now();
  let userTookOver = false;
  const cancel = () => { userTookOver = true; };
  window.addEventListener("touchstart", cancel, {passive: true});
  window.addEventListener("wheel", cancel, {passive: true});

  function finish() {
    restoring = false;
    const state = load();
    if (state.returning?.page === page) {
      state.returning = null;
      save(state);
    }
    savePosition();
  }

  function anchorEl() {
    if (!pos.cardKey) return null;
    return document.querySelector(
      `#grid article.card[data-key="${CSS.escape(pos.cardKey)}"]` +
      ":not(.profile-card)");
  }

  function scrollToAnchor() {
    const el = anchorEl();
    if (el && pos.offset != null) {
      const top = window.scrollY +
        el.getBoundingClientRect().top - pos.offset;
      window.scrollTo(0, Math.max(0, top));
      return true;
    }
    if (pos.scrollY > 0) {
      window.scrollTo(0, pos.scrollY);
      return true;
    }
    return false;
  }

  let adjustUntil = 0;
  function attempt() {
    if (userTookOver) { finish(); return; }
    const el = anchorEl();
    if (el) {
      scrollToAnchor();
      // Bilder som laddar kan flytta kortet en stund — justera
      // mjukt i 2 s om användaren inte själv scrollat.
      if (!adjustUntil) adjustUntil = Date.now() + 2000;
      if (Date.now() < adjustUntil) {
        setTimeout(attempt, 400);
        return;
      }
      finish();
      return;
    }
    // Ankarkortet ligger bortom första sidan — expandera
    // pagineringen ("Visa fler") tills det finns i listan.
    const more = document.getElementById("more");
    const rendered = document.querySelectorAll(
      "#grid article.card[data-key]:not(.profile-card)").length;
    if (more && rendered < (pos.shown || 0)) {
      more.click();
      setTimeout(attempt, 120);
      return;
    }
    if (Date.now() - started > 20000) {
      scrollToAnchor();
      finish();
      return;
    }
    // Datan kanske inte laddat än — vänta, men ge upp till
    // scrollpositionen om listan är renderad utan ankaret
    // (annonsen kan ha lämnat datan).
    if (rendered > 0 && Date.now() - started > 4000) {
      scrollToAnchor();
      finish();
      return;
    }
    setTimeout(attempt, 300);
  }
  // Vänta tills listan börjat renderas; attempt() poller själv.
  attempt();
})();
