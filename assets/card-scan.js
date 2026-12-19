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

  const SET_CODES = {SVI:"Scarlet & Violet",PAL:"Paldea Evolved",OBF:"Obsidian Flames",
    MEW:"151",PAR:"Paradox Rift",PAF:"Paldean Fates",TEF:"Temporal Forces",
    TWM:"Twilight Masquerade",SFA:"Shrouded Fable",SCR:"Stellar Crown",
    SSP:"Surging Sparks",PRE:"Prismatic Evolutions",JTG:"Journey Together",
    DRI:"Destined Rivals",BLK:"Black Bolt",WHT:"White Flare",MEG:"Mega Evolution",
    PFL:"Phantasmal Flames",ASC:"Ascended Heroes",CRI:"Chaos Rising"};
  function parseOcr(text) {
    const raw = String(text || "");
    const lines = raw.split(/\n+/).map(cleanLine).filter(Boolean);
    // Alla bråkkandidater, inte första: matt-/bakgrundsbrus ger
    // falska bråk före kortnumret (064/086). correctOcr väljer
    // den som finns i kortindexet och matchar namnet.
    const fractions = [];
    lines.forEach((line, li) => {
      for (const m of line.matchAll(/\b(0*\d{1,3})\s*\/\s*(0*\d{1,3})\b/g)) {
        const n = +m[1], d = +m[2];
        if (!n || !d || d < 5 || n > d * 3) continue;
        const prev = fractions.find(f => f.n === n && f.d === d);
        if (prev) { prev.count++; prev.padded = prev.padded || m[1].length === 3; }
        else fractions.push({n, d, count: 1, padded: m[1].length === 3, line: li});
      }
    });
    fractions.sort((a, b) => (b.padded - a.padded) || (b.count - a.count));
    const number = fractions.length ? `${fractions[0].n}/${fractions[0].d}` : null;
    let promo = null;
    const pm = raw.match(/\b(SVP|SWSH|SM|XY|BW|DP|HGSS|MEP|POP)\s*-?\s*0*(\d{1,3})\b/i);
    if (pm) promo = `${pm[1].toUpperCase()} ${+pm[2]}`;
    // Symboler/stämplar på kortet: 1st edition-stämpel, PROMO,
    // setkod tryckt vid numret (t.ex. "CRI EN" på Cobalion).
    const symbols = [];
    let variant = null;
    if (/\b(1st|first)\s*edition\b|\bedition\s*1\b/i.test(raw)) {
      variant = "1st edition"; symbols.push("1st edition-stämpel");
    }
    if (/\bpromo\b/i.test(raw) || promo) symbols.push("promo");
    let setCode = null;
    const sc = raw.match(/\b([A-Z]{3})\s*(?:EN|ENG)\b/) ||
      lines.filter(l => /\d+\s*\/\s*\d+/.test(l)).join(" ").match(/\b([A-Z]{3})\b/);
    if (sc && SET_CODES[sc[1]]) { setCode = sc[1]; symbols.push(`set ${sc[1]} (${SET_CODES[sc[1]]})`); }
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
    return {name, number, fractions, promo, variant, setCode, symbols,
      query: [name, number || promo, variant].filter(Boolean).join(" ").trim(), lines};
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
    // Namnet läses ofta splittrat ("Cob li alion"): jämför även
    // sammanslagna grannord mot kortnamnet.
    const tokens = [];
    for (const line of [parsed.name || "", ...(parsed.lines || [])]) {
      const words = norm(line).split(" ").filter(w => /^[a-z]{2,}$/.test(w));
      words.forEach((w, i) => {
        tokens.push(w);
        if (words[i + 1]) tokens.push(w + words[i + 1]);
        if (words[i + 1] && words[i + 2]) tokens.push(w + words[i + 1] + words[i + 2]);
      });
    }
    const rank = list => list.map(e => {
      const base = e.name.replace(/\s+(ex|EX|GX|V|VMAX|VSTAR)$/i, "");
      let s = Math.max(sim(parsed.name || "", e.name), sim(parsed.name || "", base));
      for (const tok of tokens)
        if (tok.length >= 4) s = Math.max(s, sim(tok, base) * .99);
      if (norm(ocrText).replace(/ /g, "").includes(norm(base).replace(/ /g, "")))
        s = Math.max(s, .99);
      if (parsed.setCode && SET_CODES[parsed.setCode] &&
          norm(e.setName).includes(norm(SET_CODES[parsed.setCode]))) s = Math.max(s, .97);
      return {...e, score: s};
    }).sort((a, b) => b.score - a.score);
    // Välj rätt bråk bland kandidaterna: finns i indexet + namn-
    // /setmatchning + nollutfyllt (064/086) vinner över brusbråk.
    if (parsed.fractions && parsed.fractions.length > 1) {
      let bestF = null;
      for (const f of parsed.fractions) {
        const p = entries.filter(e => {
          const m = e.label.match(/^0*(\d+)\s*\/\s*0*(\d+)$/);
          return m && +m[1] === f.n && +m[2] === f.d;
        });
        const nameScore = p.length ? rank(p)[0].score : 0;
        const score = (p.length ? 10 : 0) + nameScore * 6 +
          (f.padded ? 2 : 0) + Math.min(f.count, 3);
        if (!bestF || score > bestF.score) bestF = {...f, score};
      }
      parsed = {...parsed, number: `${bestF.n}/${bestF.d}`};
      pool = entries.filter(e => {
        const m = e.label.match(/^0*(\d+)\s*\/\s*0*(\d+)$/);
        return m && +m[1] === bestF.n && +m[2] === bestF.d;
      });
    }
    if (pool.length === 1) {
      const e = pool[0];
      return {...parsed, name: e.name, correctedFrom: parsed.name !== e.name ? parsed.name : null,
        matchedCard: e, query: [e.name, parsed.number || parsed.promo, parsed.variant].filter(Boolean).join(" ")};
    }
    if (pool.length > 1) {
      const r = rank(pool);
      if (r[0].score >= .68 && r[0].score - r[1].score >= .08) {
        const e = r[0];
        return {...parsed, name: e.name, correctedFrom: parsed.name !== e.name ? parsed.name : null,
          matchedCard: e, query: [e.name, parsed.number || parsed.promo, parsed.variant].filter(Boolean).join(" ")};
      }
      const topName = r[0].score >= .68 ? r[0].name : null;
      return {...parsed, name: topName, ambiguous: pool.length,
        candidates: r.slice(0, 6),
        query: [topName, parsed.number || parsed.promo, parsed.variant].filter(Boolean).join(" ")};
    }
    // Inget nummer: fuzzy mot unika kortnamn, bara vid tydlig träff.
    if (parsed.name && norm(parsed.name).replace(/ /g, "").length >= 4) {
      const uniq = [...new Map(entries.map(e => [norm(e.name), e])).values()];
      const r = rank(uniq);
      if (r[0] && r[0].score >= .82 && r[0].score - (r[1]?.score || 0) >= .07)
        return {...parsed, name: r[0].name,
          correctedFrom: parsed.name !== r[0].name ? parsed.name : null,
          matchedCard: r[0], query: [r[0].name, parsed.variant].filter(Boolean).join(" ")};
    }
    // Inget säkert: sök aldrig på enstaka bokstav/brusnamn.
    if (parsed.name && norm(parsed.name).replace(/ /g, "").length < 4)
      return {...parsed, name: null, query: [parsed.number || parsed.promo, parsed.variant].filter(Boolean).join(" ")};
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
  #matrixScan{position:fixed;inset:0;z-index:9999;background:#01030a;color:#b6e3ff;
    font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden}
  #matrixScan[hidden]{display:none}
  #matrixRain{position:absolute;inset:0;width:100%;height:100%;opacity:.32}
  #matrixScan .ms-silhouettes{position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;opacity:.9;filter:drop-shadow(0 0 18px rgba(0,170,255,.55))}
  #matrixScan .ms-sil{fill:url(#msCode);stroke:#4dc3ff;stroke-width:2.2;stroke-linejoin:round}
  #matrixScan .ms-sil-name{fill:rgba(125,212,255,.75);font:700 17px ui-monospace,monospace;letter-spacing:5px}
  #matrixScan .ms-vignette{position:absolute;inset:0;pointer-events:none;
    background:radial-gradient(ellipse at center,transparent 35%,rgba(0,0,0,.82) 100%),
    repeating-linear-gradient(0deg,rgba(0,190,255,.035) 0 1px,transparent 1px 4px)}
  #matrixScan .ms-inner{position:relative;z-index:2;height:100%;display:flex;flex-direction:column;
    align-items:center;padding:max(18px,env(safe-area-inset-top)) 18px max(18px,env(safe-area-inset-bottom));
    box-sizing:border-box;overflow-y:auto}
  #matrixScan .ms-head{width:min(680px,100%);display:flex;justify-content:space-between;align-items:center;
    letter-spacing:.22em;font-size:12px;color:#4dc3ff;text-shadow:0 0 12px #00aaff}
  #matrixScan .ms-close{background:rgba(0,20,55,.7);color:#b6e3ff;border:1px solid #00aaff;
    border-radius:8px;padding:10px 14px;font:inherit;cursor:pointer;box-shadow:0 0 16px rgba(0,170,255,.35)}
  #matrixScan .ms-frame{position:relative;z-index:2;margin:auto;width:min(380px,80vw);max-height:54vh;
    border:1px solid rgba(0,190,255,.65);box-shadow:0 0 0 1px rgba(0,190,255,.15),0 0 42px rgba(0,170,255,.45),
    inset 0 0 32px rgba(0,170,255,.18);background:rgba(0,10,30,.55);overflow:hidden}
  #matrixScan .ms-frame img{display:block;width:100%;max-height:54vh;object-fit:contain;
    filter:saturate(1.08) contrast(1.05)}
  #matrixScan .ms-corner{position:absolute;width:34px;height:34px;border-color:#7dd4ff;border-style:solid;z-index:3}
  #matrixScan .ms-c1{top:6px;left:6px;border-width:3px 0 0 3px}
  #matrixScan .ms-c2{top:6px;right:6px;border-width:3px 3px 0 0}
  #matrixScan .ms-c3{bottom:6px;left:6px;border-width:0 0 3px 3px}
  #matrixScan .ms-c4{bottom:6px;right:6px;border-width:0 3px 3px 0}
  #matrixScan .ms-line{position:absolute;left:0;right:0;height:3px;z-index:2;pointer-events:none;
    background:#bae6ff;box-shadow:0 0 18px 5px rgba(0,190,255,.85);animation:msSweep 1.7s ease-in-out infinite alternate}
  @keyframes msSweep{from{top:2%}to{top:97%}}
  #matrixScan .ms-grid{position:absolute;inset:0;z-index:1;pointer-events:none;
    background:linear-gradient(rgba(0,190,255,.13) 1px,transparent 1px),
    linear-gradient(90deg,rgba(0,190,255,.13) 1px,transparent 1px);background-size:44px 44px}
  #matrixScan .ms-status{width:min(680px,100%);text-align:center;margin-top:18px}
  #matrixScan .ms-big{font-size:clamp(22px,6vw,38px);font-weight:800;letter-spacing:.08em;
    color:#eaf6ff;text-shadow:0 0 18px #00aaff}
  #matrixScan .ms-sub{color:#7dd4ff;margin-top:8px;font-size:14px;line-height:1.5}
  #matrixScan .ms-bar{height:8px;border:1px solid #00aaff;margin:16px auto 0;max-width:520px;
    background:rgba(0,170,255,.08);box-shadow:0 0 14px rgba(0,170,255,.35)}
  #matrixScan .ms-fill{height:100%;width:0;background:#00aaff;box-shadow:0 0 16px #00aaff;transition:width .25s}
  #matrixScan form{display:flex;gap:8px;width:min(620px,100%);margin:18px auto 0}
  #matrixScan input{flex:1;min-width:0;background:rgba(0,12,35,.9);color:#eaf6ff;
    border:1px solid #00aaff;border-radius:10px;padding:13px 14px;font:inherit;font-size:16px}
  #matrixScan .ms-go{background:#00aaff;color:#020a18;border:0;border-radius:10px;
    padding:13px 18px;font:inherit;font-weight:900;cursor:pointer;box-shadow:0 0 22px rgba(0,170,255,.65)}
  #matrixScan details{width:min(620px,100%);margin:14px auto 0;color:#7dd4ff}
  #matrixScan pre{white-space:pre-wrap;text-align:left;font-size:12px}
  #matrixScan .ms-poke{position:absolute;bottom:8px;z-index:0;margin:0;pointer-events:none;
    font-size:7px;line-height:1.15;letter-spacing:1px;color:rgba(0,190,255,.34);
    text-shadow:0 0 8px rgba(0,170,255,.8);white-space:pre}
  #matrixScan .ms-pika{left:10px}
  #matrixScan .ms-zard{right:10px;text-align:right}
  @media (max-width:560px){#matrixScan .ms-poke{font-size:5px;opacity:.75}}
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
  const PIKA = [
    "  /\\  /\\      P I K A C H U",
    " /  \\/  \\    ⚡ 0 2 5 ⚡",
    "|  o  o  |   /\\___/\\",
    " \\  __  /   ( o   o )",
    "  \\____/     \\  w  /",
    "   |  |   ⚡   \\___/  ⚡",
    "  _|  |_      | | |",
    " (___|___)   _| | |_"].join("\\n");
  const ZARD = [
    "C H A R I Z A R D  /\\",
    "   0 0 6  *     /  \\___",
    "      /\\___/\\   /  /\\   \\",
    "     ( o   o ) /  /  \\___\\",
    "      \\  ~  / /  /",
    "   ___/     \\/  /  *",
    "  /  /\\_____/  /",
    "  \\_/  \\_____/"].join("\\n");
  let scanToken = 0, rainStop = null;

  function startRain() {
    const canvas = overlay.querySelector("#matrixRain");
    if (!canvas || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    let w, h, cols, drops, raf, last = 0;
    const chars = "PIKACHUCHARIZARD⚡アイウエオカキクケコ0123456789<>/\\|";
    const resize = () => {
      w = canvas.width = innerWidth; h = canvas.height = innerHeight;
      cols = Math.floor(w / 18); drops = Array.from({length: cols}, () => Math.random() * -40);
    };
    resize(); addEventListener("resize", resize);
    const tick = t => {
      raf = requestAnimationFrame(tick);
      if (t - last < 55) return; last = t;
      ctx.fillStyle = "rgba(1,3,10,.16)"; ctx.fillRect(0, 0, w, h);
      ctx.font = "16px monospace";
      for (let i = 0; i < cols; i++) {
        ctx.fillStyle = Math.random() > .94 ? "#d8f0ff" : "#0099ff";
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
    overlay.innerHTML = `<canvas id="matrixRain"></canvas>
      <svg class="ms-silhouettes" viewBox="0 0 500 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><pattern id="msCode" width="40" height="18" patternUnits="userSpaceOnUse">
          <rect width="40" height="18" fill="rgba(0,90,200,.38)"/>
          <text x="1" y="8" fill="rgba(160,225,255,.95)" font-family="monospace" font-size="7">01⚡&lt;/&gt;</text>
          <text x="4" y="16" fill="rgba(125,212,255,.8)" font-family="monospace" font-size="6">PIKA·025</text>
        </pattern></defs>
        <g transform="translate(-62,105) scale(1.35)">
          <path class="ms-sil" d="M28 8 L58 54 Q72 40 90 44 L108 6 L114 52 Q136 64 132 90 L168 68 L152 96 L182 88 L156 116 L184 120 L138 140 Q132 168 104 174 L100 194 L80 194 L76 176 Q48 170 40 142 L20 168 L12 150 L36 118 Q24 92 40 70 Z"/>
          <text class="ms-sil-name" x="38" y="212">PIKACHU</text></g>
        <g transform="translate(312,80) scale(1.25)">
          <path class="ms-sil" d="M42 38 L70 24 L82 42 L96 28 L100 56 Q142 12 188 24 L160 60 L192 58 L154 88 L180 96 L134 112 Q142 146 118 166 L126 194 L104 194 L96 168 Q68 160 60 130 L30 158 L46 116 Q28 94 48 72 L28 54 L52 58 Z"/>
          <path class="ms-sil" d="M18 158 Q2 178 18 196 Q38 184 34 162 Q28 176 18 158Z"/>
          <text class="ms-sil-name" x="34" y="216">CHARIZARD</text></g>
        <g transform="translate(138,635) scale(1.25)" opacity=".82">
          <path class="ms-sil" d="M55 72 L40 38 L74 58 Q80 24 105 16 Q130 24 136 58 L170 38 L155 72 Q182 86 184 118 Q184 146 162 152 L166 182 L142 182 L134 158 L76 158 L68 182 L44 182 L48 150 Q26 140 28 112 Q30 84 55 72Z"/>
          <text class="ms-sil-name" x="28" y="204">BULBASAUR</text></g>
      </svg><div class="ms-vignette"></div>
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
    // Kortet fyller sällan hela fotot (Robins Cobalion ~60 % av
    // bredden på matta): beskär mitten i flera zoomnivåer i
    // stället för att anta namnremsa överst i bilden.
    const fr = {
      center: [.04, .01, .92, .98],
      mid: [.11, .09, .78, .82],
      tight: [.19, .17, .62, .66],
      nameBand: [.05, .10, .90, .38],
      numBand: [0, .48, .85, .50]
    }[region] || [0, 0, 1, 1];
    const r = [W * fr[0], H * fr[1], W * fr[2], H * fr[3]];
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
        ["mid", false, "Analyserar kortet"],
        ["tight", false, "Zoomar in på kortet"],
        ["nameBand", true, "Läser namnremsan"],
        ["center", false, "Analyserar hela bilden"]];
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
        for (const region of ["numBand", "tight"]) {
          const r = await T.recognize(prep(img, region, region === "numBand"), "eng",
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
          : "Hittade inget kortnummer — rätta nedan."}
          ${parsed.symbols && parsed.symbols.length
            ? `<br>Symboler: ${esc(parsed.symbols.join(" · "))}` : ""}</div>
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
