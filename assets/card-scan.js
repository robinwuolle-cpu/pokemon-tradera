// Bildskanning (Robin 2026-12-19, förslag 19): fota eller ladda
// upp ett kort, läs namn + kortnummer med OCR i webbläsaren
// (Tesseract.js, laddas först vid första skanningen) och kör
// samma kortsök som sökfältet — värde (snitt CM+PC+sålda),
// Cardmarket/PriceCharting/sålda-rader och annonser. Bilden
// lämnar aldrig enheten. OCR kan läsa fel: den lästa texten och
// sökfrågan visas redigerbara så Robin kan rätta med ett tryck,
// och söken gissar aldrig — flera kandidater väljs som vanligt.
(() => {
  "use strict";

  // ---------- Tolka OCR-text ----------
  const STOP = new Set(("pokemon pokémon basic easic stage evolves from hp weaknes weakness resistance retreat " +
    "illus illustrator the and for with your you this that card cards attack damage energy " +
    "trainer supporter item stadium tool special rule prize cards deck hand discard shuffle " +
    "put into play active bench opponent turn during when once ability").split(" "));
  const cleanLine = s => String(s || "").replace(/[|\\_~^`<>[\]{}]/g, " ")
    .replace(/\s+/g, " ").trim();

  function parseOcr(text) {
    const raw = String(text || "");
    const lines = raw.split(/\n+/).map(cleanLine).filter(Boolean);
    // Kortnummer: 214/167, 6/12, även med mellanslag runt snedstrecket.
    let number = null;
    const frac = raw.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/);
    if (frac) number = `${+frac[1]}/${+frac[2]}`;
    // Promo-kod: SVP 85, SWSH123, SM211, XY67, BW51, MEP 12 ...
    let promo = null;
    const pm = raw.match(/\b(SVP|SWSH|SM|XY|BW|DP|HGSS|MEP|POP)\s*-?\s*(\d{1,3})\b/i);
    if (pm) promo = `${pm[1].toUpperCase()} ${+pm[2]}`;
    // Namn: första raden med ett riktigt ord (bokstäver, ev. ex/GX/V),
    // utan HP-siffror och brusord. Kortnamnet står överst på kortet.
    let name = null;
    for (const line of lines.slice(0, 8)) {
      const words = line.replace(/@/g, " ").replace(/\b\d+\s*HP\b/gi, "").replace(/HP\s*\d+/gi, "")
        .replace(/(^|[\s#])\d+(?=[A-Za-zÀ-ÿ])/g, "$1").replace(/#/g, " ")
        .split(" ").filter(w => /[A-Za-zÀ-ÿ]{3,}/.test(w) &&
          !STOP.has(w.toLowerCase().replace(/[^a-zà-ÿ]/gi, "")));
      const cand = words.filter(w => /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’.-]*$/.test(w));
      if (cand.length) {
        // Behåll suffix som ex/GX/EX/VSTAR direkt efter namnet.
        const idx = line.toLowerCase().indexOf(cand[0].toLowerCase());
        const rest = line.slice(idx).split(" ");
        const keep = [rest[0].replace(/[^A-Za-zÀ-ÿ'’.-].*$/, "")];
        for (const w of rest.slice(1, 3)) {
          if (/^(ex|EX|GX|V|VMAX|VSTAR|LV\.?X|δ|☆|★)$/.test(w)) keep.push(w);
          else break;
        }
        name = keep.join(" ").replace(/[.,:;]+$/, "");
        break;
      }
    }
    const query = [name, number || promo].filter(Boolean).join(" ").trim();
    return {name, number, promo, query, lines};
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {parseOcr};
    return;
  }

  // ---------- UI ----------
  const form = document.getElementById("pokeSearchForm");
  const input = document.getElementById("pokeSearchInput");
  if (!form || !input) return;
  const esc = s => String(s ?? "").replace(/[&<>\"']/g,
    c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "cardScanBtn";
  btn.textContent = "📷";
  btn.title = "Skanna kort med kameran";
  btn.setAttribute("aria-label", "Skanna kort med kameran eller ladda upp bild");
  btn.style.cssText = "padding:12px 16px";
  form.appendChild(btn);

  const file = document.createElement("input");
  file.type = "file";
  file.accept = "image/*";
  file.setAttribute("capture", "environment");
  file.hidden = true;
  document.body.appendChild(file);

  const panel = document.createElement("section");
  panel.className = "poke-search-results";
  panel.hidden = true;
  const results = document.getElementById("pokeSearchResults");
  if (results && results.parentNode) results.parentNode.insertBefore(panel, results);
  else form.after(panel);

  let ocrPromise = null;
  function loadOcr() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!ocrPromise) ocrPromise = new Promise((resolve, reject) => {
      const urls = [
        "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
        "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js"];
      const tryNext = i => {
        if (i >= urls.length) {
          ocrPromise = null;
          reject(new Error("OCR kunde inte laddas (nät?)"));
          return;
        }
        const s = document.createElement("script");
        s.src = urls[i];
        s.onload = () => window.Tesseract ? resolve(window.Tesseract) : tryNext(i + 1);
        s.onerror = () => tryNext(i + 1);
        document.head.appendChild(s);
      };
      tryNext(0);
    });
    return ocrPromise;
  }

  // Förbehandling: gråskala + kontrast, och en uppförstorad
  // nederdel (kortnumret står längst ner) som andra pass.
  function prep(img, region) {
    // region: null=hela, "top"=namnremsan, "num"=nedersta vänstra
    // hörnet där kortnumret står. Remsor uppförstoras mer.
    const W = img.naturalWidth, H = img.naturalHeight;
    const [sx, sy, sw, sh] = region === "top" ? [0, 0, W, H * 0.16]
      : region === "num" ? [0, H * 0.86, W * 0.55, H * 0.14]
      : [0, 0, W, H];
    const scale = region ? Math.min(4, 1800 / Math.max(1, sw))
      : Math.min(2, 1600 / Math.max(1, W));
    const c = document.createElement("canvas");
    c.width = Math.round(sw * scale);
    c.height = Math.round(sh * scale);
    const ctx = c.getContext("2d");
    ctx.filter = "grayscale(1) contrast(1.25)";
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }

  function show(html) { panel.innerHTML = html; panel.hidden = false; }
  function runSearch(q) {
    input.value = q;
    form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
    input.scrollIntoView({behavior: "smooth", block: "start"});
  }

  async function scan(blob) {
    const url = URL.createObjectURL(blob);
    show(`<p>📷 Läser kortet… <span id="scanProg"></span></p>
      <img src="${url}" alt="Skannat kort" style="max-width:180px;border-radius:10px">`);
    const prog = panel.querySelector("#scanProg");
    try {
      const T = await loadOcr();
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const opts = {logger: m => {
        if (prog && m.status === "recognizing text")
          prog.textContent = Math.round((m.progress || 0) * 100) + " %";
      }};
      const top = await T.recognize(prep(img, "top"), "eng", opts);
      const full = await T.recognize(prep(img, null), "eng", opts);
      let parsed = parseOcr(top.data.text + "\n" + full.data.text);
      if (!parsed.number && !parsed.promo) {
        const bottom = await T.recognize(prep(img, "num"), "eng", opts);
        const p2 = parseOcr(bottom.data.text);
        parsed = {...parsed, number: p2.number, promo: p2.promo,
          query: [parsed.name, p2.number || p2.promo].filter(Boolean).join(" ")};
      }
      show(`
        <p>📷 Läste: <strong>${esc(parsed.query || "inget säkert")}</strong>
        ${parsed.number || parsed.promo ? "" : "— hittade inget kortnummer, rätta nedan"}</p>
        <img src="${url}" alt="Skannat kort" style="max-width:180px;border-radius:10px">
        <form id="scanFix" style="display:flex;gap:8px;margin-top:10px">
          <input id="scanQuery" type="search" value="${esc(parsed.query)}"
            placeholder="Namn nummer, t.ex. Pikachu 6/12" autocomplete="off"
            style="flex:1;min-width:0;padding:12px 14px;border-radius:12px;font:inherit;font-size:16px">
          <button type="submit" style="padding:12px 18px;border-radius:12px;font:inherit;font-weight:800;cursor:pointer">Sök värde</button>
        </form>
        <details style="margin-top:8px"><summary>Text som lästes</summary>
          <pre style="white-space:pre-wrap">${esc(full.data.text)}</pre></details>`);
      panel.querySelector("#scanFix").addEventListener("submit", e => {
        e.preventDefault();
        const q = panel.querySelector("#scanQuery").value.trim();
        if (q) runSearch(q);
      });
      if (parsed.query && (parsed.number || parsed.promo)) runSearch(parsed.query);
    } catch (err) {
      show(`<p>📷 Skanningen misslyckades: ${esc(err.message || err)}.
        Skriv namn + nummer i sökfältet i stället, t.ex. Pikachu 6/12.</p>`);
    }
  }

  btn.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (f) scan(f);
  });
})();
