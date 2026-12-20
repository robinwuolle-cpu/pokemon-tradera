// Sorteringsikon under sökfältet (Robin 2026-12-20, inringat
// område under sökraden + sliders-ikon som bild 2): tryck på
// ikonen öppnar listan med sorteringsordningar — datum/tid,
// pris, maxbud, potentiell vinst, värde m.m. Alternativen läses
// ur #sort-valet i ☰-menyn, så ikon och meny alltid visar och
// styr samma sortering (Vinted har fast pris utan sluttid, så
// där finns ingen datum/tid-rad). Valet skriver till #sort och
// skickar input/change precis som menyvalet; kryssrutorna som
// annars vinner över sortvalet (vinst först/snabbköp) släcks,
// annars skulle valet se verkningslöst ut.
(function () {
  const nav = document.querySelector(".market-tabs");
  const sort = document.getElementById("sort");
  if (!nav || !sort) return;

  const bar = document.createElement("div");
  bar.className = "sort-bar";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sort-bar-btn";
  btn.setAttribute("aria-haspopup", "true");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "sortBarPanel");
  btn.title = "Sortera annonser";
  // Sliders-ikon som Robins bild: tre linjer med var sin ratt.
  btn.innerHTML =
    '<svg class="sort-bar-icon" viewBox="0 0 24 24" width="20" height="20" ' +
    'fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" aria-hidden="true">' +
    '<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/>' +
    '<circle cx="15" cy="6" r="2.4" fill="var(--card)"/>' +
    '<circle cx="9" cy="12" r="2.4" fill="var(--card)"/>' +
    '<circle cx="17" cy="18" r="2.4" fill="var(--card)"/></svg>' +
    '<span class="sort-bar-label"></span>' +
    '<span class="sort-bar-chevron" aria-hidden="true">▾</span>';
  const label = btn.querySelector(".sort-bar-label");
  bar.appendChild(btn);

  const panel = document.createElement("div");
  panel.id = "sortBarPanel";
  panel.className = "sort-bar-panel";
  panel.setAttribute("role", "menu");
  panel.setAttribute("aria-label", "Sortera annonser efter");
  panel.hidden = true;
  bar.appendChild(panel);

  // Under sökfältet i den sticky menyraden (rött område på
  // Robins skärmbild). Sökformuläret läggs till av
  // pokemon-search.js före den här filen; saknas det hamnar
  // raden sist i menyraden i stället för att försvinna.
  const form = nav.querySelector(".poke-search-form");
  if (form) form.after(bar); else nav.appendChild(bar);

  const profitFirst = document.getElementById("profitFirst");
  const quickBuy = document.getElementById("quickBuy");

  function currentLabel() {
    if (quickBuy && quickBuy.checked) return "⚡ Snabbköp";
    if (profitFirst && profitFirst.checked)
      return "Potentiell vinst: högst först";
    const opt = sort.options[sort.selectedIndex];
    return opt ? opt.textContent : "Sortera";
  }
  function refresh() {
    label.textContent = "Sortera: " + currentLabel();
    btn.setAttribute("aria-label",
      "Sortera annonser — nu: " + currentLabel());
    for (const item of panel.children) {
      const active = !(profitFirst && profitFirst.checked) &&
        !(quickBuy && quickBuy.checked) &&
        item.dataset.sortValue === sort.value;
      item.classList.toggle("active", active);
      item.setAttribute("aria-checked", String(active));
    }
  }
  function buildPanel() {
    panel.textContent = "";
    for (const opt of sort.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "sort-bar-item";
      item.dataset.sortValue = opt.value;
      item.setAttribute("role", "menuitemradio");
      const check = document.createElement("span");
      check.className = "sort-bar-check";
      check.textContent = "✓";
      check.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.textContent = opt.textContent;
      item.append(check, text);
      item.addEventListener("click", () => choose(opt.value));
      panel.appendChild(item);
    }
    refresh();
  }
  function choose(value) {
    // Kryssrutorna vinner över sortvalet i renderingen — släcks
    // så det valda faktiskt gäller direkt.
    for (const box of [profitFirst, quickBuy])
      if (box && box.checked) {
        box.checked = false;
        box.dispatchEvent(new Event("input", {bubbles: true}));
        box.dispatchEvent(new Event("change", {bubbles: true}));
      }
    sort.value = value;
    sort.dispatchEvent(new Event("input", {bubbles: true}));
    sort.dispatchEvent(new Event("change", {bubbles: true}));
    setOpen(false);
    refresh();
  }
  function setOpen(open) {
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    bar.classList.toggle("open", open);
    if (open) refresh();
  }
  btn.addEventListener("click", () => setOpen(panel.hidden));
  document.addEventListener("click", e => {
    if (!panel.hidden && !bar.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
      btn.focus();
    }
  });
  // Samma sortering i ☰-menyn: ändras den där (eller säljarvyn
  // sätter slutar-snart i koden) följer ikonen med.
  sort.addEventListener("input", refresh);
  sort.addEventListener("change", refresh);
  for (const box of [profitFirst, quickBuy])
    if (box) box.addEventListener("change", refresh);
  document.addEventListener("click", () =>
    setTimeout(refresh, 0));
  buildPanel();
})();
