// Notismeny högst upp (Robin 2026-12-20): alla notifikationer i
// sidan — fynd, prislarm, 5 minuter kvar, nya favoritannonser,
// synk — samlas i en 🔔-meny med dropdown i toppmenyn i stället
// för den gamla notisrutan ovanför listan (#favNotice). Historiken
// sparas i localStorage (senaste 50) så den finns kvar mellan
// sidbyten/omstart; röd siffra = olästa sedan menyn senast öppnades.
// Mobilnotisen (Notification/SW/Android-bryggan) är oförändrad —
// den här menyn ersätter bara visningen inne i sidan.
// app.js/vinted.js anropar window.PokeNotices.add(...) via sin
// showNotice; saknas modulen faller de tillbaka på gamla rutan.
(function () {
  const KEY = "pokemon-notice-history-v1";
  const READ_KEY = "pokemon-notice-read-v1";
  const MAX = 50;
  const uid=()=>window.poketraderaFirebase?.()?.user?.uid||"";
  const scoped=key=>key+":"+uid();
  const nav = document.querySelector(".market-tabs-inner");
  if (!nav) return;

  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const safe = u => /^https:\/\//.test(u || "") ? u : null;

  function load() {
    try {
      const list = uid()?JSON.parse(localStorage.getItem(scoped(KEY))):null;
      return Array.isArray(list) ? list.filter(n => n && n.title) : [];
    } catch { return []; }
  }
  function save(list) {
    try { if(uid())localStorage.setItem(scoped(KEY), JSON.stringify(list.slice(0, MAX))); }
    catch {}
  }
  function lastRead() {
    try { return Number(localStorage.getItem(scoped(READ_KEY))) || 0; }
    catch { return 0; }
  }

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "noticeBtn";
  btn.className = "notice-btn";
  btn.innerHTML = `🔔<span id="noticeUnread" class="notice-unread" hidden
    aria-label="Olästa notifikationer"></span>`;
  btn.setAttribute("aria-label", "Notifikationer");
  btn.title = "Notifikationer";
  btn.setAttribute("aria-haspopup", "true");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "noticePanel");

  const panel = document.createElement("section");
  panel.id = "noticePanel";
  panel.className = "notice-panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Notifikationer");
  panel.innerHTML = `
    <div class="notice-head">
      <strong>🔔 Notifikationer</strong>
      <button type="button" id="noticeClear" class="notice-clear">Rensa</button>
    </div>
    <div id="noticeList" class="notice-list"></div>`;
  document.body.appendChild(panel);
  const listEl = panel.querySelector("#noticeList");
  const badge = btn.querySelector("#noticeUnread");

  // Ordning i toppmenyn: flikar … 🔔 💬 ☰. Chattknappen läggs till
  // av auth-chat.js (modul, efteråt) och ☰ flyttas av menu-panel.js,
  // så håll platsen med en observer — flytta bara när det behövs.
  function place() {
    const chat = nav.querySelector(".chat-btn");
    const menu = nav.querySelector(".menu-btn");
    const before = chat || menu;
    if (before) {
      if (btn.nextElementSibling !== before) before.before(btn);
    } else if (btn.parentNode !== nav) nav.appendChild(btn);
  }
  place();
  new MutationObserver(place).observe(nav, {childList: true});

  function timeText(ts) {
    const d = new Date(ts), now = new Date();
    const hm = d.toLocaleTimeString("sv-SE",
      {hour: "2-digit", minute: "2-digit"});
    return d.toDateString() === now.toDateString() ? hm
      : d.toLocaleDateString("sv-SE",
          {day: "numeric", month: "short"}) + " " + hm;
  }

  function render() {
    const list = load();
    const unread = list.filter(n => n.ts > lastRead()).length;
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? "99+" : String(unread);
    if (!list.length) {
      listEl.innerHTML =
        `<p class="notice-empty">Inga notifikationer än. Fynd, ` +
        `prislarm, favoritannonser och 5-minutersvarningar hamnar här.</p>`;
      return;
    }
    listEl.innerHTML = list.map(n => {
      const links = [...(safe(n.url)
          ? [{url: safe(n.url), text: "Till annonsen ↗"}] : []),
        ...(n.links || []).filter(l => l && safe(l.url))];
      return `<div class="notice-item${n.ts > lastRead() ? " unread" : ""}">
        <div class="notice-item-head"><strong>${esc(n.title)}</strong>
        <span class="notice-time">${esc(timeText(n.ts))}</span></div>
        ${n.body ? `<div class="notice-body">${esc(n.body)}</div>` : ""}
        ${links.length ? `<div class="notice-links">` + links.map(l =>
          `<a href="${esc(l.url)}">${esc(l.text)}</a>`).join(" · ") +
          `</div>` : ""}
      </div>`;
    }).join("");
  }

  function setOpen(open) {
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) {
      render();
      // Öppnad meny = läst: siffran släcks, olästa markeringen i
      // listan behålls tills nästa öppning så man ser vad som var nytt.
      try { localStorage.setItem(scoped(READ_KEY), String(Date.now())); } catch {}
      badge.hidden = true;
    }
  }
  btn.addEventListener("click", e => {
    e.stopPropagation();
    setOpen(panel.hidden);
  });
  panel.addEventListener("click", e => e.stopPropagation());
  document.addEventListener("click", () => {
    if (!panel.hidden) setOpen(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !panel.hidden) { setOpen(false); btn.focus(); }
  });
  panel.querySelector("#noticeClear").addEventListener("click", () => {
    save([]);
    try { localStorage.setItem(scoped(READ_KEY), String(Date.now())); } catch {}
    render();
  });

  window.PokeNotices = {
    add(title, body, url, links) {
      const list = load();
      list.unshift({title: String(title || ""), body: String(body || ""),
        url: safe(url), links: (links || [])
          .filter(l => l && safe(l.url))
          .map(l => ({url: l.url, text: String(l.text || l.url)})),
        ts: Date.now()});
      save(list);
      render();
    }
  };
  document.addEventListener("poketradera-auth",()=>{setOpen(false);render();});
  render();
})();
