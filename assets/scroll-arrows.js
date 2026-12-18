// Scroll-pilar (Robins önskemål 2026-12-17): scrollar man neråt dyker
// en pil upp i mitten av nedre kanten som scrollar ända ner; scrollar
// man uppåt en pil i mitten av övre kanten som scrollar ända upp.
// Gäller både Tradera- (index.html) och Vinted-sidan (vinted.html).
(function () {
  "use strict";
  var EDGE = 120; // px från kanten där pilen mot den kanten döljs
  var THRESHOLD = 10; // px åt ett håll innan riktningen slår om

  function makeButton(cls, label, path) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "scroll-arrow " + cls;
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">' +
      '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="2.6" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>';
    document.body.appendChild(btn);
    return btn;
  }

  var downBtn = makeButton("scroll-arrow-down", "Scrolla längst ner", "M5 9l7 7 7-7");
  var upBtn = makeButton("scroll-arrow-up", "Scrolla längst upp", "M5 15l7-7 7 7");

  // Upp-pilen ska ligga UNDER den sticky menyraden (knappar + sökfält),
  // inte bakom söktextfältet. Menyradens höjd varierar (safe-area,
  // sökrad, textstorlek), så mät den i stället för fast top i CSS.
  function positionUp() {
    var nav = document.querySelector(".market-tabs");
    if (!nav) return;
    var bottom = nav.getBoundingClientRect().bottom;
    upBtn.style.top = Math.max(0, Math.round(bottom) + 8) + "px";
  }

  var lastY = window.scrollY || 0;
  var acc = 0; // ackumulerad scroll åt senaste hållet
  var direction = 0; // 1 = neråt, -1 = uppåt, 0 = ingen än
  var jumping = false; // pilklick pågår: visa ingen pil under hoppet
  var ticking = false;

  function maxY() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  function render() {
    positionUp();
    var y = window.scrollY || 0;
    var showDown = !jumping && direction === 1 && maxY() - y > EDGE;
    var showUp = !jumping && direction === -1 && y > EDGE;
    downBtn.classList.toggle("visible", showDown);
    upBtn.classList.toggle("visible", showUp);
  }

  function onScroll() {
    var y = Math.max(0, window.scrollY || 0);
    var delta = y - lastY;
    lastY = y;
    if (jumping) {
      // Hoppet är klart när kanten nåtts; annars förblir pilarna dolda.
      if (y <= 1 || maxY() - y <= 1) jumping = false;
      render();
      return;
    }
    if (delta !== 0) {
      // Riktningsbyte nollställer ackumulatorn, så små jitter-rörelser
      // inte byter pil fram och tillbaka.
      if ((delta > 0) !== (acc > 0)) acc = 0;
      acc += delta;
      if (acc >= THRESHOLD) direction = 1;
      else if (acc <= -THRESHOLD) direction = -1;
    }
    render();
  }

  window.addEventListener("scroll", function () {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        onScroll();
      });
    }
  }, { passive: true });
  window.addEventListener("resize", render);
  if (window.ResizeObserver) {
    var navEl = document.querySelector(".market-tabs");
    if (navEl) new ResizeObserver(positionUp).observe(navEl);
  }
  // Användaren avbryter ett pilhopp genom att själv scrolla/ta tag.
  ["wheel", "touchstart"].forEach(function (ev) {
    window.addEventListener(ev, function () {
      if (jumping) { jumping = false; lastY = window.scrollY || 0; acc = 0; }
    }, { passive: true });
  });

  function jump(toBottom) {
    jumping = true;
    direction = 0;
    acc = 0;
    render();
    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: toBottom ? document.documentElement.scrollHeight : 0,
      behavior: reduced ? "auto" : "smooth"
    });
    // Säkerhetsnät om scrollen aldrig når kanten (t.ex. innehåll
    // som krymper): släpp spärren efter en stund.
    window.setTimeout(function () { jumping = false; render(); }, 3000);
  }

  downBtn.addEventListener("click", function () {
    // Listan visar 60 åt gången: botten av visade kort är "Visa fler"-
    // knappen, inte slutet av alla annonser. Ett tryck laddar nästa
    // 60 och scrollar till nya botten; upprepade tryck vandrar ner
    // genom hela listan utan att rendera tusentals kort på en gång.
    var more = document.getElementById("more");
    if (more) more.click();
    jump(true);
  });
  upBtn.addEventListener("click", function () { jump(false); });

  render();
})();
