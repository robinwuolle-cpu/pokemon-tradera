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
  const owned = () => window.PokeAccount.read("owned");
  const saveOwned = list => window.PokeAccount.write("owned",list);

  // --- Ingen sidzoom (Robin 2026-12-19) ------------------------------
  // Sidorna ska inte gå att zooma in/ut på — zoom finns bara i
  // bildvisningen (galleriets egen nyp/dubbeltryck nedan).
  // Viewport-meta (maximum-scale/user-scalable) + touch-action i
  // style.css räcker för Android/Chrome och hemskärmsappen, men
  // iOS Safari ignorerar user-scalable i vanlig flik och zoomar
  // ändå på nyp. Där stoppas gesten här — utom när bildvisningen
  // är öppen, så galleriets egen zoom aldrig störs.
  for (const type of ["gesturestart", "gesturechange", "gestureend"])
    document.addEventListener(type, e => {
      if (document.body.classList.contains("photo-gallery-open")) return;
      e.preventDefault();
    }, {passive: false});

  // --- 4: skickfoto som popup-galleri (bläddra/svep) ----------------
  // Tradera-thumbnailen är liten/suddig i popupen: samma bild finns i
  // images-format (img.tradera.net/images/... — Traderas riktiga
  // största format, verifierat 2026-12-19; preview/thumbs/minithumb
  // är samma foto suddigt). Vinted-URL:er är
  // signerade och kan inte storleksändras — där skickas den större
  // signerade varianten med från hämtningen (sellerImageLarge).
  // Robin 2026-12-19: visa aldrig suddiga thumbnails vid bläddring —
  // bara stora bilder, alla förladdas vid öppning, och laddning visas
  // tills den stora bilden är helt klar (ingen thumbnail-fallback,
  // ingen halvladad bild).
  const largePhoto = src => {
    try {
      const u = new URL(src);
      if (u.hostname === "img.tradera.net")
        u.pathname = u.pathname.replace(
          /^\/(preview|thumbs|multithumb|minithumb|medium|250-square|large-fit|large)\//,
          "/images/");
      return u.href;
    } catch { return src; }
  };
  let gallery = null;
  function closeGallery() {
    if (!gallery) return;
    gallery.overlay.remove();
    document.body.classList.remove("photo-gallery-open");
    gallery.opener?.focus();
    gallery = null;
  }
  function gallerySlidesOf(wrap) {
    let slides = [];
    try { slides = JSON.parse(decodeURIComponent(
      wrap.dataset.gallerySlides || "")) || []; } catch {}
    if (!Array.isArray(slides)) return [];
    // Samma foto i flera storlekar (stor + thumbnail) = EN bild,
    // den största. Nyckeln struntar i storlekssegmentet i sökvägen.
    const photoKey = src => { try { const u = new URL(src);
      return u.hostname + u.pathname.replace(
        /\/(images|preview|thumbs|multithumb|minithumb|medium|250-square|large-fit|large|f\d+|\d+x\d+)\//, "/");
    } catch { return src; } };
    const sizeScore = src =>
      /\/images\/|large-fit|\/f(800|1024|1600)\//.test(src) ? 3
      : /preview|thumbs|multithumb|minithumb|250-square|310x430/.test(src) ? 0 : 1;
    const byPhoto = new Map();
    // Bara säljarbilder i bläddringen/popupen, ingen kortbild
    // (Robin 2026-12-19) — filtrera även bort gamla slides.
    for (const sl of slides.filter(x => x && x.src && x.seller)) {
      const big = {...sl, src: largePhoto(sl.src)}, k = photoKey(big.src);
      if (!byPhoto.has(k) ||
          sizeScore(big.src) > sizeScore(byPhoto.get(k).src))
        byPhoto.set(k, big);
    }
    return [...byPhoto.values()].map(sl => ({
      src: sl.src, seller: true,
      label: sl.label || "Säljarens foto",
      hint: "Kolla skick, kanter och yta"}));
  }
  function openGallery(cmp) {
    closeGallery();
    const slides = gallerySlidesOf(cmp);
    if (!slides.length) return;
    const photos = slides;
    let index = Math.min(slides.length - 1,
      Math.max(0, Number(cmp.dataset.galleryIndex) || 0));
    const overlay = document.createElement("div");
    overlay.className = "photo-gallery";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Säljarens bilder");
    const tabsHtml = photos.length
      ? `<button type="button" role="tab" data-gallery-tab="seller">` +
        `Säljarens foto${photos.length > 1 ? ` (${photos.length})` : ""}</button>`
      : "";
    overlay.innerHTML =
      `<div class="photo-gallery-box">
        <div class="photo-gallery-top">
          <div class="photo-gallery-tabs" role="tablist">${tabsHtml}</div>
          <button type="button" class="photo-gallery-close" aria-label="Stäng">✕</button>
        </div>
        <div class="photo-gallery-stage">
          <button type="button" class="photo-gallery-arrow prev" aria-label="Föregående bild">‹</button>
          <figure>
            <img alt="" draggable="false">
            <div class="photo-gallery-loading" role="status">
              <span class="photo-gallery-spinner" aria-hidden="true"></span>
              <span class="photo-gallery-loading-text">Laddar bild…</span>
            </div>
            <figcaption><strong></strong><span></span></figcaption>
          </figure>
          <button type="button" class="photo-gallery-arrow next" aria-label="Nästa bild">›</button>
        </div>
        <div class="photo-gallery-dots" aria-hidden="true">` +
          slides.map(() => `<span></span>`).join("") +
        `</div>
        <div class="photo-gallery-count" aria-live="polite"></div>
      </div>`;
    document.body.append(overlay);
    document.body.classList.add("photo-gallery-open");
    gallery = {overlay, opener: cmp};
    const img = overlay.querySelector("img");
    const caption = overlay.querySelector("figcaption strong");
    const hint = overlay.querySelector("figcaption span");
    const count = overlay.querySelector(".photo-gallery-count");
    const tabs = [...overlay.querySelectorAll("[data-gallery-tab]")];
    const dots = [...overlay.querySelectorAll(".photo-gallery-dots span")];
    const stage = overlay.querySelector(".photo-gallery-stage");
    // Zoom: nyp (pinch), dubbeltryck/dubbelklick, mushjul; dra för
    // att panorera när inzoomad. Svep bläddrar bara i normalläge.
    let scale = 1, tx = 0, ty = 0;
    const applyZoom = () => {
      const r = stage.getBoundingClientRect();
      const mx = Math.max(0, (scale - 1) * r.width / 2);
      const my = Math.max(0, (scale - 1) * r.height / 2);
      tx = Math.max(-mx, Math.min(mx, tx));
      ty = Math.max(-my, Math.min(my, ty));
      img.style.transform =
        `translate(${tx}px, ${ty}px) scale(${scale})`;
      stage.classList.toggle("zoomed", scale > 1);
    };
    const resetZoom = () => { scale = 1; tx = 0; ty = 0; applyZoom(); };
    const setScale = next => {
      scale = Math.max(1, Math.min(5, next));
      if (scale === 1) { tx = 0; ty = 0; }
      applyZoom();
    };
    const loading = overlay.querySelector(".photo-gallery-loading");
    const loadingText =
      overlay.querySelector(".photo-gallery-loading-text");
    // Förladda ALLA stora bilder direkt vid öppning, så bläddringen
    // aldrig väntar på nätet mer än första bilden.
    const preloaded = new Map(slides.map(sl => {
      const im = new Image();
      im.src = sl.src;
      const done = im.decode ? im.decode().catch(() => {}) :
        new Promise(r => { im.onload = im.onerror = r; });
      return [sl.src, done];
    }));
    let showToken = 0;
    const show = i => {
      index = (i + slides.length) % slides.length;
      resetZoom();
      const slide = slides[index], token = ++showToken;
      // Dölj bilden och visa laddning tills den stora bilden är
      // helt laddad/avkodad — aldrig suddig thumbnail under tiden.
      stage.classList.add("loading");
      loadingText.textContent = "Laddar bild…";
      img.removeAttribute("src");
      img.alt = slide.label;
      const reveal = ok => {
        if (token !== showToken) return;
        if (ok) { img.src = slide.src; stage.classList.remove("loading"); }
        else loadingText.textContent = "Bilden kunde inte laddas";
      };
      const probe = new Image();
      probe.onload = () => (probe.decode ? probe.decode() : Promise.resolve())
        .then(() => reveal(true), () => reveal(true));
      probe.onerror = () => reveal(false);
      probe.src = slide.src;
      if (probe.complete && probe.naturalWidth) reveal(true);
      caption.textContent = slides[index].label;
      hint.textContent = slides[index].hint;
      count.textContent = `${index + 1} / ${slides.length} · ` +
        `svep eller använd pilarna · nyp/dubbeltryck för zoom`;
      tabs.forEach(t => {
        t.classList.toggle("active", true);
        t.setAttribute("aria-selected", "true");
      });
      dots.forEach((d, j) => d.classList.toggle("active", j === index));
    };
    overlay.querySelector(".prev").addEventListener("click", () => show(index - 1));
    overlay.querySelector(".next").addEventListener("click", () => show(index + 1));
    tabs.forEach(t => t.addEventListener("click", () => show(0)));
    overlay.querySelector(".photo-gallery-close")
      .addEventListener("click", closeGallery);
    overlay.addEventListener("click", e => {
      if (e.target === overlay) closeGallery();
    });
    // Pekare: 1 finger = svep (normalläge) eller panorera (zoom),
    // 2 fingrar = nyp-zoom. Dubbeltryck växlar zoom.
    const pointers = new Map();
    let startX = null, startY = null, moved = 0, pinchDist = 0,
        pinchScale = 1, lastTap = 0, lastTapX = 0, lastTapY = 0;
    stage.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
      try { stage.setPointerCapture(e.pointerId); } catch {}
      if (pointers.size === 1) {
        startX = e.clientX; startY = e.clientY; moved = 0;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchScale = scale;
      }
    });
    stage.addEventListener("pointermove", e => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0) setScale(pinchScale * dist / pinchDist);
        moved = 999;
      } else if (pointers.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (scale > 1) { tx += dx; ty += dy; applyZoom(); }
      }
    });
    const endPointer = e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size) return;
      const now = Date.now();
      if (moved < 12 && startX !== null) {
        // Dubbeltryck: zooma in/ut.
        if (now - lastTap < 350 &&
            Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 40) {
          setScale(scale > 1 ? 1 : 2.5);
          lastTap = 0;
        } else {
          lastTap = now; lastTapX = e.clientX; lastTapY = e.clientY;
        }
      } else if (scale === 1 && startX !== null) {
        const dx = e.clientX - startX;
        if (Math.abs(dx) >= 40) show(index + (dx < 0 ? 1 : -1));
      }
      startX = startY = null;
    };
    stage.addEventListener("pointerup", endPointer);
    stage.addEventListener("pointercancel", e => {
      pointers.delete(e.pointerId);
      if (!pointers.size) startX = startY = null;
    });
    // Ingen separat dblclick-lyssnare: dubbeltrycket ovan fångar
    // även musens dubbelklick (två pointerup), annars togglar båda.
    stage.addEventListener("wheel", e => {
      e.preventDefault();
      setScale(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    }, {passive: false});
    show(index);
    overlay.querySelector(".photo-gallery-close").focus();
  }
  document.addEventListener("keydown", e => {
    if (!gallery) return;
    if (e.key === "Escape") closeGallery();
    else if (e.key === "ArrowLeft")
      gallery.overlay.querySelector(".prev").click();
    else if (e.key === "ArrowRight")
      gallery.overlay.querySelector(".next").click();
  });
  // Pilar direkt vid annonsbilden (Robin 2026-12-19): bläddra
  // bara säljarbilderna på plats, bara stora bilder och
  // bilden byts först när nästa är helt laddad (aldrig suddig
  // thumbnail/halvladdad). Tryck på bilden öppnar popupen med
  // zoom på samma bild. Jämför skickfoto-knappen är borttagen.
  document.addEventListener("click", e => {
    const arrow = e.target.closest("[data-gallery-prev],[data-gallery-next]");
    if (arrow) {
      const wrap = arrow.closest("[data-gallery-slides]");
      if (!wrap) return;
      const slides = gallerySlidesOf(wrap);
      if (slides.length < 2) return;
      const dir = arrow.hasAttribute("data-gallery-next") ? 1 : -1;
      const index = (Number(wrap.dataset.galleryIndex) || 0) + dir;
      const next = ((index % slides.length) + slides.length) % slides.length;
      const slide = slides[next];
      let img = wrap.querySelector("img");
      if (!img) { // bilden föll bort (fallback) — återskapa
        img = document.createElement("img");
        img.className = "cardimg"; img.alt = slide.label;
        const noimg = wrap.querySelector(".noimg");
        if (noimg) noimg.replaceWith(img); else wrap.prepend(img);
      }
      const count = wrap.querySelector("[data-gallery-count]");
      wrap.dataset.galleryIndex = String(next);
      if (count) count.textContent =
        `${next + 1}/${slides.length} · ${slide.label}`;
      if (img) {
        const probe = new Image();
        probe.onload = () => (probe.decode ? probe.decode()
          : Promise.resolve()).then(() => {
            if (Number(wrap.dataset.galleryIndex) !== next) return;
            img.onerror = null;
            img.classList.add("cardimg"); img.classList.remove("thumb");
            img.src = slide.src; img.alt = slide.label;
          }, () => {});
        probe.src = slide.src;
        if (probe.complete && probe.naturalWidth) probe.onload();
      }
      return;
    }
    const wrapImg = e.target.closest("[data-gallery-slides] img");
    if (wrapImg) {
      openGallery(wrapImg.closest("[data-gallery-slides]"));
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
      if(!saveOwned(list))return;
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
  let collectionUid="";
  document.addEventListener("poke-account",()=>{
    const next=window.PokeAccount.status().uid;
    if(next!==collectionUid){collectionUid=next;document.querySelector(".collection-panel")?.remove();}
  });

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
          value: (window.blendedValueSek && window.blendedValueSek(c)?.value) ?? c.normalPriceSek ?? null,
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
      "tryck ⭐ bredvid tiden på ett kort först."); return; }
    const link = location.origin + location.pathname + "#lista=" +
      b64url(JSON.stringify(list));
    const text = "⭐ Mina intressanta Pokémonkort (" + list.length + "):\n" +
      list.map(c => `• ${c.title} — ${c.price != null ?
        Math.round(c.price).toLocaleString("sv-SE") + " kr" : "–"}` +
        `${c.value ? " (värde " + Math.round(c.value).toLocaleString("sv-SE") + " kr)" : ""}\n  ${c.url}`).join("\n") +
      "\n\nÖppna listan i PokéScalperGang: " + link;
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
          list.map(c => `<div class="small">• <a href="${esc(/^https?:\/\//i.test(c.url||"") ? c.url : "#")}">${esc(c.title)}</a>` +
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

  // --- Svepmärkning (Robin 2026-12-19, punkt 9) -----------------------
  // Svep höger på kortet = ⭐ intressant, vänster = 🚫 ointressant.
  // Bara på kortytan (inte bildgalleriet, knappar, länkar, select),
  // tydligt horisontellt svep så scroll aldrig triggar märkning.
  let swipe = null;
  document.addEventListener("touchstart", e => {
    const card = e.target.closest?.("article.card[data-key]");
    if (!card || e.touches.length !== 1 ||
        e.target.closest(".imgwrap,button,a,select,input,textarea"))
      { swipe = null; return; }
    const t = e.touches[0];
    swipe = {card, x: t.clientX, y: t.clientY};
  }, {passive: true});
  document.addEventListener("touchmove", e => {
    if (!swipe || e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - swipe.x,
          dy = t.clientY - swipe.y;
    if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      swipe.card.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`;
      swipe.card.classList.toggle("swipe-right", dx > 0);
      swipe.card.classList.toggle("swipe-left", dx < 0);
      swipe.dx = dx;
    }
  }, {passive: true});
  const endSwipe = () => {
    if (!swipe) return;
    const {card, dx} = swipe; swipe = null;
    card.style.transform = "";
    card.classList.remove("swipe-right", "swipe-left");
    if (dx != null && Math.abs(dx) >= 70) {
      const btn = card.querySelector(
        `[data-mark="${dx > 0 ? "interested" : "uninterested"}"]`);
      if (btn && !btn.classList.contains("active")) btn.click();
    }
  };
  document.addEventListener("touchend", endSwipe, {passive: true});
  document.addEventListener("touchcancel", endSwipe, {passive: true});


  // --- 11-15 (Robin 2026-12-19) --------------------------------------
  // 12 Säljarrisk: ärlig heuristik av det datan faktiskt bär
  // (antal annonser, känd/okänd säljare) — INTE ett omdöme.
  // Säljaromdöme i annonsen (Robin 2026-12-19): riktiga siffror
  // från Tradera (positiva/negativa 12 mån) resp. Vinted (antal
  // omdömen + andel positiva), hämtade server-side. Saknas data
  // visas ingen rad — aldrig ett gissat omdöme.
  window.sellerFeedbackLine = c => {
    const f = c && c.sellerFeedback;
    if (!f || typeof f !== "object") return "";
    const pct = (pos, total) => total > 0
      ? (Math.round(pos / total * 1000) / 10).toString().replace(".", ",") + "%"
      : null;
    if (Number.isInteger(f.pos12) && Number.isInteger(f.neg12)) {
      const total = f.pos12 + f.neg12;
      if (!total)
        return `<div class="small">⭐ Omdöme på Tradera: inga omdömen senaste 12 mån</div>`;
      return `<div class="small">⭐ Omdöme på Tradera (12 mån): ` +
        `<strong>${f.pos12} positiva</strong> · ${f.neg12} negativa · ` +
        `${pct(f.pos12, total)} positiva</div>`;
    }
    const count = Number.isInteger(f.count) ? f.count
      : (Number.isInteger(f.pos) && Number.isInteger(f.neg)
         ? f.pos + f.neg : null);
    let share = null;
    if (Number.isInteger(f.pos) && count) share = pct(f.pos, count);
    else if (typeof f.reputation === "number") {
      if (f.reputation <= 1) share = pct(f.reputation, 1);
      else if (f.reputation <= 5)
        share = (Math.round(f.reputation * 10) / 10)
          .toString().replace(".", ",") + " av 5";
      else share = pct(f.reputation, 100);
    }
    if (count == null && !share) return "";
    if (count === 0)
      return `<div class="small">⭐ Omdöme på Vinted: inga omdömen än</div>`;
    return `<div class="small">⭐ Omdöme på Vinted: ` +
      (count != null ? `<strong>${count} omdömen</strong>` : "") +
      (share ? `${count != null ? " · " : ""}${share}` +
        (share.endsWith("%") ? " positiva" : "") : "") + `</div>`;
  };
  window.sellerRiskLine = c => {
    if (!c) return "";
    // Riktigt omdöme ersätter riskheuristiken (mindre brus).
    if (window.sellerFeedbackLine(c)) return "";
    const n = c.sellerCount || 0;
    if (!c.seller && !c.sellerId)
      return `<div class="small">⚪ Säljarrisk: säljare okänd i datan — kolla omdömen på annonsen</div>`;
    if (n >= 10)
      return `<div class="small">🟢 Säljarrisk: låg — ${n} annonser ute (kolla ändå omdömen)</div>`;
    if (n >= 3)
      return `<div class="small">🟡 Säljarrisk: medel — ${n} annonser ute</div>`;
    return `<div class="small">🟡 Säljarrisk: bara ${n || 1} annons ute — be om baksidesfoto vid dyrare kort</div>`;
  };

  const menuBtn = (id, label) => {
    const anchor = document.getElementById("alarmBtn");
    if (!anchor || document.getElementById(id)) return null;
    const b = document.createElement("button");
    b.type = "button"; b.id = id; b.className = "toolbtn";
    b.textContent = label; anchor.after(b); return b;
  };
  const overlay = (title, bodyHtml) => {
    const o = document.createElement("div");
    o.className = "guide-overlay"; o.setAttribute("role", "dialog");
    o.innerHTML = `<div class="guide-box"><strong>${title}</strong>` +
      `<button type="button" class="toolbtn collection-close">Stäng</button>` +
      bodyHtml + `</div>`;
    document.body.appendChild(o);
    o.querySelector(".collection-close").addEventListener("click", () => o.remove());
    o.addEventListener("click", e => { if (e.target === o) o.remove(); });
    return o;
  };

  // 11 Graderingsguide
  menuBtn("gradeGuideBtn", "🎓 Graderingsguide")?.addEventListener("click", () =>
    overlay("🎓 Graderingsguide — skick Poor till Mint",
      `<div class="small">Kolla alltid: hörn (vita märken), kanter ` +
      `(whitening), yta (repor/tryckmärken i ljus), centrering och ` +
      `baksida. Be om baksidesfoto vid dyrare kort.</div><ul class="small">` +
      `<li><strong>Mint (100%)</strong> — felfri, skarp, centrerad. PSA 10-kandidat.</li>` +
      `<li><strong>Near Mint (95%)</strong> — minimalt slitage, knappt synligt.</li>` +
      `<li><strong>Excellent (85%)</strong> — lätt kantslitage, inga veck.</li>` +
      `<li><strong>Good (70%)</strong> — synligt slitage, lätt ytrepa.</li>` +
      `<li><strong>Light Played (55%)</strong> — tydlig whitening/repor.</li>` +
      `<li><strong>Played (40%)</strong> — veck, skador, men hel.</li>` +
      `<li><strong>Poor (25%)</strong> — kraftigt skadad.</li></ul>` +
      `<div class="small">Procenten är appens skickfaktorer mot ` +
      `standardpriset — sätt skick på kortet så räknas maxbudet om.</div>`));

  // 13 Prisbevakning per set + 15 delad bevakning
  const SETWATCH_KEY = "pokemon-setwatch-v1";
  const setWatches = () => window.PokeAccount.read("watches");
  const saveSetWatches = w => window.PokeAccount.write("watches",w);
  async function checkSetWatches(showPanel) {
    const uid=window.PokeAccount.status().uid;
    const watches = setWatches();
    if (!watches.length) return;
    const get = u => fetch(u, {cache: "no-store"})
      .then(r => r.ok ? r.json() : null).catch(() => null);
    const [today, vinted] = await Promise.all(
      [get("data/today.json"), get("data/vinted.json")]);
    if(uid!==window.PokeAccount.status().uid)return;
    const cards = [...(today?.cards || []).map(c => ({...c, _src: "Tradera"})),
                   ...(vinted?.cards || []).map(c => ({...c, _src: "Vinted"}))];
    const normW = s => (s || "").toLowerCase();
    const hits = [];
    for (const w of watches)
      for (const c of cards) {
        const hay = normW([c.title, c.cardmarket?.setName,
          c.cardmarket?.name].filter(Boolean).join(" "));
        if (!hay.includes(normW(w.set))) continue;
        const price = c.buyerTotalPriceSek ?? c.currentPriceSek;
        if (price == null) continue;
        if (w.maxSek && price > w.maxSek) continue;
        hits.push({w, c, price});
      }
    if (!hits.length && !showPanel) return;
    overlay("👀 Prisbevakning set",
      `<div class="small">Bevakar: ${watches.map(w =>
        esc(w.set) + (w.maxSek ? ` ≤ ${esc(w.maxSek)} kr` : "")).join(" · ")}</div>` +
      (hits.length ? `<ul class="small">` + hits.slice(0, 20).map(({w, c, price}) =>
        `<li><a href="${esc(/^https?:\/\//i.test(c.url||"") ? c.url : "#")}">${esc(c.title)}</a> — ${Math.round(price)} kr ` +
        `(${esc(c._src)}, bevakning ${esc(w.set)})</li>`).join("") + `</ul>`
        : `<div class="small">Inga träffar under taket just nu.</div>`));
  }
  menuBtn("setWatchBtn", "👀 Prisbevakning set")?.addEventListener("click", async () => {
    const set = prompt("Vilket set ska bevakas? (t.ex. Jungle, 151, Evolving Skies)\n" +
      "Lämna tomt för att se träffar för befintliga bevakningar.");
    if (set && set.trim()) {
      // Premium-förmån: medlem 3 setbevakningar, premium/admin/ägare 50.
      const prof = window.poketraderaMembership?.().profile;
      const premium = ["premium", "admin", "owner"].includes(prof?.role);
      const limit = premium ? 50 : 3;
      if (setWatches().length >= limit) {
        alert(premium
          ? "Du har redan 50 setbevakningar (max)."
          : "Medlemmar kan ha 3 setbevakningar. Premium ger upp till 50 — be admin om premium.");
        return;
      }
      const max = prompt("Maxpris i kr (tomt = alla priser):");
      const w = setWatches();
      w.push({set: set.trim(),
        maxSek: max && Number(max) > 0 ? Number(max) : null,
        addedAt: Date.now()});
      saveSetWatches(w);
    }
    checkSetWatches(true);
  });
  // Delad bevakning: favoriter + setbevakningar i en länk.
  menuBtn("shareWatchBtn", "🔗 Dela bevakning")?.addEventListener("click", async () => {
    const favs = window.PokeAccount.read("favorites");
    const payload = {favorites: favs, setWatches: setWatches()};
    if (!favs.length && !payload.setWatches.length) {
      alert("Ingen bevakning att dela än — lägg till favorit (★) eller setbevakning först.");
      return;
    }
    const link = location.origin + location.pathname + "#bevakning=" +
      b64url(JSON.stringify(payload));
    try {
      if (navigator.share) { await navigator.share(
        {title: "Min Pokémon-bevakning", url: link}); return; }
      throw new Error("no-share");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      try { await navigator.clipboard.writeText(link);
        alert("Bevakningslänken kopierad — den som öppnar den får dina favoriter + setbevakningar.");
      } catch { prompt("Kopiera bevakningslänken:", link); }
    }
  });
  if (location.hash.startsWith("#bevakning=")) {
    (async()=>{try {
      await window.PokeAccount.whenReady();
      if(!confirm("Importera favoriter och setbevakningar till ditt konto?"))return;
      const p = JSON.parse(unb64url(location.hash.slice(11)));
      const favs = window.PokeAccount.read("favorites");
      const seen = new Set(favs.map(f => (f.keyword || "").toLowerCase()));
      for (const f of p.favorites || [])
        if (f && typeof f.keyword === "string" && !seen.has(f.keyword.toLowerCase()))
          favs.push({keyword: f.keyword.slice(0, 80)});
      if(!window.PokeAccount.write("favorites",favs))return;
      const w = setWatches();
      const prof = window.poketraderaMembership?.().profile;
      const limit = ["premium", "admin", "owner"].includes(prof?.role) ? 50 : 3;
      for (const sw of p.setWatches || [])
        if (w.length < limit && sw && typeof sw.set === "string" && !w.some(x => x.set === sw.set))
          w.push({set: sw.set.slice(0, 80),
                  maxSek: Number(sw.maxSek) > 0 ? Number(sw.maxSek) : null,
                  addedAt: Date.now()});
      if(!saveSetWatches(w))return;
      history.replaceState(null, "", location.pathname + location.search);
      alert("Bevakning tillagd. Kontrollera synkstatus under Mitt konto.");
    } catch(e) { alert(e.message || "Kunde inte importera bevakningen."); }
    })();
  }

  // 14 Offline: banner + data cachas av service workern (sw.js).
  const offlineBar = document.createElement("div");
  offlineBar.className = "offline-bar"; offlineBar.hidden = true;
  offlineBar.textContent = "📴 Offline — visar senast hämtade data, priser kan vara gamla.";
  document.body.prepend(offlineBar);
  const paintOnline = () => { offlineBar.hidden = navigator.onLine; };
  addEventListener("online", paintOnline);
  addEventListener("offline", paintOnline);
  paintOnline();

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
