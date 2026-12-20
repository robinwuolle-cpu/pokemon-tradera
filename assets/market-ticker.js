// Realtidsgraf bredvid notiserna (Robin 2026-12-20): liten
// börsticker i toppmenyn — sparkline + röd/grön % — tryck går
// till Statistik-sidan. Siffran är POKÉX: senaste veckans
// medianförändring för samma kort när den kan fastställas,
// annars marknadsindex mot sparat värde (index − 100).
// Uppdateras var 5:e minut medan sidan är synlig (arkivet
// hämtas färskt, SoldArchive.refreshMarket stryper själv).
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
      `<polyline points="${line}" class="mt-line ${up ? "mt-up" : "mt-down"}"/>` +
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
      link.querySelector(".mt-graph").innerHTML =
        sparklineSvg(model.points, model.up);
      const pctEl = link.querySelector(".mt-pct");
      pctEl.textContent = `${model.pct > 0 ? "+" : ""}${num(model.pct)}%`;
      link.classList.toggle("mt-is-up", model.up);
      link.classList.toggle("mt-is-down", !model.up);
      link.title = `${model.label} · Tryck för statistik`;
      link.setAttribute("aria-label",
        `${model.label}. Tryck för statistik.`);
      link.hidden = false;
    } catch {}
  }
  update();
  setInterval(() => { if (!document.hidden) update(); }, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update();
  });
})();
