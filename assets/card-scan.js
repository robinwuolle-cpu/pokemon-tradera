// Bildskanning (Robin 2026-12-19): helskärm Matrix high-tech.
// Fota/ladda upp kort, OCR i webbläsaren, korrigera läst namn mot
// Cardmarket-indexet (nummer 64/86 är entydigt Cobalion ex även om
// OCR läser BASIC som "Bazi") och kör samma kortsök som sökfältet.
// Bilden lämnar aldrig enheten.
(() => {
  "use strict";
  const STOP = new Set(("pokemon basic easic bazi stage evolves from hp weakness weaknes resistance retreat " +
    "illus illustrator the and for with your you this that card cards attack damage energy " +
    "trainer supporter item stadium tool special rule prize deck hand discard shuffle " +
    "put into play active bench opponent turn during when once ability metal road power tackle").split(" "));
  const cleanLine = s => String(s || "").replace(/[|\\_~^`<>[\]{}]/g, " ").replace(/\s+/g, " ").trim();
  const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function lev(a, b) {
    a = norm(a).replace(/ /g, ""); b = norm(b).replace(/ /g, "");
    if (!a || !b) return 99;
    let prev = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++)
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i-1] === b[j-1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const sim = (a, b) => {
    const x = norm(a).replace(/ /g, ""), y = norm(b).replace(/ /g, "");
    if (!x || !y) return 0;
    if (x === y) return 1;
    return Math.max(0, 1 - lev(x, y) / Math.max(x.length, y.length));
  };
  const isStop = w => {
    const n = norm(w);
    return STOP.has(n) || (n.length >= 4 && ["basic","stage","pokemon","ability"].some(s => sim(n, s) >= .72));
  };

  function parseOcr(text) {
    const raw = String(text || "");
    const lines = raw.split(/\n+/).map(cleanLine).filter(Boolean);
    let number = null;
    const frac = raw.match(/\b0*(\d{1,3})\s*\/\s*0*(\d{1,3})\b/);
    if (frac) number = `${+frac[1]}/${+frac[2]}`;
    let promo = null;
    const pm = raw.match(/\b(SVP|SWSH|SM|XY|BW|DP|HGSS|MEP|POP)\s*-?\s*0*(\d{1,3})\b/i);
    if (pm) promo = `${pm[1].toUpperCase()} ${+pm[2]}`;
    // Namnkandidater poängsätts i stället för första ordet: på
    // Robins Cobalion-foto lästes BASIC som "Bazi" och vann förut.
    // Längre ord, ord före ex/GX, rad med HP och tidig rad vinner.
    let best = null;
    lines.slice(0, 12).forEach((line, li) => {
      const words = line.replace(/@/g, " ").split(" ").filter(Boolean);
      words.forEach((w, wi) => {
        const clean = w.replace(/[^A-Za-zÀ-ÿ'’.-]/g, "");
        if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’.-]{2,}$/.test(clean) || isStop(clean) ||
            /^(SVP|SWSH|SM|XY|BW|DP|HGSS|MEP|POP)$/i.test(clean)) return;
        let score = clean.length * 2 - li * 1.5 - wi * .7;
        if (/^(ex|EX|GX|V|VMAX|VSTAR|LV\.?X)$/.test(words[wi + 1] || "")) score += 14;
        if (/\bHP\b|\b\d{2,3}\b/.test(line)) score += 5;
        if (/^[A-ZÀ-Þ][a-zà-ÿ]/.test(clean)) score += 3;
        if (clean.length <= 4) score -= 7;
        const keep = [clean];
        for (const s of words.slice(wi + 1, wi + 3)) {
          if (/^(ex|EX|GX|V|VMAX|VSTAR|LV\.?X|δ|☆|★)$/.test(s)) keep.push(s); else break;
        }
        if (!best || score > best.score) best = {name: keep.join(" "), score};
      });
    });
    const name = best ? best.name : null;
    return {name, number, promo, query: [name, number || promo].filter(Boolean).join(" ").trim(), lines};
  }

  // Korrigera mot riktiga kort i indexet. Exakt fraktion först:
  // finns bara ett kort 64/86 är det svaret oavsett OCR-namn.
  // Flera med samma fraktion: fuzzy mot OCR-texten, annars fråga
  // bara på numret så söken visar kandidaterna (ingen gissning).
  function correctOcr(parsed, cards) {
    if (!parsed || !cards) return parsed;
    const entries = Object.entries(cards).map(([key, e]) => ({key, name: e[0], setName: e[1], label: String(e[2] || "")}));
    let pool = [];
    if (parsed.number) {
      const [n, d] = parsed.number.split("/").map(Number);
      pool = entries.filter(e => {
        const m = e.label.match(/^0*(\d+)\s*\/\s*0*(\d+)$/);
        return m && +m[1] === n && +m[2] === d;
      });
    } else if (parsed.promo) {
      const p = norm(parsed.promo).replace(/ /g, "");
      pool = entries.filter(e => norm(e.label.split("/")[0]).replace(/ /g, "") === p);
    }
    const ocrText = [parsed.name || "", ...(parsed.lines || [])].join(" ");
    const rank = list => list.map(e => {
      const base = e.name.replace(/\s+(ex|EX|GX|V|VMAX|VSTAR)$/i, "");
      let s = Math.max(sim(parsed.name || "", e.name), sim(parsed.name || "", base));
      for (const tok of norm(ocrText).split(" "))
        if (tok.length >= 4) s = Math.max(s, sim(tok, base) * .98);
      if (norm(ocrText).includes(norm(base))) s = Math.max(s, .99);
      return {...e, score: s};
    }).sort((a, b) => b.score - a.score);
    if (pool.length === 1) {
      const e = pool[0];
      return {...parsed, name: e.name, correctedFrom: parsed.name !== e.name ? parsed.name : null,
        matchedCard: e, query: `${e.name} ${parsed.number || parsed.promo}`.trim()};
    }
    if (pool.length > 1) {
      const r = rank(pool);
      if (r[0].score >= .68 && r[0].score - r[1].score >= .08) {
        const e = r[0];
        return {...parsed, name: e.name, correctedFrom: parsed.name !== e.name ? parsed.name : null,
          matchedCard: e, query: `${e.name} ${parsed.number || parsed.promo}`.trim()};
      }
      const topName = r[0].score >= .68 ? r[0].name : null;
      return {...parsed, name: topName, ambiguous: pool.length,
        candidates: r.slice(0, 6),
        query: [topName, parsed.number || parsed.promo].filter(Boolean).join(" ")};
    }
    // Inget nummer: fuzzy mot unika kortnamn, bara vid tydlig träff.
    if (parsed.name) {
      const uniq = [...new Map(entries.map(e => [norm(e.name), e])).values()];
      const r = rank(uniq);
      if (r[0] && r[0].score >= .78 && r[0].score - (r[1]?.score || 0) >= .07)
        return {...parsed, name: r[0].name,
          correctedFrom: parsed.name !== r[0].name ? parsed.name : null,
          matchedCard: r[0], query: r[0].name};
    }
    return parsed;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {parseOcr, correctOcr};
    return;
  }

  const form = document.getElementById("pokeSearchForm");
  const input = document.getElementById("pokeSearchInput");
  if (!form || !input) return;
  const esc = s => String(s ?? "").replace(/[&<>\"']/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  const style = document.createElement("style");
  style.textContent = `
  #matrixScan{position:fixed;inset:0;z-index:9999;background:#010603;color:#b6ffd0;
    font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden}
  #matrixScan[hidden]{display:none}
  #matrixRain{position:absolute;inset:0;width:100%;height:100%;opacity:.5}
  #matrixScan .ms-vignette{position:absolute;inset:0;pointer-events:none;
    background:radial-gradient(ellipse at center,transparent 35%,rgba(0,0,0,.82) 100%),
    repeating-linear-gradient(0deg,rgba(0,255,140,.035) 0 1px,transparent 1px 4px)}
  #matrixScan .ms-inner{position:relative;height:100%;display:flex;flex-direction:column;
    align-items:center;padding:max(18px,env(safe-area-inset-top)) 18px max(18px,env(safe-area-inset-bottom));
    box-sizing:border-box;overflow-y:auto}
  #matrixScan .ms-head{width:min(680px,100%);display:flex;justify-content:space-between;align-items:center;
    letter-spacing:.22em;font-size:12px;color:#4dff91;text-shadow:0 0 12px #00ff7a}
  #matrixScan .ms-close{background:rgba(0,40,20,.7);color:#b6ffd0;border:1px solid #00ff7a;
    border-radius:8px;padding:10px 14px;font:inherit;cursor:pointer;box-shadow:0 0 16px rgba(0,255,122,.35)}
  #matrixScan .ms-frame{position:relative;margin:auto;width:min(430px,92vw);max-height:62vh;
    border:1px solid rgba(0,255,140,.65);box-shadow:0 0 0 1px rgba(0,255,140,.15),0 0 42px rgba(0,255,122,.45),
    inset 0 0 32px rgba(0,255,122,.18);background:rgba(0,20,10,.55);overflow:hidden}
  #matrixScan .ms-frame img{display:block;width:100%;max-height:62vh;object-fit:contain;
    filter:saturate(1.08) contrast(1.05)}
  #matrixScan .ms-corner{position:absolute;width:34px;height:34px;border-color:#7dffb2;border-style:solid;z-index:3}
  #matrixScan .ms-c1{top:6px;left:6px;border-width:3px 0 0 3px}
  #matrixScan .ms-c2{top:6px;right:6px;border-width:3px 3px 0 0}
  #matrixScan .ms-c3{bottom:6px;left:6px;border-width:0 0 3px 3px}
  #matrixScan .ms-c4{bottom:6px;right:6px;border-width:0 3px 3px 0}
  #matrixScan .ms-line{position:absolute;left:0;right:0;height:3px;z-index:2;pointer-events:none;
    background:#baffd4;box-shadow:0 0 18px 5px rgba(0,255,140,.85);animation:msSweep 1.7s ease-in-out infinite alternate}
  @keyframes msSweep{from{top:2%}to{top:97%}}
  #matrixScan .ms-grid{position:absolute;inset:0;z-index:1;pointer-events:none;
    background:linear-gradient(rgba(0,255,140,.13) 1px,transparent 1px),
    linear-gradient(90deg,rgba(0,255,140,.13) 1px,transparent 1px);background-size:44px 44px}
  #matrixScan .ms-status{width:min(680px,100%);text-align:center;margin-top:18px}
  #matrixScan .ms-big{font-size:clamp(22px,6vw,38px);font-weight:800;letter-spacing:.08em;
    color:#eafff1;text-shadow:0 0 18px #00ff7a}
  #matrixScan .ms-sub{color:#7dffb2;margin-top:8px;font-size:14px;line-height:1.5}
  #matrixScan .ms-bar{height:8px;border:1px solid #00ff7a;margin:16px auto 0;max-width:520px;
    background:rgba(0,255,122,.08);box-shadow:0 0 14px rgba(0,255,122,.35)}
  #matrixScan .ms-fill{height:100%;width:0;background:#00ff7a;box-shadow:0 0 16px #00ff7a;transition:width .25s}
  #matrixScan form{display:flex;gap:8px;width:min(620px,100%);margin:18px auto 0}
  #matrixScan input{flex:1;min-width:0;background:rgba(0,25,12,.9);color:#eafff1;
    border:1px solid #00ff7a;border-radius:10px;padding:13px 14px;font:inherit;font-size:16px}
  #matrixScan .ms-go{background:#00ff7a;color:#021207;border:0;border-radius:10px;
    padding:13px 18px;font:inherit;font-weight:900;cursor:pointer;box-shadow:0 0 22px rgba(0,255,122,.65)}
  #matrixScan details{width:min(620px,100%);margin:14px auto 0;color:#7dffb2}
  #matrixScan pre{white-space:pre-wrap;text-align:left;font-size:12px}
  @media (prefers-reduced-motion:reduce){#matrixScan .ms-line{animation:none;top:50%}}`;
  document.head.appendChild(style);

  const btn = document.createElement("button");
  btn.type = "button"; btn.id = "cardScanBtn"; btn.textContent = "📷";
  btn.title = "Skanna kort med kameran";
  btn.setAttribute("aria-label", "Skanna kort med kameran eller ladda upp bild");
  btn.style.cssText = "padding:12px 16px";
  form.appendChild(btn);
  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/*";
  file.setAttribute("capture", "environment"); file.hidden = true;
  document.body.appendChild(file);

  const overlay = document.createElement("section");
  overlay.id = "matrixScan"; overlay.hidden = true;
  overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Kortskanning");
  document.body.appendChild(overlay);
  let scanToken = 0, rainStop = null;

  function startRain() {
    const canvas = overlay.querySelector("#matrixRain");
    if (!canvas || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    let w, h, cols, drops, raf, last = 0;
    const chars = "アイウエオカキクケコサシスセソ0123456789ABCDEF<>/\\|";
    const resize = () => {
      w = canvas.width = innerWidth; h = canvas.height = innerHeight;
      cols = Math.floor(w / 18); drops = Array.from({length: cols}, () => Math.random() * -40);
    };
    resize(); addEventListener("resize", resize);
    const tick = t => {
      raf = requestAnimationFrame(tick);
      if (t - last < 55) return; last = t;
      ctx.fillStyle = "rgba(1,6,3,.16)"; ctx.fillRect(0, 0, w, h);
      ctx.font = "16px monospace";
      for (let i = 0; i < cols; i++) {
        ctx.fillStyle = Math.random() > .94 ? "#d8ffe6" : "#00e86f";
        ctx.fillText(chars[Math.floor(Math.random() * chars.length)], i * 18, drops[i] * 18);
        drops[i] = drops[i] * 18 > h && Math.random() > .975 ? 0 : drops[i] + 1;
      }
    };
    raf = requestAnimationFrame(tick);
    rainStop = () => { cancelAnimationFrame(raf); removeEventListener("resize", resize); };
  }
  function closeScan() {
    scanToken++;
    if (rainStop) rainStop(); rainStop = null;
    overlay.hidden = true; document.body.style.overflow = "";
  }
  function shell(url, inner) {
    overlay.innerHTML = `<canvas id="matrixRain"></canvas><div class="ms-vignette"></div>
      <div class="ms-inner">
        <div class="ms-head"><span>POKÉSCAN // MATRIX</span>
          <button type="button" class="ms-close" aria-label="Stäng skanningen">✕ STÄNG</button></div>
        <div class="ms-frame"><img src="${url}" alt="Skannat kort">
          <div class="ms-grid"></div><div class="ms-line"></div>
          <span class="ms-corner ms-c1"></span><span class="ms-corner ms-c2"></span>
          <span class="ms-corner ms-c3"></span><span class="ms-corner ms-c4"></span></div>
        <div class="ms-status">${inner}</div>
      </div>`;
    overlay.hidden = false; document.body.style.overflow = "hidden";
    overlay.querySelector(".ms-close").addEventListener("click", closeScan);
    startRain();
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !overlay.hidden) closeScan(); });

  let ocrPromise = null, indexPromise = null;
  function loadOcr() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!ocrPromise) ocrPromise = new Promise((resolve, reject) => {
      const urls = ["https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
        "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js"];
      const next = i => {
        if (i >= urls.length) { ocrPromise = null; reject(new Error("OCR kunde inte laddas (nät?)")); return; }
        const s = document.createElement("script"); s.src = urls[i];
        s.onload = () => window.Tesseract ? resolve(window.Tesseract) : next(i + 1);
        s.onerror = () => next(i + 1); document.head.appendChild(s);
      }; next(0);
    });
    return ocrPromise;
  }
  function loadIndex() {
    if (!indexPromise) indexPromise = fetch("data/manual_index.json", {cache: "no-store"})
      .then(r => r.ok ? r.json() : null).then(d => d && d.cards).catch(() => null);
    return indexPromise;
  }
  function prep(img, region, threshold) {
    const W = img.naturalWidth, H = img.naturalHeight;
    const r = {
      top: [0, 0, W, H * .18],
      topCenter: [W * .06, H * .02, W * .88, H * .20],
      topNarrow: [W * .10, H * .03, W * .80, H * .15],
      center: [W * .04, H * .01, W * .92, H * .98],
      num: [0, H * .84, W * .62, H * .16],
      numCenter: [W * .05, H * .80, W * .60, H * .20]
    }[region] || [0, 0, W, H];
    const scale = region ? Math.min(4, 1900 / Math.max(1, r[2])) : Math.min(2, 1600 / W);
    const c = document.createElement("canvas");
    c.width = Math.round(r[2] * scale); c.height = Math.round(r[3] * scale);
    const ctx = c.getContext("2d");
    ctx.filter = "grayscale(1) contrast(1.35) brightness(1.05)";
    ctx.drawImage(img, r[0], r[1], r[2], r[3], 0, 0, c.width, c.height);
    if (threshold) {
      const d = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) {
        const v = d.data[i] > 165 ? 255 : 0;
        d.data[i] = d.data[i+1] = d.data[i+2] = v;
      }
      ctx.putImageData(d, 0, 0);
    }
    return c;
  }
  function runSearch(q) {
    closeScan(); input.value = q;
    form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
    input.scrollIntoView({behavior: "smooth", block: "start"});
  }

  async function scan(blob) {
    const token = ++scanToken;
    const url = URL.createObjectURL(blob);
    shell(url, `<div class="ms-big">SKANNAR KORT…</div>
      <div class="ms-sub" id="scanStep">Initierar optisk igenkänning</div>
      <div class="ms-bar"><div class="ms-fill" id="scanFill"></div></div>
      <div class="ms-sub" id="scanProg">0 %</div>`);
    const step = t => { const e = overlay.querySelector("#scanStep"); if (e) e.textContent = t; };
    const prog = p => {
      const f = overlay.querySelector("#scanFill"), t = overlay.querySelector("#scanProg");
      if (f) f.style.width = Math.round(p * 100) + "%";
      if (t) t.textContent = Math.round(p * 100) + " %";
    };
    try {
      const [T, cards] = await Promise.all([loadOcr(), loadIndex()]);
      if (token !== scanToken) return;
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const passes = [
        ["topCenter", false, "Läser namnremsan"],
        ["topCenter", true, "Förstärker namnremsan"],
        ["topNarrow", true, "Zoomar på kortnamnet"],
        ["center", false, "Analyserar hela kortet"]];
      const texts = [];
      for (let i = 0; i < passes.length; i++) {
        if (token !== scanToken) return;
        step(passes[i][2]);
        const r = await T.recognize(prep(img, passes[i][0], passes[i][1]), "eng", {
          tessedit_pageseg_mode: "6",
          logger: m => { if (m.status === "recognizing text") prog((i + (m.progress || 0)) / 5); }});
        texts.push(r.data.text);
      }
      let parsed = parseOcr(texts.join("\n"));
      if (!parsed.number && !parsed.promo) {
        step("Läser kortnumret");
        for (const region of ["numCenter", "num"]) {
          const r = await T.recognize(prep(img, region, region === "numCenter"), "eng",
            {tessedit_pageseg_mode: "6"});
          const p2 = parseOcr(r.data.text); texts.push(r.data.text);
          if (p2.number || p2.promo) {
            parsed = {...parsed, number: p2.number, promo: p2.promo,
              query: [parsed.name, p2.number || p2.promo].filter(Boolean).join(" ")};
            break;
          }
        }
      }
      if (token !== scanToken) return;
      prog(1); step("Matchar mot kortindexet");
      parsed = correctOcr(parsed, cards);
      const confident = !!(parsed.query && (parsed.number || parsed.promo) &&
        (!parsed.ambiguous || parsed.name));
      shell(url, `
        <div class="ms-big">${esc(parsed.query || "INGEN SÄKER TRÄFF")}</div>
        <div class="ms-sub">${parsed.correctedFrom
          ? `OCR läste ”${esc(parsed.correctedFrom)}” — korrigerat via kortnumret till rätt kort.`
          : parsed.ambiguous ? `${parsed.ambiguous} kort har samma nummer — välj i söken.`
          : parsed.number || parsed.promo ? "Kort identifierat. Hämtar värde…"
          : "Hittade inget kortnummer — rätta nedan."}</div>
        ${parsed.candidates ? `<div class="ms-sub">Välj rätt kort:</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:10px">
          ${parsed.candidates.map((c, i) => `<button type="button" class="ms-close" data-cand="${i}">
            ${esc(c.name)} · ${esc(c.setName)}</button>`).join("")}</div>` : ""}
        <form id="scanFix"><input id="scanQuery" type="search" value="${esc(parsed.query)}"
          placeholder="Namn nummer, t.ex. Cobalion ex 64/86" autocomplete="off">
          <button class="ms-go" type="submit">SÖK VÄRDE</button></form>
        <details><summary>Text som lästes</summary><pre>${esc(texts.join("\n---\n"))}</pre></details>`);
      overlay.querySelector("#scanFix").addEventListener("submit", e => {
        e.preventDefault();
        const q = overlay.querySelector("#scanQuery").value.trim();
        if (q) runSearch(q);
      });
      overlay.querySelectorAll("[data-cand]").forEach(b => b.addEventListener("click", () => {
        const c = parsed.candidates[+b.dataset.cand];
        runSearch(`${c.name} ${parsed.number || parsed.promo}`);
      }));
      if (confident && !parsed.candidates) setTimeout(() => { if (token === scanToken) runSearch(parsed.query); }, 1300);
    } catch (err) {
      if (token !== scanToken) return;
      shell(url, `<div class="ms-big">SKANNING MISSLYCKADES</div>
        <div class="ms-sub">${esc(err.message || err)}<br>
        Skriv namn + nummer nedan, t.ex. Cobalion ex 64/86.</div>
        ${parsed.candidates ? `<div class="ms-sub">Välj rätt kort:</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:10px">
          ${parsed.candidates.map((c, i) => `<button type="button" class="ms-close" data-cand="${i}">
            ${esc(c.name)} · ${esc(c.setName)}</button>`).join("")}</div>` : ""}
        <form id="scanFix"><input id="scanQuery" type="search" placeholder="Namn nummer" autocomplete="off">
        <button class="ms-go" type="submit">SÖK VÄRDE</button></form>`);
      overlay.querySelector("#scanFix").addEventListener("submit", e => {
        e.preventDefault();
        const q = overlay.querySelector("#scanQuery").value.trim();
        if (q) runSearch(q);
      });
    }
  }
  btn.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const f = file.files && file.files[0]; file.value = "";
    if (f) scan(f);
  });
})();
