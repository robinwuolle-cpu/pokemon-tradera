// Annonsprofil i appen först (Robin 2026-12-20): tryck på
// rubrik, bild eller "Till annonsen" på ett kort öppnar en
// profilvy i appen — bild (bläddra/zooma som förut), priser
// (bud/värde/maxbud/vinst + Cardmarket/PriceCharting/sålda-
// raderna) och börstabellen (graf + sålda-tabell för kortet) —
// och först därifrån går man vidare med den stora
// "Till annonsen"-knappen till Tradera/Vinted. Gäller
// Tradera/Vinted/Mix (samma article.card på alla tre).
// Även länkar UTANFÖR kortet — notiser i 🔔-dropdownen/fallback-
// rutan, kortsökens annonstitlar, mobilnotisens djup-länk
// (#annons=<url>) — öppnar profilen först (Robin 2026-12-20:
// "Gäller det även länkarna i notifikationer?" — det gjorde det
// inte, de gick direkt ut). Kortet byggs ur datan via
// PokeListingCardByUrl även om det är paginerat/bortfiltrerat;
// annons på andra fliken går via djup-länk till den sidan.
// Bara annons som lämnat datan helt (avslutad/rotierad bort)
// faller tillbaka på direktlänken — då finns ingen profil att visa.
(() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  let profile = null; // {overlay, opener, original, syncTimer}

  function closeProfile(fromPop, keepFocus) {
    if (!profile) return;
    clearInterval(profile.syncTimer);
    profile.overlay.remove();
    document.body.classList.remove("listing-profile-open");
    const opener = profile.opener;
    profile = null;
    if (!fromPop && history.state && history.state.listingProfile)
      history.back();
    if (!keepFocus) opener?.focus?.({preventScroll: true});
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

  // Klipp bara Vinteds strukturerade katalogsuffix, aldrig kortnummer,
  // variant, språk eller annan information i säljarens egen rubrik.
  function profileTitle(raw, href) {
    const title = String(raw || "").trim();
    if (!/(^|\.)vinted\.[a-z]+$/i.test(new URL(href).hostname)) return title;
    return title.split(/,\s*(?:varumärke|skick|storlek):/i)[0].trim() || title;
  }

  function arrangeProfileGallery(clone, href) {
    const wrap = clone.querySelector(".imgwrap");
    const old = clone.querySelector(".card-title-top");
    let title = "Annons";
    if (old) {
      const raw = old.querySelector("a")?.getAttribute("title") || old.textContent;
      title = profileTitle(raw, href);
      const heading = document.createElement("h2");
      heading.className = "profile-title";
      heading.textContent = title;
      if (title !== raw) heading.title = raw;
      old.remove();
      if (wrap) wrap.before(heading);
      else clone.prepend(heading);
    }
    if (!wrap) return title;
    // Alla bildkontroller stannar i samma data-gallery-slides-wrapper
    // så befintlig bläddring/zoom fungerar utan att täcka bilden.
    const prev = wrap.querySelector("[data-gallery-prev]");
    const next = wrap.querySelector("[data-gallery-next]");
    const count = wrap.querySelector("[data-gallery-count]");
    const credit = wrap.querySelector(".imgcredit");
    if (prev && next && count) {
      const controls = document.createElement("div");
      controls.className = "profile-gallery-controls";
      controls.append(prev, count, next);
      count.setAttribute("aria-live", "polite");
      wrap.append(controls);
      // Bildräknaren innehåller redan säljarfoto-etiketten.
      credit?.remove();
    } else if (credit) {
      credit.classList.remove("imgcredit-overlay");
      credit.textContent = "Säljarens foto";
      wrap.append(credit);
    }
    return title;
  }

  function setupShare(overlay, card, href, profileHeading) {
    const button = overlay.querySelector("[data-profile-share]");
    const copy = overlay.querySelector("[data-profile-share-copy]");
    const status = overlay.querySelector("[data-profile-share-status]");
    if (!isListingItem(href)) return;
    const external = new URL(href);
    if (!["http:", "https:"].includes(external.protocol) ||
        external.username || external.password) return;
    external.protocol = "https:";
    external.search = "";
    external.hash = "";
    // Bygg länken från annonsens adress, aldrig från appens
    // aktuella query/hash (som kan innehålla privat synkdata).
    const url = new URL(deepLink(external.href), location.href).href;
    const title = profileHeading || card.querySelector(".card-title-top a")?.textContent.trim()
      || "Annons i PokéTradera";
    button.hidden = false;
    button.addEventListener("click", async () => {
      button.disabled = true;
      status.textContent = "";
      copy.hidden = true;
      try {
        if (typeof navigator.share === "function") {
          try {
            await navigator.share({title, url});
            return;
          } catch (error) {
            if (error?.name === "AbortError") return;
          }
        }
        try {
          if (typeof navigator.clipboard?.writeText === "function") {
            await navigator.clipboard.writeText(url);
            status.textContent = "Länken kopierades.";
            return;
          }
        } catch {}
        copy.hidden = false;
        copy.value = url;
        status.textContent = "Markera och kopiera länken.";
        copy.focus();
        copy.select();
      } finally {
        button.disabled = false;
      }
    });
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
      variant: card.dataset.soldVariant || "",
      grade: card.dataset.soldGrade || "",
      setId: card.dataset.soldSet || null};
    const title = `${cand.name} ${cand.label}`.trim() +
      (card.dataset.soldSetName ? ` · ${card.dataset.soldSetName}` : "") +
      (cand.variant ? ` · ${cand.variant}` : "") +
      (cand.grade ? ` · ${cand.grade}` : "");
    slot.innerHTML = window.SoldArchive.tableHtml(
      window.SoldArchive.rowsFor(cand), title);
  }

  function openProfile(card, opener, opts = {}) {
    closeProfile(true, !!opts.replace);
    const href = listingHref(card);
    if (!href) return;
    const clone = card.cloneNode(true);
    clone.classList.add("profile-card");
    clone.removeAttribute("data-watch");
    // Detaljerna alltid öppna i profilen; Visa mer-knappen behövs
    // inte. Döda kontroller (ointressant/säljare/manuell/äger)
    // tas bort. Skick bedöms däremot BARA här i profilen
    // (Robin 2026-12-20) — väljaren byggs nedan, och bedömt
    // skick syns som badge på korten på samtliga sidor.
    // Bildpilarna behålls (bläddring) och bildtryck öppnar
    // zoom-galleriet som förut.
    clone.querySelector(".card-more-btn")?.remove();
    clone.querySelector(".card-details")?.removeAttribute("hidden");
    clone.querySelector(".marks")?.remove();
    clone.querySelector(".sold-table-btn")?.remove();
    clone.querySelectorAll("[data-manual]:not([data-set-switch]),[data-owned-key]," +
      "[data-mark]:not(.mark-star)").forEach(el => el.remove());
    // Intresse = hjärta grått/rött i annonsprofilen (Robin
    // 2026-12-21): samma intressemärkning som ♥ bredvid
    // tiden i listan — Intresserade-listan, 5-min-notisen och
    // svep fungerar oförändrat. Följer/favorit = stjärnan ★ på
    // bilden, kvar som i listan. Klonen har inga egna lyssnare,
    // så trycken går via bryggorna i app.js/vinted.js (samma
    // setMark/toggleFavorite) och lägena synkas direkt utan att
    // profilen stängs.
    clone.querySelectorAll(".mark-star").forEach(el => {
      el.classList.add("profile-interest");
      const syncHeart = active => {
        el.classList.toggle("active", active);
        el.innerHTML = `<span class="heart" aria-hidden="true">♥</span>`;
        el.setAttribute("aria-pressed", String(active));
        el.setAttribute("aria-label",
          active ? "Ta bort intresse" : "Markera intresse");
        el.title = active
          ? "Intresserad — tryck för att ta bort" : "Markera intresse";
      };
      syncHeart(el.classList.contains("active"));
      el.addEventListener("click", () => {
        const key = el.dataset.key;
        let active = window.PokeInterested?.toggleByKey(key);
        if (active == null) {
          const target = [...document.querySelectorAll(
            ".mark-star[data-mark='interested']")]
            .find(x => x.dataset.key === key &&
              !x.closest(".listing-profile"));
          if (!target) return;
          target.click();
          active = !el.classList.contains("active");
        }
        syncHeart(active);
      });
    });
    clone.querySelectorAll(".star").forEach(el => {
      el.addEventListener("click", () => {
        const key = el.dataset.star;
        let active = window.PokeFavorite?.toggleByKey(key);
        if (active == null) {
          const target = [...document.querySelectorAll(".star[data-star]")]
            .find(x => x.dataset.star === key &&
              !x.closest(".listing-profile"));
          if (!target) return;
          target.click();
          active = !el.classList.contains("active");
        }
        el.classList.toggle("active", active);
        el.setAttribute("aria-pressed", String(active));
        el.title = active ? "Ta bort från favoriter"
          : "Lägg kortet som favoritsökord — notis när nytt sånt kort läggs upp";
      });
    });
    // Setraden i profilen byter set som i listan: stäng profilen
    // och tryck på originalkortets setrad (samma kontrollerade
    // lista där namn + nummer måste stämma).
    clone.querySelectorAll("[data-set-switch]").forEach(el => {
      el.addEventListener("click", () => {
        const key = el.dataset.manual;
        closeProfile();
        const target = [...document.querySelectorAll("[data-set-switch]")]
          .find(x => x.dataset.manual === key &&
            !x.closest(".listing-profile"));
        if (target) target.click();
      });
    });
    // Säljaren i profilen är ingången till säljarvyn (Robin
    // 2026-12-20): tryck stänger profilen och samlar alla
    // säljarens kvarvarande annonser i listan bakom.
    clone.querySelectorAll("button[data-seller]").forEach(el => {
      el.title = "Visa alla säljarens kvarvarande annonser";
      el.addEventListener("click", () => {
        const key = el.dataset.seller;
        closeProfile();
        const target = [...document.querySelectorAll("button[data-seller]")]
          .find(x => x.dataset.seller === key &&
            !x.closest(".listing-profile"));
        if (target) target.click();
        else if (window.PokeFilterSeller) window.PokeFilterSeller(key);
      });
    });
    const profileHeading = arrangeProfileGallery(clone, href);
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
    // Skickväljaren: enda stället skicket bedöms. Icke-singel
    // (bulk/box/...) har ingen skickbedömning, som förut.
    if (card.dataset.conditionEligible && window.PokeCondition) {
      const picker = document.createElement("label");
      picker.className = "condition-picker profile-condition";
      const current = card.dataset.conditionValue || "";
      picker.innerHTML = `Bedöm skick:
        <select data-profile-condition aria-label="Betygsätt skick">
          <option value="">Ej bedömt</option>
          ${window.PokeCondition.options.map(([v, label, f]) =>
            `<option value="${esc(v)}"${v === current ? " selected" : ""}>` +
            `${esc(label)} (${Math.round(f * 100)}%)</option>`).join("")}
        </select>`;
      const details0 = clone.querySelector(".card-details");
      if (details0) details0.before(picker);
      else clone.querySelector(".body")?.append(picker);
      picker.querySelector("select").addEventListener("change", e => {
        const key = card.dataset.key;
        const scrollTop = profile?.overlay
          .querySelector(".listing-profile-scroll")?.scrollTop || 0;
        if (!window.PokeCondition.setByKey(key, e.target.value)) return;
        // Listan är omritad med nytt skickpris/maxbud/badge —
        // bygg om profilen från färska kortet (eller ur datan om
        // kortet filtrerades bort) så siffrorna här stämmer.
        const fresh = document.querySelector(
          `article.card[data-key="${CSS.escape(key)}"]:not(.profile-card)`) ||
          window.PokeListingCardByUrl?.(href);
        if (fresh) {
          openProfile(fresh, opener, {replace: true, scrollTop});
          profile?.overlay.querySelector("[data-profile-condition]")
            ?.focus();
        }
      });
    }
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
         </div>
         <div class="listing-profile-scroll"></div>
         <div class="listing-profile-foot">
           <button type="button" class="listing-profile-close profile-back"
             aria-label="Tillbaka" title="Tillbaka">←</button>
           <a class="bid-btn profile-go" data-profile-go
             href="${esc(href)}">${esc(goLabel(card))}</a>
           <button type="button" class="profile-share" data-profile-share hidden
             aria-label="Dela" title="Dela"><svg viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="2" stroke-linecap="round"
             stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/></svg></button>
           <small class="profile-share-status" data-profile-share-status role="status"></small>
           <input type="text" class="profile-share-copy" data-profile-share-copy
             aria-label="Länk till annonsprofilen" readonly hidden>
         </div>
       </div>`;
    setupShare(overlay, card, href, profileHeading);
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
    if (opts.scrollTop)
      overlay.querySelector(".listing-profile-scroll").scrollTop =
        opts.scrollTop;
    if (!opts.replace)
      try { history.pushState({listingProfile: true}, ""); } catch {}
    overlay.querySelector(".listing-profile-close")
      .addEventListener("click", () => closeProfile(false));
    overlay.addEventListener("click", e => {
      if (e.target === overlay) closeProfile(false);
    });
    if (!opts.replace)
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

  // --- Notis-/djup-länkar till profilen -------------------------
  const isListingItem = u => {
    try {
      const url = new URL(u);
      return /(^|\.)(tradera\.com|vinted\.[a-z]+)$/.test(url.hostname) &&
        /^\/(item|items)\/\d+/.test(url.pathname);
    } catch { return false; }
  };
  const sourceOf = u =>
    /vinted\./.test(new URL(u).hostname) ? "vinted" : "tradera";
  const pageSource = () =>
    document.body?.dataset.source === "mix" ? "mix"
    : /vinted\.html$/.test(location.pathname) ? "vinted" : "tradera";
  const deepLink = u => (pageSource() === "mix" ? "mix.html"
    : sourceOf(u) === "vinted" ? "vinted.html" : "index.html") +
    "#annons=" + encodeURIComponent(u);
  function cardByUrl(url) {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    for (const card of document.querySelectorAll(
        "#grid article.card:not(.profile-card)")) {
      const a = card.querySelector(".card-title-top a, .bid-btn");
      try {
        if (a && new URL(a.href).pathname.replace(/\/+$/, "") === path)
          return card;
      } catch {}
    }
    return window.PokeListingCardByUrl
      ? window.PokeListingCardByUrl(url) : null;
  }
  function openByUrl(url, opener, beforeOpen) {
    const card = cardByUrl(url);
    if (!card) return false;
    if (beforeOpen) beforeOpen();
    const panel = document.getElementById("noticePanel");
    if (panel) panel.hidden = true;
    document.getElementById("noticeBtn")
      ?.setAttribute("aria-expanded", "false");
    openProfile(card, opener || null);
    return true;
  }
  // Mobilnotis (SW/Android) och notis på andra fliken landar som
  // #annons=<annons-url>: öppna profilen när datan laddat; finns
  // annonsen inte längre i datan går länken direkt som förut.
  let dataReady = false;
  function tryDeepLink(final) {
    const m = /^#annons=(.+)$/.exec(location.hash || "");
    if (!m) return;
    let url;
    try { url = decodeURIComponent(m[1]); } catch { return; }
    if (!isListingItem(url)) return;
    // Rensa #annons före openProfile pushar sin historikpost,
    // annars skriver replaceState över den och bakåt stänger inte.
    const opened = openByUrl(url, null, () => {
      try { history.replaceState(null, "",
        location.pathname + location.search); } catch {}
    });
    if (!opened && final) location.href = url;
  }
  window.addEventListener("poke-data-ready", () => {
    dataReady = true;
    tryDeepLink(true);
  });
  window.addEventListener("hashchange", () => tryDeepLink(dataReady));
  tryDeepLink(false);

  // Fånga tryck på kortet innan länken/galleriet hinner agera:
  // rubrik, bild, säljarfoto-öppna och Till annonsen/Tradera/
  // Vinted-länken öppnar profilen i stället för att lämna appen.
  // Pilar (bläddra), ♥ intresse, favoritstjärna, ⚠️-rättning,
  // säljare, skick och PriceCharting/Cardmarket rörs inte.
  document.addEventListener("click", e => {
    if (e.target.closest(".listing-profile, .member-dialog, .admin-picker")) return;
    // Annonslänk utanför ett kort (notis i dropdownen, kortsök,
    // fallback-rutan): profilen först, inte direkt ut.
    const outside = e.target.closest("a");
    if (outside && !outside.closest("article.card") &&
        isListingItem(outside.href)) {
      e.preventDefault();
      e.stopPropagation();
      if (openByUrl(outside.href, outside)) return;
      const here = pageSource();
      if (here !== "mix" && here !== sourceOf(outside.href))
        location.href = deepLink(outside.href);
      else if (dataReady) location.href = outside.href;
      else location.hash = "annons=" + encodeURIComponent(outside.href);
      return;
    }
    const card = e.target.closest("article.card");
    if (!card) return;
    if (e.target.closest("[data-gallery-prev],[data-gallery-next]," +
        ".star,.mark-star,[data-manual],[data-set-switch],button[data-seller]," +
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

  // Listan ritas om vid Firestore-snapshot. Uppdatera även klonen
  // i öppen profil, utan att förlora foto, scroll eller delningsläge.
  document.addEventListener("poketradera-corrections", () => queueMicrotask(() => {
    if (!profile) return;
    const href = listingHref(profile.original);
    const fresh = document.querySelector(
      `article.card[data-key="${CSS.escape(profile.original.dataset.key)}"]:not(.profile-card)`) ||
      window.PokeListingCardByUrl?.(href);
    if (!fresh) return;
    const clone = profile.overlay.querySelector(".profile-card");
    const button = clone.querySelector("[data-match-flag]");
    const next = fresh.querySelector("[data-match-flag]");
    if (button && next) button.replaceWith(next.cloneNode(true));
    else if (button) button.remove();
    else if (next) clone.querySelector(".imgwrap")?.append(next.cloneNode(true));
    const oldReview = clone.querySelector(".flag-review-controls");
    const newReview = fresh.querySelector(".flag-review-controls");
    if (oldReview && newReview) oldReview.replaceWith(newReview.cloneNode(true));
    else if (oldReview) oldReview.remove();
    else if (newReview) {
      let row = clone.querySelector(".badge-row-secondary");
      if (!row) {
        row = document.createElement("div"); row.className = "badge-row-secondary";
        clone.querySelector(".quick")?.before(row);
      }
      row.append(newReview.cloneNode(true));
    }
    // Adminbeslut kan ändra priset; bygg om hela profilen då.
    if (clone.querySelector(".quick")?.innerHTML !== fresh.querySelector(".quick")?.innerHTML ||
        clone.dataset.soldId !== fresh.dataset.soldId ||
        clone.querySelector(".correction")?.textContent !== fresh.querySelector(".correction")?.textContent) {
      const scrollTop = profile.overlay.querySelector(".listing-profile-scroll").scrollTop;
      openProfile(fresh, profile.opener, {replace: true, scrollTop});
    }
  }));

  window.openListingProfile = openProfile;
})();
