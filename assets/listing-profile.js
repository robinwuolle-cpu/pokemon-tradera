// Annonsprofil i appen först (Robin 2026-12-20): tryck på
// rubrik, bild eller "Till annonsen" på ett kort öppnar en
// profilvy i appen — bild (bläddra/zooma som förut), priser
// (bud/värde/maxbud/vinst + Cardmarket/PriceCharting/sålda-
// raderna) och börstabellen (graf + sålda-tabell för kortet) —
// och först därifrån går man vidare med den stora
// "Till annonsen"-knappen till Tradera/Vinted. Gäller
// Tradera/Vinted/Mix (samma article.card på alla tre).
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  let profile = null; // {overlay, opener, original, syncTimer}

  function closeProfile(fromPop) {
    if (!profile) return;
    clearInterval(profile.syncTimer);
    profile.overlay.remove();
    document.body.classList.remove("listing-profile-open");
    const opener = profile.opener;
    profile = null;
    if (!fromPop && history.state && history.state.listingProfile)
      history.back();
    opener?.focus?.();
  }

  function listingHref(card) {
    const a = card.querySelector(".bid-btn") ||
      card.querySelector(".card-title-top a");
    return a ? a.href : null;
  }
  function goLabel(card) {
    const a = card.querySelector(".bid-btn");
    return a ? a.textContent.trim() : "Till annonsen ↗";
  }

  async function fillSold(overlay, card) {
    const slot = overlay.querySelector(".profile-sold");
    if (!slot) return;
    const id = Number(card.dataset.soldId) || null;
    if (!id || !window.SoldArchive) {
      slot.innerHTML = `<div class="small">📊 Börstabell visas ` +
        `när kortet är exakt matchat — rätta matchningen med ⚠️ ` +
        `på kortet så kommer grafen och sålda-tabellen här.</div>`;
      return;
    }
    slot.innerHTML = `<div class="small">📊 Laddar börstabell…</div>`;
    try {
      await window.SoldArchive.ensureNewest();
      if (window.SoldArchive.hasOlder())
        await window.SoldArchive.loadOlder().catch(() => {});
    } catch {}
    if (!profile || profile.overlay !== overlay) return;
    const cand = {idProduct: id, name: card.dataset.soldName || "",
      label: card.dataset.soldLabel || "",
      setId: card.dataset.soldSet || null};
    const title = `${cand.name} ${cand.label}`.trim() +
      (card.dataset.soldSetName ? ` · ${card.dataset.soldSetName}` : "");
    slot.innerHTML = window.SoldArchive.tableHtml(
      window.SoldArchive.rowsFor(cand), title);
  }

  function openProfile(card, opener) {
    closeProfile(true);
    const href = listingHref(card);
    if (!href) return;
    const clone = card.cloneNode(true);
    clone.classList.add("profile-card");
    clone.removeAttribute("data-watch");
    // Detaljerna alltid öppna i profilen; Visa mer-knappen behövs
    // inte. Döda kontroller (märkning/skick/säljare/manuell/äger)
    // tas bort — de bor på kortet i listan, profilen är läsning
    // + vidare till annonsen. Bildpilarna behålls (bläddring) och
    // bildtryck öppnar zoom-galleriet som förut.
    clone.querySelector(".card-more-btn")?.remove();
    clone.querySelector(".card-details")?.removeAttribute("hidden");
    clone.querySelector(".star")?.remove();
    clone.querySelector(".marks")?.remove();
    clone.querySelector(".condition-picker")?.remove();
    clone.querySelector(".sold-table-btn")?.remove();
    clone.querySelectorAll("[data-manual],[data-owned-key]," +
      "[data-mark],[data-star]").forEach(el => el.remove());
    clone.querySelectorAll("[data-seller]").forEach(el => {
      const span = document.createElement("span");
      span.textContent = el.textContent;
      el.replaceWith(span);
    });
    // Rubrik/bildkredit-länkarna i klonen ska inte loopa tillbaka
    // till profilen; den enda vägen ut är Till annonsen-knappen
    // (plus PriceCharting/Cardmarket-länkarna i detaljerna).
    clone.querySelectorAll(".card-title-top a, .imgcredit a")
      .forEach(a => {
        const span = document.createElement("span");
        span.textContent = a.textContent;
        a.replaceWith(span);
      });
    clone.querySelector(".bid-btn")?.remove();
    clone.querySelectorAll(".links a").forEach(a => {
      if (/(^|\.)(tradera\.com|vinted\.[a-z]+)$/.test(
            new URL(a.href).hostname)) a.remove();
    });
    // Börstabellen direkt efter prissiffrorna, före detaljerna.
    const sold = document.createElement("div");
    sold.className = "profile-sold";
    const details = clone.querySelector(".card-details");
    if (details) details.before(sold);
    else clone.querySelector(".body")?.append(sold);

    const overlay = document.createElement("div");
    overlay.className = "listing-profile";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Annonsprofil");
    overlay.innerHTML =
      `<div class="listing-profile-box">
         <div class="listing-profile-top">
           <strong>Annonsprofil</strong>
           <button type="button" class="listing-profile-close"
             aria-label="Stäng annonsprofilen">✕</button>
         </div>
         <div class="listing-profile-scroll"></div>
         <div class="listing-profile-foot">
           <a class="bid-btn profile-go" data-profile-go
             href="${esc(href)}">${esc(goLabel(card))}</a>
         </div>
       </div>`;
    overlay.querySelector(".listing-profile-scroll").append(clone);
    document.body.append(overlay);
    document.body.classList.add("listing-profile-open");
    // Platshållare (PriceCharting/sålda-snitt) som fylls async på
    // originalkortet speglas in i profilen medan den är öppen.
    const syncTimer = setInterval(() => {
      for (const sel of ["[data-pc-key]", "[data-sold-avg]"]) {
        const from = card.querySelector(sel);
        const to = clone.querySelector(sel);
        if (from && to && from.innerHTML &&
            to.innerHTML !== from.innerHTML)
          to.innerHTML = from.innerHTML;
      }
    }, 800);
    profile = {overlay, opener, original: card, syncTimer};
    try { history.pushState({listingProfile: true}, ""); } catch {}
    overlay.querySelector(".listing-profile-close")
      .addEventListener("click", () => closeProfile(false));
    overlay.addEventListener("click", e => {
      if (e.target === overlay) closeProfile(false);
    });
    overlay.querySelector(".listing-profile-close").focus();
    fillSold(overlay, card);
  }

  window.addEventListener("popstate", () => {
    if (profile) closeProfile(true);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && profile &&
        !document.body.classList.contains("photo-gallery-open"))
      closeProfile(false);
  });

  // Fånga tryck på kortet innan länken/galleriet hinner agera:
  // rubrik, bild, säljarfoto-öppna och Till annonsen/Tradera/
  // Vinted-länken öppnar profilen i stället för att lämna appen.
  // Pilar (bläddra), ⭐ Följer, favoritstjärna, ⚠️-rättning,
  // säljare, skick och PriceCharting/Cardmarket rörs inte.
  document.addEventListener("click", e => {
    if (e.target.closest(".listing-profile")) return;
    const card = e.target.closest("article.card");
    if (!card) return;
    if (e.target.closest("[data-gallery-prev],[data-gallery-next]," +
        ".star,.mark-star,[data-manual],[data-seller]," +
        "[data-mark],[data-star],[data-owned-key],select,button"))
      return;
    const a = e.target.closest("a");
    const img = e.target.closest(".imgwrap img, .imgwrap .noimg");
    if (a) {
      let host = "";
      try { host = new URL(a.href).hostname; } catch {}
      const isListing = /(^|\.)(tradera\.com|vinted\.[a-z]+)$/
        .test(host) && !a.closest(".seller-row");
      if (!isListing) return;
    } else if (!img) return;
    e.preventDefault();
    e.stopPropagation();
    openProfile(card, a || img);
  }, true);

  window.openListingProfile = openProfile;
})();
