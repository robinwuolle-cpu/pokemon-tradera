// Robins 10 uppdateringar (2026-12-18): delad modul för
// samling (7), export av intressanta (10), skickfoto-jämförelse (4)
// och prislarm-tillstånd (1). Övriga punkter bor i app.js/vinted.js
// där kortdatan finns (samfrakt, budhistorik, statistik, snabbköp,
// prisutveckling, dubletter).
(() => {
  "use strict";
  const OWNED_KEY = "pokemon-owned-v1";
  const esc = s => { const d = document.createElement("div");
    d.textContent = s ?? ""; return d.innerHTML.replace(/"/g, "&quot;"); };
  const load = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) || f; }
    catch { return f; } };
  const owned = () => load(OWNED_KEY, []);
  const saveOwned = list => { try {
    localStorage.setItem(OWNED_KEY, JSON.stringify(list)); } catch {} };

  // --- 4: skickfoto bredvid kortbilden -------------------------------
  document.addEventListener("click", e => {
    const cmp = e.target.closest("[data-compare-card]");
    if (cmp) {
      const card = cmp.closest(".card");
      let box = card.querySelector(".photo-compare");
      if (box) { box.remove(); cmp.setAttribute("aria-expanded", "false"); return; }
      box = document.createElement("div");
      box.className = "photo-compare";
      box.innerHTML =
        `<figure><img loading="lazy" src="${esc(cmp.dataset.compareCard)}" alt="Kortbild"><figcaption>Kortbild</figcaption></figure>` +
        `<figure><img loading="lazy" src="${esc(cmp.dataset.compareSeller)}" alt="Säljarens foto"><figcaption>Säljarens foto — kolla skick, kanter, yta</figcaption></figure>`;
      cmp.after(box);
      cmp.setAttribute("aria-expanded", "true");
      return;
    }
    // --- 7: äger-markering -------------------------------------------
    const own = e.target.closest("[data-owned-key]");
    if (own) {
      const list = owned();
      const i = list.findIndex(o => o.key === own.dataset.ownedKey);
      if (i >= 0) list.splice(i, 1);
      else list.push({key: own.dataset.ownedKey,
        name: own.dataset.ownedName || "", setName: own.dataset.ownedSet || "",
        label: own.dataset.ownedLabel || "",
        idProduct: Number(own.dataset.ownedProduct) || null});
      saveOwned(list);
      const now = i < 0;
      own.classList.toggle("active", now);
      own.setAttribute("aria-pressed", String(now));
      own.textContent = now ? "📚 Äger ✓" : "📚 Äger";
      const hide = document.getElementById("hideOwned");
      if (hide && hide.checked)
        document.getElementById("q")?.dispatchEvent(new Event("input"));
    }
  });

  // --- 7: samlingspanel med set-progress + vad som saknas ------------
  async function showCollection() {
    document.querySelector(".collection-panel")?.remove();
    const list = owned();
    const panel = document.createElement("section");
    panel.className = "panel collection-panel";
    panel.innerHTML = `<strong>📚 Min samling (${list.length} kort)</strong>` +
      `<button type="button" class="toolbtn collection-close">Stäng</button>` +
      (list.length ? `<div class="small">Laddar set…</div>`
        : `<div class="small">Inga kort än — tryck 📚 Äger på ett kort.</div>`);
    document.getElementById("grid")?.before(panel);
    panel.querySelector(".collection-close").addEventListener("click",
      () => panel.remove());
    panel.scrollIntoView({behavior: "smooth", block: "start"});
    if (!list.length) return;
    try {
      const idx = (await (await fetch("data/manual_index.json",
        {cache: "no-store"})).json()).cards || {};
      const ownedIds = new Set(list.map(o => o.idProduct).filter(Boolean));
      const bySet = new Map();
      for (const e of Object.values(idx)) {
        const [name, setName, label, idProduct] = e;
        if (!bySet.has(setName)) bySet.set(setName, []);
        bySet.get(setName).push({name, label, idProduct});
      }
      const rows = [];
      for (const [setName, cardsInSet] of bySet) {
        const have = cardsInSet.filter(c => ownedIds.has(c.idProduct));
        if (!have.length) continue;
        const missing = cardsInSet.filter(c => !ownedIds.has(c.idProduct));
        rows.push({setName, have, missing, total: cardsInSet.length});
      }
      // Ägda utan produkt-id (osäker matchning) visas ändå.
      const loose = list.filter(o => !o.idProduct);
      rows.sort((a, b) => b.have.length - a.have.length);
      panel.querySelector(".small").outerHTML = rows.map(r =>
        `<div class="collection-set"><strong>${esc(r.setName)}</strong> ` +
        `${r.have.length}/${r.total} (${Math.round(r.have.length / r.total * 100)}%)` +
        `<div class="collection-bar"><span style="width:${Math.round(r.have.length / r.total * 100)}%"></span></div>` +
        `<div class="small">Äger: ${r.have.map(c => esc(c.name + " " + c.label)).join(" · ")}</div>` +
        (r.missing.length
          ? `<details><summary>Saknas ${r.missing.length} st</summary>` +
            `<div class="small">${r.missing.slice(0, 200).map(c =>
              esc(c.name + " " + c.label)).join(" · ")}` +
            (r.missing.length > 200 ? ` … +${r.missing.length - 200} till` : "") +
            `</div></details>` : `<div class="small">✅ Setet komplett!</div>`) +
        `</div>`).join("") +
        (loose.length ? `<div class="small">Utan exakt matchning: ` +
          loose.map(o => esc(o.name || o.key)).join(" · ") + `</div>` : "");
    } catch {
      panel.querySelector(".small").textContent =
        "Kunde inte ladda setlistan — ägda kort: " +
        list.map(o => o.name).join(", ");
    }
  }
  document.getElementById("collectionBtn")?.addEventListener("click",
    showCollection);

  // --- 10: exportera/dela intressanta --------------------------------
  function interestedList() {
    const out = [], seen = new Set();
    const sources = [
      ["Tradera", "pokemon-tradera-marks-v1", "pokemon-tradera-marked-cards-v1"],
      ["Vinted", "pokemon-vinted-marks-v1", "pokemon-vinted-marked-cards-v1"]];
    for (const [source, marksKey, cardsKey] of sources) {
      const marks = load(marksKey, {}), snaps = load(cardsKey, {});
      for (const [id, mark] of Object.entries(marks)) {
        if (mark !== "interested") continue;
        const c = snaps[id]; if (!c || seen.has(c.url)) continue;
        seen.add(c.url);
        out.push({source, title: c.title || "", url: c.url || "",
          price: c.currentPriceSek ?? null,
          value: c.normalPriceSek ?? null,
          end: c.endDate || null});
      }
    }
    return out.sort((a, b) => String(a.end || "9999")
      .localeCompare(String(b.end || "9999")));
  }
  const b64url = s => btoa(unescape(encodeURIComponent(s)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64url = s => decodeURIComponent(escape(atob(
    s.replace(/-/g, "+").replace(/_/g, "/"))));
  async function exportInterested() {
    const list = interestedList();
    if (!list.length) { alert("Inga intressanta kort att exportera än — " +
      "tryck ⭐ Intressant på ett kort först."); return; }
    const link = location.origin + location.pathname + "#lista=" +
      b64url(JSON.stringify(list));
    const text = "⭐ Mina intressanta Pokémonkort (" + list.length + "):\n" +
      list.map(c => `• ${c.title} — ${c.price != null ?
        Math.round(c.price).toLocaleString("sv-SE") + " kr" : "–"}` +
        `${c.value ? " (värde " + Math.round(c.value).toLocaleString("sv-SE") + " kr)" : ""}\n  ${c.url}`).join("\n") +
      "\n\nÖppna listan i PokéTradera: " + link;
    try {
      if (navigator.share) { await navigator.share({title: "Intressanta Pokémonkort", text, url: link}); return; }
      throw new Error("no-share");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      try { await navigator.clipboard.writeText(text);
        alert("Listan kopierad — klistra in där du vill dela den."); }
      catch { prompt("Kopiera listan:", text); }
    }
  }
  document.getElementById("exportBtn")?.addEventListener("click",
    exportInterested);
  // Delad lista i länken: visa den överst.
  if (location.hash.startsWith("#lista=")) {
    try {
      const list = JSON.parse(unb64url(location.hash.slice(7)));
      if (Array.isArray(list) && list.length) {
        const panel = document.createElement("section");
        panel.className = "panel collection-panel";
        panel.innerHTML = `<strong>⭐ Delad lista (${list.length} kort)</strong>` +
          `<button type="button" class="toolbtn collection-close">Stäng</button>` +
          list.map(c => `<div class="small">• <a href="${esc(c.url)}">${esc(c.title)}</a>` +
            ` — ${c.price != null ? Math.round(c.price).toLocaleString("sv-SE") + " kr" : "–"}` +
            `${c.value ? " · värde " + Math.round(c.value).toLocaleString("sv-SE") + " kr" : ""}` +
            ` (${esc(c.source || "")})</div>`).join("");
        document.getElementById("grid")?.before(panel);
        panel.querySelector(".collection-close").addEventListener("click",
          () => { panel.remove();
            history.replaceState(null, "", location.pathname + location.search); });
      }
    } catch {}
  }

  // --- 1: prislarm-tillstånd -----------------------------------------
  const alarmBtn = document.getElementById("alarmBtn");
  if (alarmBtn) {
    const paint = () => { alarmBtn.textContent =
      !window.Notification ? "🔔 Prislarm (öppna via hemskärmen)"
      : Notification.permission === "granted" ? "🔔 Prislarm på ✓"
      : Notification.permission === "denied" ? "🔔 Prislarm blockerat i webbläsaren"
      : "🔔 Slå på prislarm för favoriter"; };
    paint();
    alarmBtn.addEventListener("click", async () => {
      if (window.Notification && Notification.permission === "default")
        await Notification.requestPermission().catch(() => {});
      paint();
      if (window.Notification && Notification.permission === "granted")
        alert("Prislarm på: favoritkort (★) under maxbud/maxpris ger notis " +
          "medan appen är öppen eller i bakgrunden.");
    });
  }
})();
