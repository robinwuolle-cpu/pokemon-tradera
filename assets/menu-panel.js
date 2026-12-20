// Menyknapp höger om Chatt: alla kontroller (flikar, sök, filter,
// sortering, kryssrutor, synka) ligger i en separat panel/sida som
// är uppdelad i kategorier — 📂 Visa, 🔎 Filter & sortering och
// ⚙️ Inställningar (Robin 2026-12-20: inställningskategori i menyn
// uppe till höger; notiser/bevakning/samling/export/synk/guide
// samlas där i stället för bland filtren) — som
// öppnas med ☰-knappen i den sticky menyn, i stället för på huvudsidan.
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
  // med) under rubriker. Allt som inte är vy/filter är inställning.
  const FILTER_IDS = ["q", "kind", "condition", "seller", "sort",
    "onlyMatched", "hideOverMaxbid", "profitFirst", "quickBuy",
    "dupCheapest", "hideOwned"];
  const categoryOf = el => {
    if (el.classList.contains("tabs")) return "visa";
    const id = el.id || el.querySelector("input")?.id || "";
    return FILTER_IDS.includes(id) || el.classList.contains("vinted-search")
      ? "filter" : "installningar";
  };
  const sections = {};
  for (const [key, label] of [["visa", "📂 Visa"],
      ["filter", "🔎 Filter & sortering"],
      ["installningar", "⚙️ Inställningar"]]) {
    const sec = document.createElement("section");
    sec.className = "menu-section menu-section-" + key;
    sec.setAttribute("aria-label", label.replace(/^\S+\s/, ""));
    const h = document.createElement("h3");
    h.className = "menu-section-head";
    h.textContent = label;
    sec.appendChild(h);
    sections[key] = sec;
    controls.appendChild(sec);
  }
  for (const el of [...controls.children])
    if (!el.classList.contains("menu-section"))
      sections[categoryOf(el)].appendChild(el);
  for (const sec of Object.values(sections))
    if (sec.children.length < 2) sec.remove();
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
    if (open) close.focus();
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
