// Realtidsgraf bredvid notiserna (Robin 2026-12-20): liten
// börsticker i toppmenyn — sparkline + röd/grön % — tryck går
// till Statistik-sidan. Siffran är POKÉX: senaste veckans
// medianförändring för samma kort när den kan fastställas,
// annars marknadsindex mot sparat värde (index − 100).
// Uppdateras var 5:e minut medan sidan är synlig (arkivet
// hämtas färskt, SoldArchive.refreshMarket stryper själv).
// Uppdateringen animeras (Robin 2026-12-20): linjen ritar sig
// själv, slutpunkten poppar och % räknar till nya värdet —
// bara när siffran faktiskt ändrats, aldrig vid reduced motion.
(() => {
  "use strict";
  const num = n => n.toLocaleString("sv-SE",
    {minimumFractionDigits: 1, maximumFractionDigits: 1});
  function tickerModel(m) {
    if (!m || !m.count || !Number.isFinite(m.index)) return null;
    const trend = m.recent && Number.isFinite(m.recent.change);
    const pct = trend ? m.recent.change : m.index - 100;
    const points = (m.history || []).map(p => p.index)
      .filter(Number.isFinite).slice(-14);
    return {pct, up: pct >= 0, points,
      label: trend
        ? `POKÉX trend ${pct > 0 ? "+" : ""}${num(pct)} % senaste veckan`
        : `POKÉX index ${num(m.index)} (${pct > 0 ? "+" : ""}${num(pct)} % mot värde)`};
  }
  function sparklineSvg(points, up) {
    const pts = (points || []).filter(Number.isFinite);
    if (pts.length < 2) return "";
    const W = 34, H = 16, pad = 2;
    const lo = Math.min(...pts), hi = Math.max(...pts);
    const span = hi - lo || 1;
    const xy = pts.map((v, i) => [
      pad + (W - 2 * pad) * i / (pts.length - 1),
      H - pad - (H - 2 * pad) * (v - lo) / span]);
    const line = xy.map(p => p.map(n => Math.round(n * 10) / 10).join(","))
      .join(" ");
    const last = xy[xy.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
      `<polyline points="${line}" pathLength="1" class="mt-line ${up ? "mt-up" : "mt-down"}"/>` +
      `<circle cx="${Math.round(last[0] * 10) / 10}" cy="${Math.round(last[1] * 10) / 10}" r="2" class="mt-dot ${up ? "mt-up" : "mt-down"}"/></svg>`;
  }
  const api = {tickerModel, sparklineSvg};
  if (typeof window !== "undefined") window.PokeTicker = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  const nav = document.querySelector(".market-tabs-inner");
  if (!nav || !window.SoldArchive || !window.PokeX) return;
  const link = document.createElement("a");
  link.className = "market-ticker";
  link.href = "statistik.html";
  link.hidden = true;
  link.innerHTML = `<span class="mt-live" aria-hidden="true"></span>` +
    `<span class="mt-graph"></span><span class="mt-pct"></span>`;
  function place() {
    const bell = nav.querySelector("#noticeBtn");
    if (bell && link.nextElementSibling !== bell) bell.before(link);
    else if (!bell && link.parentNode !== nav) nav.appendChild(link);
  }
  place();
  new MutationObserver(place).observe(nav, {childList: true});

  const reducedMotion = () => window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let lastKey = null, lastPct = null, countRaf = 0, animTimer = 0;
  function animate(model) {
    // Linjen ritar sig + punkten poppar (CSS), % räknar upp/ner
    // från förra värdet (0 vid första visningen).
    link.classList.remove("mt-anim");
    void link.offsetWidth; // starta om animationen
    link.classList.add("mt-anim");
    clearTimeout(animTimer);
    animTimer = setTimeout(() => link.classList.remove("mt-anim"), 1200);
    const pctEl = link.querySelector(".mt-pct");
    const from = lastPct == null ? 0 : lastPct, to = model.pct;
    cancelAnimationFrame(countRaf);
    if (reducedMotion() || from === to) {
      pctEl.textContent = `${to > 0 ? "+" : ""}${num(to)}%`;
      return;
    }
    const t0 = performance.now(), dur = 700;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = from + (to - from) * eased;
      pctEl.textContent = `${v > 0 ? "+" : ""}${num(v)}%`;
      if (k < 1) countRaf = requestAnimationFrame(step);
    };
    countRaf = requestAnimationFrame(step);
  }
  async function update() {
    try {
      const SA = window.SoldArchive;
      const index = SA.refreshMarket
        ? await SA.refreshMarket() : await SA.loadIndex();
      if (!index) return;
      const m = window.PokeX.calculate(SA.records(),
        index.generatedAt, SA.isVerified);
      const model = tickerModel(m);
      if (!model) return;
      const key = model.pct.toFixed(2) + "|" + model.points.join(",");
      const changed = key !== lastKey;
      if (changed) {
        link.querySelector(".mt-graph").innerHTML =
          sparklineSvg(model.points, model.up);
      }
      link.classList.toggle("mt-is-up", model.up);
      link.classList.toggle("mt-is-down", !model.up);
      link.title = `${model.label} · Tryck för statistik`;
      link.setAttribute("aria-label",
        `${model.label}. Tryck för statistik.`);
      link.hidden = false;
      if (changed) animate(model);
      lastKey = key;
      lastPct = model.pct;
    } catch {}
  }
  update();
  setInterval(() => { if (!document.hidden) update(); }, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update();
  });
})();
