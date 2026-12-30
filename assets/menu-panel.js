// Menyknapp höger om Chatt: alla kontroller (flikar, sök, filter,
// sortering, kryssrutor, synka) ligger i en separat panel/sida som
// öppnas med ☰-knappen i den sticky menyn, i stället för på huvudsidan.
// Panelen är uppdelad i klickbara kategorier — 📂 Visa, 🔎 Filter,
// ↕️ Sortering, 🔔 Notiser & bevakning och ⚙️ Inställningar — som
// alla är stängda när menyn öppnas (Robin 2026-12-20: fler kategorier,
// t.ex. Filter, klickbara och stängda till en början). Tryck på en
// kategori fäller ut dess alternativ; en liten räknare på kategorin
// visar hur många aktiva val som gömmer sig där inne.
// Samma delade logik på Tradera, Vinted och Mix: .controls flyttas
// in i panelen (lyssnare på id:n behålls vid flytten).
(function () {
  const nav = document.querySelector(".market-tabs-inner");
  const controls = document.querySelector(".controls");
  if (!nav || !controls) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "menu-btn";
  btn.textContent = "☰";
  btn.setAttribute("aria-label", "Meny");
  btn.title = "Meny";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "menuPanel");

  const panel = document.createElement("div");
  panel.id = "menuPanel";
  panel.className = "menu-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Meny");
  panel.hidden = true;
  const head = document.createElement("div");
  head.className = "menu-panel-head";
  const title = document.createElement("strong");
  title.textContent = "Meny";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "menu-panel-close";
  close.textContent = "✕";
  close.setAttribute("aria-label", "Stäng meny");
  head.append(title, close);
  panel.appendChild(head);
  panel.appendChild(controls);

  // Kategorier i menyn: flytta kontrollerna (lyssnare/id:n följer
  // med) under klickbara rubriker. Allt som inte känns igen är
  // inställning, så nya knappar aldrig försvinner.
  const CATEGORIES = [
    ["visa", "📂 Visa", []],
    ["filter", "🔎 Filter",
      ["q", "kind", "condition", "seller", "onlyMatched",
       "hideOverMaxbid", "quickBuy", "dupCheapest", "hideOwned"]],
    ["sortering", "↕️ Sortering", ["sort", "profitFirst"]],
    ["notiser", "🔔 Notiser & bevakning",
      ["newDealNotify", "alarmBtn", "setWatchBtn", "shareWatchBtn", "scraperTools"]],
    ["installningar", "⚙️ Inställningar", []],
  ];
  const categoryOf = el => {
    if (el.classList.contains("tabs")) return "visa";
    if (el.classList.contains("vinted-search")) return "filter";
    const id = el.id || el.querySelector("input")?.id || "";
    const hit = CATEGORIES.find(([, , ids]) => ids.includes(id));
    return hit ? hit[0] : "installningar";
  };
  const sections = {};
  for (const [key, label] of CATEGORIES) {
    const sec = document.createElement("section");
    sec.className = "menu-section menu-section-" + key;
    const h = document.createElement("button");
    h.type = "button";
    h.className = "menu-section-head";
    h.setAttribute("aria-expanded", "false");
    h.setAttribute("aria-controls", "menuSection-" + key);
    const name = document.createElement("span");
    name.className = "menu-section-name";
    name.textContent = label;
    const count = document.createElement("span");
    count.className = "menu-section-count";
    count.hidden = true;
    const chevron = document.createElement("span");
    chevron.className = "menu-section-chevron";
    chevron.textContent = "▸";
    chevron.setAttribute("aria-hidden", "true");
    h.append(name, count, chevron);
    const body = document.createElement("div");
    body.className = "menu-section-body";
    body.id = "menuSection-" + key;
    body.hidden = true;
    sec.append(h, body);
    sections[key] = { sec, head: h, body, count };
    controls.appendChild(sec);
    h.addEventListener("click", () => setSectionOpen(key, body.hidden));
  }
  for (const el of [...controls.children])
    if (!el.classList.contains("menu-section"))
      sections[categoryOf(el)].body.appendChild(el);
  for (const [key, { sec, body }] of Object.entries(sections))
    if (!body.children.length) { sec.remove(); delete sections[key]; }

  function setSectionOpen(key, open) {
    const s = sections[key];
    if (!s) return;
    s.body.hidden = !open;
    s.head.setAttribute("aria-expanded", String(open));
    s.sec.classList.toggle("open", open);
  }
  const closeAllSections = () => {
    for (const key of Object.keys(sections)) setSectionOpen(key, false);
  };

  // Räknare: aktiva val i en stängd kategori ska synas utan att
  // man behöver fälla ut den (filter på, annan vy än Alla, …).
  // Standardläget fotograferas vid start; avvikelse = aktivt.
  const defaults = new Map();
  for (const el of controls.querySelectorAll("input, select"))
    defaults.set(el, el.type === "checkbox" ? el.checked : el.value);
  function refreshCounts() {
    for (const { body, count } of Object.values(sections)) {
      let n = 0;
      for (const el of body.querySelectorAll("input, select")) {
        const now = el.type === "checkbox" ? el.checked : el.value;
        if (defaults.has(el) && now !== defaults.get(el)) n++;
      }
      const activeTab = body.querySelector(".tabs button.active");
      if (activeTab && activeTab.dataset.view !== "all") n++;
      count.textContent = n ? n + " aktiv" + (n > 1 ? "a" : "t") : "";
      count.hidden = !n;
    }
  }
  controls.addEventListener("change", refreshCounts);
  controls.addEventListener("input", refreshCounts);
  controls.addEventListener("click", () => setTimeout(refreshCounts, 0));
  refreshCounts();

  // Kortsökens sökfält ligger underst i menyraden på startsidan
  // (pokemon-search.js), inte i den här panelen (Robin 2026-12-18).
  document.body.appendChild(panel);

  function place() {
    const chat = nav.querySelector(".chat-btn");
    if (chat && btn.previousElementSibling !== chat) chat.after(btn);
    else if (btn.parentNode !== nav) nav.appendChild(btn);
  }
  place();
  // Chattknappen läggs till av auth-chat.js (modul, laddas efteråt) —
  // flytta menyknappen till höger om den så fort den dyker upp.
  new MutationObserver(place).observe(nav, { childList: true });

  function setOpen(open) {
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("menu-open", open);
    if (open) { closeAllSections(); refreshCounts(); close.focus(); }
    else btn.focus();
  }
  btn.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !panel.hidden) setOpen(false);
  });
  // Flikval byter vy — stäng panelen så resultatet syns direkt.
  // Synk-dialogen och Vinted-länken ska inte ligga bakom panelen.
  panel.addEventListener("click", e => {
    if (e.target.closest(".tabs button, #syncBtn, .vinted-search"))
      setTimeout(() => setOpen(false), 0);
  });
})();
