#!/usr/bin/env python3
"""Hämtar Pokémon-auktioner som slutar idag från Tradera och jämför med Cardmarket.

Miljövariabler:
  TRADERA_APP_ID, TRADERA_APP_KEY  (GitHub Secrets, aldrig i kod)
  EUR_SEK                          (valfri fast kurs, annars hämtas dagskurs)
  MOCK=1                           (använd tests/mock_tradera.json, ingen nyckel behövs)
  SKIP_CARDMARKET=1                (hoppa över Cardmarket, för snabba tester)

Skriver data/today.json. Utan nycklar (och utan MOCK) lämnas befintlig
data/today.json orörd och skriptet avslutar med kod 0 + varning, så att
sidan kan publiceras innan secrets är satta.
"""
import collections, json, os, re, sys, time as time_module, unicodedata, urllib.error, urllib.parse, urllib.request
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
TZ = ZoneInfo("Europe/Stockholm")
TRADERA = "https://api.tradera.com/v4"
CM_BASE = "https://downloads.s3.cardmarket.com/productCatalog"

GRADED_COMPANIES = ["PSA", "CGC", "BGS", "SGC", "TAG", "ACE", "ARS", "PCA", "MNT", "GMA"]
LOT_RE = re.compile(r"\b(lot|samling|bulk|pärm|parm|binder|box|booster|display|etb|"
                    r"\d+\s*(st|kort|cards)|kortpaket|mystery|mix|set\s+komplett|"
                    r"komplett\s+set|alla\s+kort)\b", re.I)
GRADE_RE = re.compile(r"\b(" + "|".join(GRADED_COMPANIES) + r")\s*(gem\s*mint\s*)?"
                      r"(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)\b", re.I)
SLAB_RE = re.compile(r"\b(slab|graderad|graderat|graded|gem\s*mint|pristine)\b", re.I)


def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def compact(s):
    """Namn för jämförelse mot setdb/Cardmarket (se build_setdb.py)."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("δ", "delta")
    s = re.sub(r"\blv\.?\s*\d+", "", s)
    s = re.sub(r"\b(delta species|gold star)\b", "", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def lid_key(lid):
    """Kortnummer normaliserat: '064'->'64', 'TG05'->'tg5', 'SWSH039'->'swsh39'."""
    l = compact(lid)
    m = re.match(r"^([a-z]*)0*(\d+)$", l)
    return m.group(1) + m.group(2) if m else l


# --- Setdatabas: nummer/setstorlek -> exakt kort (data/setdb.json) ---------
# T.ex. 4/102: 102 = Base Sets officiella storlek, kort 4 = Charizard.
# Byggs av scripts/build_setdb.py från TCGdex + Cardmarkets produktlista.

NUM_RE = re.compile(r"\b([A-Za-z]{0,4}\d{1,3})\s*/\s*(\d{2,3})\b")
PROMO_RE = re.compile(r"\b([A-Za-z]{2,4}\d{2,3})\b")
VARIANT_RE = re.compile(r"\b(1st edition|first edition|shadowless|stamped|"
                        r"staff|prerelease|pre-release|pokeball|masterball|"
                        r"cosmos|galaxy)\b", re.I)
REPRINT_RE = re.compile(r"\b(classic collection|celebrations|30th)\b", re.I)
FOREIGN_RE = re.compile(r"\b(japanese|japansk\w*|chinese|kinesisk\w*|"
                        r"korean|koreansk\w*)\b", re.I)


def load_setdb():
    path = ROOT / "data/setdb.json"
    if not path.exists():
        return None
    sets = json.loads(path.read_text(encoding="utf-8"))["sets"]
    by_official, by_lid = collections.defaultdict(list), collections.defaultdict(list)
    for s in sets:
        s["_name_norm"] = norm(s["name"])
        for lid, name in s["cards"]:
            by_lid[lid_key(lid)].append((s, lid, name))
            if s.get("official"):
                by_official[(s["official"], lid_key(lid))].append((s, lid, name))
    return {"sets": sets, "by_official": by_official, "by_lid": by_lid,
            "by_name_len": sorted(sets, key=lambda s: -len(s["_name_norm"]))}


def _name_in_title(card_name, title_norm, title_compact):
    return norm(card_name) in title_norm or compact(card_name) in title_compact


def resolve_card(title, db):
    """Identifierar exakt kort ur titeln. Returnerar dict eller None.

    Ordning: 1) nummer/setstorlek (4/102), 2) promokod (SWSH039),
    3) setnamn + nummer, 4) setnamn + kortnamn (enda kortet med namnet).
    Kräver alltid att kortnamnet står i titeln.
    """
    t, tc = norm(title), compact(title)
    cand, method, label = [], None, None
    m = NUM_RE.search(title)
    if m:
        cand = db["by_official"].get((int(m.group(2)), lid_key(m.group(1))), [])
        method, label = "number", f"{m.group(1)}/{m.group(2)}"
    if not cand:
        for pm in PROMO_RE.finditer(title):
            hits = db["by_lid"].get(lid_key(pm.group(1)), [])
            hits = [h for h in hits if any(ch.isalpha() for ch in h[1])]
            if hits:
                cand, method, label = hits, "promo", pm.group(1).upper()
                break
    cand = [c for c in cand if _name_in_title(c[2], t, tc)]
    if not cand:
        # Setnamn i titeln (längsta först) + ev. fristående nummer.
        for s in db["by_name_len"]:
            if len(s["_name_norm"]) < 5 or s["_name_norm"] not in t:
                continue
            named = [(s, lid, n) for lid, n in s["cards"]
                     if _name_in_title(n, t, tc)]
            if not named:
                continue
            nums = {lid_key(x) for x in re.findall(r"#?\b(\d{1,3})\b", title)}
            numbered = [c for c in named if lid_key(c[1]) in nums]
            if len(numbered) == 1:
                cand, method = numbered, "set+number"
                label = f"{numbered[0][1]}/{s['official']}" if s.get("official") else numbered[0][1]
            elif len(named) == 1:
                cand, method, label = named, "set+name", named[0][1]
            break
    if not cand:
        return None
    setnamed = [c for c in cand if c[0]["_name_norm"] in t]
    chosen = setnamed or cand
    if len(chosen) != 1:
        return None
    s, lid, name = chosen[0]
    return {"set": s, "localId": lid, "name": name, "label": label,
            "method": method, "setname_matched": bool(setnamed)}


def card_image(title, db):
    """Riktig kortbild (TCGdex, hög upplösning) för identifierat kort.

    Tradera-thumbnailen är liten/suddig; för kort som identifierats exakt
    via nummer/set (resolve_card) visas i stället TCGdex skanning av kortet.
    Returnerar None för oidentifierade kort/lot — då används thumbnailen.
    Bilden kan saknas hos TCGdex för enstaka promos; sidan faller då
    tillbaka på thumbnailen via onerror.
    """
    if not db:
        return None
    r = resolve_card(title, db)
    if not r or not r["set"].get("serie"):
        return None
    lid = urllib.parse.quote(str(r["localId"]), safe="%")
    return (f"https://assets.tcgdex.net/en/{r['set']['serie']}/"
            f"{r['set']['id']}/{lid}/high.webp")


def match_by_number(title, cm, db):
    """Exakt Cardmarket-produkt via kortnummer/set. None om oidentifierat."""
    if not db:
        return None
    r = resolve_card(title, db)
    if not r:
        return None
    s, price, by_exp = r["set"], cm[1], cm[3]
    match = {"name": r["name"], "setName": s["name"], "setId": s["id"],
             "cardNumber": r["label"], "method": r["method"],
             "candidates": 1, "confidence": "uncertain",
             "trendEur": None, "avg30Eur": None, "trendRangeEur": None,
             "idProduct": None}
    if not s.get("cmExpansion") or s.get("cmCoverage", 0) < 0.7:
        return match  # identifierat kort, men expansionen är inte verifierad
    prods = [p for p in by_exp.get(s["cmExpansion"], [])
             if compact(p["name"].split(" [")[0]) == compact(r["name"])]
    if not prods:
        return match
    same = [lid for lid, n in s["cards"] if compact(n) == compact(r["name"])]
    k = same.index(r["localId"]) if r["localId"] in same else 0
    exact = True
    if len(prods) == 1:
        prod = prods[0]
    elif len(prods) == len(same):
        prod = prods[k]  # samma namn flera gånger: ordningen följer numret
    elif k == 0:
        # Senare dubbletter är varianter (stamped/staff/mönster); första
        # produkten är standardtrycket.
        prod = prods[0]
        exact = not VARIANT_RE.search(title)
    else:
        prod, exact = prods[min(k, len(prods) - 1)], False
    if r["method"] == "set+name":
        exact = False  # variant/nummer okänt
    if not r["setname_matched"] and REPRINT_RE.search(title):
        exact = False  # t.ex. Classic Collection-nytryck av originalkort
    if FOREIGN_RE.search(title):
        exact = False  # Cardmarket-priset gäller västerländskt tryck
    g = price.get(prod["idProduct"]) or {}
    holo = "holo" in norm(title)
    match.update({
        "idProduct": prod["idProduct"], "candidates": len(prods),
        "confidence": "exact" if exact else "uncertain",
        "trendEur": g.get("trend-holo") if holo and g.get("trend-holo") else g.get("trend"),
        "avg30Eur": g.get("avg30-holo") if holo and g.get("avg30-holo") else g.get("avg30"),
    })
    return match


def flatten_attrs(item):
    """Plattar ut attributeValues (term/number) + ev. attributes-dict till text."""
    parts = []
    av = item.get("attributeValues") or {}
    for key in ("termAttributeValues", "numberAttributeValues"):
        for a in av.get(key) or []:
            parts += [str(a.get(k, "")) for k in ("key", "name", "value")]
            parts += [str(v) for v in (a.get("values") or [])]
    attrs = item.get("attributes") or {}
    if isinstance(attrs, dict):
        for k, v in attrs.items():
            parts.append(str(k))
            parts += [str(x) for x in (v if isinstance(v, list) else [v])]
    return " ".join(parts)


def classify(item):
    """Returnerar (kind, grade_label): graded / ungraded / uncertain / lot."""
    title = item.get("shortDescription") or item.get("title") or ""
    attrs = flatten_attrs(item)
    text = f"{title} {attrs}"
    m = GRADE_RE.search(text)
    attr_grade = re.search(r"pokemon[_ ]?grade\D{0,4}(10|9\.5|9|8\.5|8|7|6|5|4|3|2|1)\b",
                           attrs, re.I)
    if LOT_RE.search(title) and not m:
        return "lot", None
    if m:
        return "graded", f"{m.group(1).upper()} {m.group(3)}"
    if attr_grade:
        return "graded", f"Grade {attr_grade.group(1)}"
    if SLAB_RE.search(text):
        return "graded", "Graderad"
    if LOT_RE.search(title):
        return "lot", None
    # Enskilt kort utan grade-spår: ograderat, men märkt som bedömning.
    return "ungraded", None


def http_json(url, headers=None, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    last, buf = None, b""
    for attempt in range(25):
        hdrs = {
            "User-Agent": "Mozilla/5.0 (pokemon-tradera price comparison)",
            "Accept": "application/json",
            **({"Content-Type": "application/json"} if data else {}),
            **(headers or {}),
        }
        if buf and data is None:  # återuppta avbruten stor nedladdning
            hdrs["Range"] = f"bytes={len(buf)}-"
        req = urllib.request.Request(url, data=data, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                chunk = r.read()
                buf = buf + chunk if (buf and r.status == 206) else chunk
                return json.loads(buf.decode("utf-8"))
        except urllib.error.HTTPError as e:
            # Visa API:ts feltext (t.ex. Traderas error.code/message) i loggen
            # och retrya inte 4xx — det är validering/auth, inte nätfel.
            detail = e.read().decode("utf-8", "replace")[:500]
            err = RuntimeError(f"HTTP {e.code} mot {url}: {detail}")
            err.status = e.code
            if e.code != 429:
                raise err from None
            last = err
            time_module.sleep(5)
        except Exception as e:  # tillfälliga nätfel är vanliga mot stora filer
            last = e
            partial = getattr(e, "partial", None)
            if partial and data is None:
                buf = buf + partial if buf else partial
            time_module.sleep(2)
    raise last


def fetch_tradera(app_id, app_key):
    """Alla aktiva Pokémon-auktioner som slutar idag (svensk tid)."""
    now = datetime.now(TZ)
    day_end = datetime.combine(now.date(), time.max, TZ)
    # Trimma: inklistrade secrets får lätt med sig mellanslag/radbrytning,
    # vilket ger ogiltiga headers och HTTP 400.
    headers = {"X-App-Id": str(app_id).strip(), "X-App-Key": str(app_key).strip()}
    items, page = [], 1
    minimal = False
    while page <= 30:
        body = {
            "searchWords": "pokemon", "categoryId": 0,
            "orderBy": "EndDateAscending",
            "itemsPerPage": 240, "pageNumber": page,
        }
        if not minimal:
            body.update({"itemStatus": "Active", "itemType": "Auction"})
        try:
            res = http_json(f"{TRADERA}/search/advanced", headers, body)
        except RuntimeError as e:
            # Fallback: minimal body enligt OpenAPI-schemat, filtrera
            # auktion/aktiv på klientsidan i stället.
            if getattr(e, "status", None) == 400 and not minimal:
                print(f"VARNING: search/advanced 400 ({e}); provar minimal body.",
                      file=sys.stderr)
                minimal = True
                continue
            raise
        batch = res.get("items") or []
        if not batch:
            break
        stop = False
        for it in batch:
            end = parse_dt(it.get("endDate"))
            if end is None or it.get("isEnded"):
                continue
            if it.get("itemType") in ("PureBuyItNow", "ShopItem", "ContactOnly"):
                continue
            if end > day_end:
                stop = True
                continue
            if end >= now - timedelta(minutes=5):
                items.append(it)
        if stop or page >= (res.get("totalNumberOfPages") or page):
            break
        page += 1
    # Dedupe på id, behåll första.
    seen, out = set(), []
    for it in items:
        if it.get("id") not in seen:
            seen.add(it.get("id")); out.append(it)
    return out


def parse_dt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(TZ)
    except ValueError:
        return None


def fetch_cardmarket():
    """Returnerar (products_by_name, price_by_id, created)."""
    products = http_json(f"{CM_BASE}/productList/products_singles_6.json", timeout=180)
    guide = http_json(f"{CM_BASE}/priceGuide/price_guide_6.json", timeout=180)
    plist = products.get("products") or products if isinstance(products, list) else []
    if isinstance(products, dict) and not plist:
        plist = next((v for v in products.values() if isinstance(v, list)), [])
    glist = guide.get("priceGuides") or guide if isinstance(guide, list) else []
    if isinstance(guide, dict) and not glist:
        glist = next((v for v in guide.values() if isinstance(v, list)), [])
    price = {g.get("idProduct"): g for g in glist if isinstance(g, dict)}
    by_name = {}
    for p in plist:
        if not isinstance(p, dict):
            continue
        # Produktnamn ser ut som "Charizard [Energy Burn | Fire Spin]" —
        # indexera på basnamnet före hakparentesen.
        raw = p.get("name") or p.get("enName") or ""
        name = norm(raw.split("[")[0])
        if len(name) >= 3:
            by_name.setdefault(name, []).append(p)
    by_exp = collections.defaultdict(list)
    for p in plist:
        if isinstance(p, dict) and p.get("idExpansion"):
            by_exp[p["idExpansion"]].append(p)
    for ps in by_exp.values():
        ps.sort(key=lambda p: p["idProduct"])
    created = guide.get("createdAt") if isinstance(guide, dict) else None
    return by_name, price, created, by_exp


def match_cardmarket(title, by_name, price):
    """Matchar längsta produktnamn som förekommer i titeln.

    Returnerar dict med trend/avg30 (EUR), matchningssäkerhet och kandidater,
    eller None. Flera produkter med samma namn = osäker matchning: då används
    medianen av kandidaternas trend och det markeras tydligt.
    """
    t = " " + norm(title) + " "
    best = None
    for name, prods in by_name.items():
        if f" {name} " in t and (best is None or len(name) > len(best[0])):
            best = (name, prods)
    if not best:
        return None
    name, prods = best
    # Smalna av med ord ur hakparentesen (attack/set), t.ex. "Evolving Skies"
    # eller "Energy Burn" i titeln. Bara om det ger en tydlig vinnargrupp.
    title_words = set(norm(title).split()) - set(name.split())
    scored = []
    for p in prods:
        bracket = norm((p.get("name") or "").split("[", 1)[1]) if "[" in (p.get("name") or "") else ""
        scored.append((len(title_words & set(bracket.split())), p))
    top = max((s for s, _ in scored), default=0)
    if top >= 2:
        narrowed = [p for s, p in scored if s == top]
        if len(narrowed) < len(prods):
            prods = narrowed
    trends, avg30s = [], []
    for p in prods:
        g = price.get(p.get("idProduct")) or {}
        # Holo/reverse-varianter ligger i egna fält; ta högsta relevanta om
        # titeln säger holo, annars vanliga trend/avg30.
        holo = "holo" in t
        tr = g.get("trend-holo") if holo and g.get("trend-holo") else g.get("trend")
        a30 = g.get("avg30-holo") if holo and g.get("avg30-holo") else g.get("avg30")
        if tr: trends.append(tr)
        if a30: avg30s.append(a30)
    if not trends and not avg30s:
        return {"name": name, "candidates": len(prods), "confidence": "uncertain",
                "trendEur": None, "avg30Eur": None}
    med = lambda xs: sorted(xs)[len(xs) // 2] if xs else None
    return {
        "name": name, "candidates": len(prods),
        "confidence": "exact" if len(prods) == 1 else "uncertain",
        "trendEur": med(trends), "avg30Eur": med(avg30s),
        "trendRangeEur": [min(trends), max(trends)] if len(trends) > 1 else None,
    }


def eur_sek():
    if os.environ.get("EUR_SEK"):
        return float(os.environ["EUR_SEK"]), "fast kurs (EUR_SEK)"
    try:
        d = http_json("https://api.frankfurter.app/latest?from=EUR&to=SEK", timeout=20)
        return float(d["rates"]["SEK"]), f"ECB {d.get('date', '')}"
    except Exception:
        return 11.0, "fallback 11,00 (kurs kunde inte hämtas)"


def build(items, cm=None, rate=11.0, db=None):
    by_name, price = (cm[0], cm[1]) if cm else ({}, {})
    cards = []
    for it in items:
        title = it.get("shortDescription") or it.get("title") or ""
        kind, grade = classify(it)
        current = it.get("maxBid")
        if current is None:
            current = it.get("nextBid") or it.get("buyItNowPrice")
        match = None
        if cm and kind != "lot":
            # Nummer/set först (exakt kort), annars namnmatchning som förut.
            match = match_by_number(title, cm, db)
            if not match or not (match.get("avg30Eur") or match.get("trendEur")):
                fallback = match_cardmarket(title, by_name, price)
                if fallback and (fallback.get("avg30Eur") or fallback.get("trendEur")):
                    if match:  # behåll identifieringen, priset är osäkert
                        fallback.update({k: match[k] for k in
                                         ("setName", "setId", "cardNumber", "method")})
                        fallback["confidence"] = "uncertain"
                    match = fallback
        normal_sek = diff_pct = None
        # Cardmarket-priset gäller ograderade kort; för graderade visas det
        # bara som referens utan diff (annars blir jämförelsen missvisande).
        if kind == "ungraded" and match and (match.get("avg30Eur") or match.get("trendEur")):
            eur = match.get("avg30Eur") or match.get("trendEur")
            normal_sek = round(eur * rate)
            if current and normal_sek:
                diff_pct = round((current - normal_sek) / normal_sek * 100)
        q = urllib.parse.quote_plus(re.sub(r"\s+", " ", title)[:80])
        cards.append({
            "id": it.get("id"), "title": title,
            "thumbnail": it.get("thumbnailLink"),
            # Skarp kortbild för identifierade kort; thumbnail = fallback.
            "cardImage": card_image(title, db) if kind != "lot" else None,
            "url": it.get("itemUrl") or f"https://www.tradera.com/item/{it.get('id')}",
            "currentPriceSek": current, "bidCount": it.get("bidCount"),
            "buyItNowSek": it.get("buyItNowPrice"),
            "endDate": it.get("endDate"), "kind": kind, "grade": grade,
            "cardmarket": match, "normalPriceSek": normal_sek,
            "diffPct": diff_pct,
            "priceChartingUrl": f"https://www.pricecharting.com/search-products?q={q}&type=prices",
        })
    # Största underpris först; utan jämförelse sist, då på sluttid.
    cards.sort(key=lambda c: (c["diffPct"] is None, c["diffPct"] or 0, c["endDate"] or ""))
    return cards


def main():
    mock = os.environ.get("MOCK") == "1"
    app_id, app_key = os.environ.get("TRADERA_APP_ID"), os.environ.get("TRADERA_APP_KEY")
    if mock:
        items = json.loads((ROOT / "tests/mock_tradera.json").read_text())["items"]
        # Mock-sluttider sätts till idag så filtret/sidan ser realistisk ut.
        today = datetime.now(TZ).date().isoformat()
        for it in items:
            it["endDate"] = today + it["endDate"][10:]
        source = "mockdata (test)"
    elif app_id and app_key:
        items = fetch_tradera(app_id, app_key)
        source = "Tradera API v4"
    else:
        print("VARNING: TRADERA_APP_ID/TRADERA_APP_KEY saknas — behåller befintlig "
              "data/today.json. Sätt dem som GitHub Secrets.", file=sys.stderr)
        return 0
    cm, cm_created = None, None
    if os.environ.get("SKIP_CARDMARKET") != "1":
        try:
            cm = fetch_cardmarket()
            cm_created = cm[2]
            print(f"Cardmarket: {sum(len(v) for v in cm[0].values())} produkter, "
                  f"prisguide {cm_created}")
        except Exception as e:  # sidan ska ändå uppdateras med Tradera-data
            print(f"VARNING: Cardmarket kunde inte hämtas: {e}", file=sys.stderr)
    rate, rate_src = eur_sek()
    db = load_setdb()
    if db:
        print(f"Setdatabas: {len(db['sets'])} set")
    cards = build(items, cm, rate, db)
    out = {
        "generatedAt": datetime.now(TZ).isoformat(timespec="seconds"),
        "date": datetime.now(TZ).date().isoformat(),
        "source": source, "eurSek": rate, "eurSekSource": rate_src,
        "cardmarketCreatedAt": cm_created, "count": len(cards), "cards": cards,
    }
    (ROOT / "data/today.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    matched = sum(1 for c in cards if c["normalPriceSek"])
    print(f"{len(cards)} auktioner slutar idag, {matched} med Cardmarket-jämförelse.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
