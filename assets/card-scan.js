// Bildskanning (Robin 2026-12-19): helskärm med laseranimation
// (Matrix/silhuetter borttagna på Robins önskemål, lasern kvar).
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

  // Detektera kortets position i fotot (Robin 2026-12-19: animationen
  // ska träffa rätt på bilden). Bakgrundsfärgen tas från hörnen,
  // pixlar som avviker från den (eller är starkt mättade) är "kort",
  // och rad-/kolumnprojektioner med gap-överbryggning ger rektangeln.
  // Iterativt: projektionerna räknas om inom hittad rektangel.
  // Returnerar {x,y,w,h} i andelar av bilden, eller null om osäkert.
  function detectCardRect(data, w, h) {
    if (!data || w < 20 || h < 20) return null;
    const px = (x, y) => { const i = (y * w + x) * 4;
      return [data[i] / 255, data[i+1] / 255, data[i+2] / 255]; };
    const patch = Math.max(4, Math.floor(w / 12));
    const corners = [];
    for (const [cx, cy] of [[0,0],[w-patch,0],[0,h-patch],[w-patch,h-patch]])
      for (let y = cy; y < cy + patch; y += 2)
        for (let x = cx; x < cx + patch; x += 2) corners.push(px(x, y));
    const bg = [0,1,2].map(c => corners.map(v => v[c]).sort((a,b) => a-b)[corners.length >> 1]);
    let m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      const dist = Math.hypot(r-bg[0], g-bg[1], b-bg[2]) / Math.sqrt(3);
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      m[y*w+x] = (dist > .16 || (sat > .35 && dist > .08)) ? 1 : 0;
    }
    for (let pass = 0; pass < 2; pass++) {
      const q = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w-1, Math.max(0, x+dx)), yy = Math.min(h-1, Math.max(0, y+dy));
          sum += m[yy*w+xx];
        }
        q[y*w+x] = sum / 9;
      }
      m = q;
    }
    const span = score => {
      let peak = 0, at = 0;
      score.forEach((v, i) => { if (v > peak) { peak = v; at = i; } });
      const thr = Math.max(.14, peak * .30), gap = Math.max(2, Math.round(score.length * .035));
      let lo = at, g = 0;
      while (lo > 0) { if (score[lo-1] > thr) { lo--; g = 0; }
        else if (g < gap) { lo--; g++; } else break; }
      lo += g;
      let hi = at; g = 0;
      while (hi < score.length - 1) { if (score[hi+1] > thr) { hi++; g = 0; }
        else if (g < gap) { hi++; g++; } else break; }
      hi -= g;
      return [lo, hi, peak];
    };
    const colScore = (y0, y1) => { const s = new Float32Array(w);
      for (let x = 0; x < w; x++) { let t = 0;
        for (let y = y0; y <= y1; y++) t += m[y*w+x];
        s[x] = t / (y1 - y0 + 1); } return s; };
    const rowScore = (x0, x1) => { const s = new Float32Array(h);
      for (let y = 0; y < h; y++) { let t = 0;
        for (let x = x0; x <= x1; x++) t += m[y*w+x];
        s[y] = t / (x1 - x0 + 1); } return s; };
    let [x0, x1, cp] = span(colScore(0, h - 1));
    let [y0, y1, rp] = span(rowScore(0, w - 1));
    for (let i = 0; i < 4; i++) {
      [x0, x1, cp] = span(colScore(y0, y1));
      [y0, y1, rp] = span(rowScore(x0, x1));
    }
    // Kort är 63x88 mm: rätta dimensionen som sannolikt missats
    // (silvriga namnbandsraden försvinner mot ljus bakgrund).
    let cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    if (cw / ch > .78) {
      let need = Math.round(cw / .716) - ch;
      const up = Math.min(need, y0); y0 -= up; need -= up;
      y1 = Math.min(h - 1, y1 + need);
    } else if (cw / ch < .65) {
      let need = Math.round(ch * .716) - cw;
      const left = Math.min(need >> 1, x0); x0 -= left; need -= left;
      x1 = Math.min(w - 1, x1 + need);
    }
    cw = x1 - x0 + 1; ch = y1 - y0 + 1;
    const rect = {x: x0 / w, y: y0 / h, w: cw / w, h: ch / h};
    const ratio = cw / ch;
    if (cp < .25 || rp < .25 || rect.w < .22 || rect.h < .22 ||
        ratio < .48 || ratio > .98) return null;
    return rect;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {parseOcr, correctOcr, detectCardRect};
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
  #matrixScan .ms-vignette{position:absolute;inset:0;pointer-events:none;
    background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,.55) 100%)}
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
  #matrixScan .ms-frame img{display:block;width:100%;height:100%;object-fit:cover;
    filter:saturate(1.08) contrast(1.05)}
  #matrixScan .ms-corner{position:absolute;width:34px;height:34px;border-color:#7dd4ff;border-style:solid;z-index:3}
  #matrixScan .ms-c1{top:6px;left:6px;border-width:3px 0 0 3px}
  #matrixScan .ms-c2{top:6px;right:6px;border-width:3px 3px 0 0}
  #matrixScan .ms-c3{bottom:6px;left:6px;border-width:0 0 3px 3px}
  #matrixScan .ms-c4{bottom:6px;right:6px;border-width:0 3px 3px 0}
  #matrixScan .ms-line{position:absolute;left:0;right:0;height:3px;z-index:2;pointer-events:none;
    background:#bae6ff;box-shadow:0 0 18px 5px rgba(0,190,255,.85);animation:msSweep 1.7s ease-in-out infinite alternate}
  @keyframes msSweep{from{top:2%}to{top:97%}}
  /* Skanningsanimation (Robin 2026-12-19): flera linjer upp/ner +
     höger/vänster bara över kortrutan, sedan laser mot namn,
     kortnummer och symboler, avslut med blå silhuett runt allt. */
  #matrixScan .ms-cardbox{position:absolute;left:0;top:0;width:100%;height:100%;z-index:2;pointer-events:none;
    transition:left .45s ease,top .45s ease,width .45s ease,height .45s ease}
  #matrixScan .ms-hline,#matrixScan .ms-vline{position:absolute;pointer-events:none;opacity:0;
    background:#bae6ff;box-shadow:0 0 16px 4px rgba(0,190,255,.8)}
  #matrixScan .ms-hline{left:0;right:0;height:2px}
  #matrixScan .ms-vline{top:0;bottom:0;width:2px}
  #matrixScan .ms-frame[data-phase="sweep"] .ms-hline{opacity:1;animation:msSweepY 1.5s ease-in-out infinite alternate}
  #matrixScan .ms-frame[data-phase="sweep"] .ms-vline{opacity:.85;animation:msSweepX 1.9s ease-in-out infinite alternate}
  #matrixScan .ms-h2{animation-delay:-.5s!important}#matrixScan .ms-h3{animation-delay:-1s!important}
  #matrixScan .ms-v2{animation-delay:-.65s!important}#matrixScan .ms-v3{animation-delay:-1.3s!important}
  @keyframes msSweepY{from{top:1%}to{top:98%}}
  @keyframes msSweepX{from{left:1%}to{left:98%}}
  #matrixScan .ms-target{position:absolute;z-index:3;pointer-events:none;opacity:0;overflow:hidden;
    border:1.5px solid rgba(125,212,255,.25);border-radius:4px;transition:opacity .3s,border-color .3s,box-shadow .3s}
  #matrixScan .ms-target .ms-laser{position:absolute;left:0;right:0;height:2px;top:0;
    background:#eaf6ff;box-shadow:0 0 14px 4px rgba(0,190,255,.95)}
  #matrixScan .ms-target .ms-tag{position:absolute;top:-1px;left:4px;font-size:8px;letter-spacing:.18em;
    color:#b6e3ff;text-shadow:0 0 8px #00aaff}
  #matrixScan .ms-t-name{left:3%;top:2.5%;width:94%;height:8.5%}
  #matrixScan .ms-t-number{left:13%;bottom:1.2%;width:32%;height:6.8%}
  #matrixScan .ms-t-symbol{left:1.5%;bottom:.6%;width:97%;height:8%}
  #matrixScan .ms-frame[data-phase="name"] .ms-t-name,
  #matrixScan .ms-frame[data-phase="number"] .ms-t-number,
  #matrixScan .ms-frame[data-phase="symbol"] .ms-t-symbol{opacity:1;border-color:#7dd4ff;
    box-shadow:0 0 18px rgba(0,190,255,.75),inset 0 0 18px rgba(0,190,255,.35)}
  #matrixScan .ms-frame[data-phase="name"] .ms-t-name .ms-laser,
  #matrixScan .ms-frame[data-phase="number"] .ms-t-number .ms-laser,
  #matrixScan .ms-frame[data-phase="symbol"] .ms-t-symbol .ms-laser{animation:msLaser .85s ease-in-out infinite alternate}
  @keyframes msLaser{from{top:4%}to{top:92%}}
  #matrixScan .ms-frame[data-phase="name"] .ms-hline,
  #matrixScan .ms-frame[data-phase="number"] .ms-hline,
  #matrixScan .ms-frame[data-phase="symbol"] .ms-hline{opacity:.35;animation:msSweepY 2.6s ease-in-out infinite alternate}
  /* Avslut: blå silhuett ritas runt kort + namn + nummer + symboler */
  #matrixScan .ms-outline{position:absolute;z-index:3;pointer-events:none;opacity:0;border-radius:8px;
    border:2.5px solid #4dc3ff;box-shadow:0 0 22px rgba(0,190,255,.9),inset 0 0 22px rgba(0,190,255,.35)}
  #matrixScan .ms-o-card{inset:-1.5%}
  #matrixScan .ms-o-name{left:3%;top:2.5%;width:94%;height:8.5%;border-radius:4px}
  #matrixScan .ms-o-number{left:13%;bottom:1.2%;width:32%;height:6.8%;border-radius:4px}
  #matrixScan .ms-o-symbol{left:1.5%;bottom:.6%;width:97%;height:8%;border-radius:4px}
  #matrixScan .ms-frame[data-phase="finale"] .ms-outline{animation:msTrace 1.1s ease-out forwards}
  #matrixScan .ms-frame[data-phase="finale"] .ms-o-name{animation-delay:.25s}
  #matrixScan .ms-frame[data-phase="finale"] .ms-o-number{animation-delay:.5s}
  #matrixScan .ms-frame[data-phase="finale"] .ms-o-symbol{animation-delay:.7s}
  #matrixScan .ms-frame[data-phase="finale"] .ms-target{opacity:.55;border-color:rgba(125,212,255,.6)}
  @keyframes msTrace{0%{opacity:0;clip-path:inset(0 100% 100% 0)}
    55%{opacity:1;clip-path:inset(0 0 55% 0)}100%{opacity:1;clip-path:inset(0 0 0 0)}}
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
  @media (prefers-reduced-motion:reduce){#matrixScan .ms-line,#matrixScan .ms-hline,
    #matrixScan .ms-vline,#matrixScan .ms-laser{animation:none!important}
    #matrixScan .ms-frame[data-phase="finale"] .ms-outline{animation:none;opacity:1}}`;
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
  let scanToken = 0, cardRect = null;
  function placeCardbox() {
    const box = overlay.querySelector(".ms-cardbox");
    if (!box || !cardRect) return;
    box.style.left = (cardRect.x * 100) + "%";
    box.style.top = (cardRect.y * 100) + "%";
    box.style.width = (cardRect.w * 100) + "%";
    box.style.height = (cardRect.h * 100) + "%";
  }

  function closeScan() {
    scanToken++;
    overlay.hidden = true; document.body.style.overflow = "";
  }
  function setPhase(phase) {
    const f = overlay.querySelector(".ms-frame");
    if (f) f.dataset.phase = phase;
  }
  function shell(url, inner, phase) {
    overlay.innerHTML = `<div class="ms-vignette"></div>
      <div class="ms-inner">
        <div class="ms-head"><span>SKANNA KORT</span>
          <button type="button" class="ms-close" aria-label="Stäng skanningen">✕ STÄNG</button></div>
        <div class="ms-frame" data-phase="${phase || "sweep"}"><img src="${url}" alt="Skannat kort">
          <div class="ms-grid"></div>
          <div class="ms-cardbox">
            <div class="ms-hline ms-h1"></div><div class="ms-hline ms-h2"></div><div class="ms-hline ms-h3"></div>
            <div class="ms-vline ms-v1"></div><div class="ms-vline ms-v2"></div><div class="ms-vline ms-v3"></div>
            <div class="ms-target ms-t-name"><span class="ms-tag">NAMN</span><div class="ms-laser"></div></div>
            <div class="ms-target ms-t-number"><span class="ms-tag">NUMMER</span><div class="ms-laser"></div></div>
            <div class="ms-target ms-t-symbol"><span class="ms-tag">SYMBOL</span><div class="ms-laser"></div></div>
            <div class="ms-outline ms-o-card"></div>
            <div class="ms-outline ms-o-name"></div>
            <div class="ms-outline ms-o-number"></div>
            <div class="ms-outline ms-o-symbol"></div>
          </div>
          <span class="ms-corner ms-c1"></span><span class="ms-corner ms-c2"></span>
          <span class="ms-corner ms-c3"></span><span class="ms-corner ms-c4"></span></div>
        <div class="ms-status">${inner}</div>
      </div>`;
    overlay.hidden = false; document.body.style.overflow = "hidden";
    overlay.querySelector(".ms-close").addEventListener("click", closeScan);
    const frame = overlay.querySelector(".ms-frame"), im = frame.querySelector("img");
    const fit = () => {
      if (!im.naturalWidth) return;
      const ar = im.naturalWidth / im.naturalHeight;
      frame.style.aspectRatio = String(ar);
      frame.style.width = `min(380px,80vw,${(54 * ar).toFixed(1)}vh)`;
      if (cardRect) placeCardbox();
    };
    if (im.complete) fit(); else im.addEventListener("load", fit);
    if (cardRect) placeCardbox();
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
    const R = cardRect || {x: .13, y: .09, w: .64, h: .82};
    const rel = (fx, fy, fw, fh) => [R.x + fx * R.w, R.y + fy * R.h, fw * R.w, fh * R.h];
    const fr = {
      center: rel(-.06, -.03, 1.12, 1.06),
      mid: rel(-.02, -.01, 1.04, 1.02),
      tight: rel(.02, .01, .96, .98),
      nameBand: rel(-.04, -.04, 1.08, .30),
      numBand: rel(-.04, .62, 1.0, .42)
    }[region] || [0, 0, 1, 1];
    fr[0] = Math.max(0, fr[0]); fr[1] = Math.max(0, fr[1]);
    fr[2] = Math.min(1 - fr[0], fr[2]); fr[3] = Math.min(1 - fr[1], fr[3]);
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
    const token = ++scanToken; cardRect = null;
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
      cardRect = null;
      try {
        const dw = 192, dh = Math.max(1, Math.round(img.naturalHeight * dw / img.naturalWidth));
        const dc = document.createElement("canvas"); dc.width = dw; dc.height = dh;
        const dctx = dc.getContext("2d", {willReadFrequently: true});
        dctx.drawImage(img, 0, 0, dw, dh);
        cardRect = detectCardRect(dctx.getImageData(0, 0, dw, dh).data, dw, dh);
      } catch (e) { cardRect = null; }
      if (cardRect) { placeCardbox(); step("Kort hittat — låser laser på kortet"); }
      const passes = [
        ["mid", false, "Skannar kortrutan", "sweep"],
        ["tight", false, "Zoomar in på kortet", "sweep"],
        ["nameBand", true, "Laser mot namnet", "name"],
        ["center", false, "Laser mot symbolerna", "symbol"]];
      const texts = [];
      for (let i = 0; i < passes.length; i++) {
        if (token !== scanToken) return;
        step(passes[i][2]); setPhase(passes[i][3]);
        const r = await T.recognize(prep(img, passes[i][0], passes[i][1]), "eng", {
          tessedit_pageseg_mode: "6",
          logger: m => { if (m.status === "recognizing text") prog((i + (m.progress || 0)) / 5); }});
        texts.push(r.data.text);
      }
      let parsed = parseOcr(texts.join("\n"));
      setPhase("number"); step("Laser mot kortnumret");
      if (!parsed.number && !parsed.promo) {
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
      prog(1); step("Matchar mot kortindexet"); setPhase("finale");
      await new Promise(r => setTimeout(r, 1150));
      if (token !== scanToken) return;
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
        <details><summary>Text som lästes</summary><pre>${esc(texts.join("\n---\n"))}</pre></details>`, "finale");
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
