#!/usr/bin/env python3
"""PriceCharting-priser till kortsöken, hämtade server-side.

Robin har bekräftat 2026-12-18 att PriceCharting gett tillstånd
att hämta deras priser till den här sidan (se README). Hämtningen
körs i GitHub Actions-workflowen (scripts/fetch.py anropar
update_pricecharting) — aldrig i klienten/webbläsaren.

En konsolsida per set (/console/pokemon-<set>) listar setets
kort med Ungraded/Grade 9/PSA 10 i USD. Varje körning hämtar
ett roterande urval set (äldst hämtade först, tak i
config/pricecharting.json, paus mellan anrop, robots.txt
kontrolleras, 401/403/429 stoppar körningen och behåller gamla
priser). Resultatet lagras i manual_index.json under
"pricecharting" — den filen committar workflowen redan, och
söken (assets/pokemon-search.js) läser den. Basprodukten lagras
i "prices"; kända variantprodukter ([Reverse Holo], [Non-Holo],
[1st Edition], [Shadowless], [Stamped]) lagras separat i
"variantPrices" med nyckeln "<set>|<nummer>|<variant>", så en
sökning på t.ex. "Ditto 63/113 Reverse Holo" får reverse-priset
och aldrig baspriset utklätt till variantens (Robin 2026-12-20).
Övriga varianter hoppas över.

Avstängning: "authorized": false i config/pricecharting.json
eller miljövariabeln PRICECHARTING_SCRAPING_AUTHORIZED=0.
"""
import argparse, html as html_lib, json, os, re, sys, time
import urllib.error, urllib.request, urllib.robotparser
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch  # pc_name/pc_slug/PC_SET_SLUG/PC_NO_DIRECT/lid_key/compact

BASE = "https://www.pricecharting.com"
USER_AGENT = ("PokeScalperGang/1.0 (owner-approved PriceCharting price "
              "lookup; github.com/robinwuolle-cpu/pokemon-tradera)")

# Variantprodukter med eget pris, lagrade separat (variantPrices).
# Bara varianter klienten kan namnge ur rubrik/sökfråga; övriga
# (staff, prerelease, poke ball m.fl.) hoppas över som förut.
VARIANT_KEYS = {
    "reverse holo": "reverse-holo",
    "non-holo": "non-holo", "non holo": "non-holo",
    "1st edition": "1st-edition",
    "shadowless": "shadowless",
    "stamped": "stamped",
}
SKIP_VARIANTS = {
    "staff", "prerelease", "pre-release",
    "poke ball", "master ball", "cosmos", "galaxy", "cracked ice",
    "confetti", "crosshatch", "mirror holo", "winner",
    "championship", "prize pack", "jumbo", "holo", "unlimited",
    "error", "misprint", "sample", "demo",
}
# Identitetsvarianter: en del av kortets namn (Mew [Gold Star]).
IDENTITY_VARIANTS = {"gold star", "prism star", "delta species"}


def load_config():
    cfg = {"authorized": False, "maxSetsPerRun": 8,
           "delaySeconds": 3}
    try:
        cfg.update(json.loads(
            (ROOT / "config/pricecharting.json").read_text(
                encoding="utf-8")))
    except Exception:
        pass
    if os.environ.get("PRICECHARTING_SCRAPING_AUTHORIZED") == "0":
        cfg["authorized"] = False
    return cfg


def console_slug(s):
    """Konsolslug för ett setdb-set, eller None om den inte gissas.

    McDonald's-seten heter pokemon-mcdonalds-<år> (verifierat
    2015/2016/2019). Classic-nytrycken (30th-c/cel25cc) delar
    huvudsetets konsol via PC_SET_SLUG och matchas på tryckta
    numret (fetch.PC_CLASSIC). Promo-set m.fl. i PC_NO_DIRECT
    har ingen verifierad konsolform och hoppas över — söken
    visar då bara länken, aldrig ett gissat pris."""
    m = re.match(r"McDonald's Collection (\d{4})$", s["name"])
    if m:
        return f"mcdonalds-{m.group(1)}"
    if s["id"] in fetch.PC_NO_DIRECT or s["id"].startswith("tk-"):
        return None
    return fetch.PC_SET_SLUG.get(s["id"]) or fetch.pc_slug(s["name"]) \
        or None


def _usd(text):
    m = re.search(r"\$([\d,]+\.\d{2})", text or "")
    return float(m.group(1).replace(",", "")) if m else None


ROW_RE = re.compile(
    r'<td class="title"[^>]*>\s*<a href="(?P<path>/game/[^"]+)">'
    r'(?P<title>[^<]+)</a>.*?'
    r'<td class="price numeric used_price">\s*'
    r'<span class="js-price">(?P<used>[^<]*)</span>.*?'
    r'<td class="price numeric cib_price">\s*'
    r'<span class="js-price">(?P<cib>[^<]*)</span>.*?'
    r'<td class="price numeric new_price">\s*'
    r'<span class="js-price">(?P<new>[^<]*)</span>',
    re.S)


# Japanska konsoler (Robin 2026-12-20): japanska tryck har egna
# PriceCharting-konsoler och ofta egen numrering (japanska Base
# Set = Expansion Pack, Charizard No.006). Verifierade sluggs
# nedan; övriga set gissas bara som japanese-<engelsk slug> när
# en japansk annons i setet faktiskt väntar pris (prioritet) —
# 404 = konsolen finns inte, gamla priser behålls och setet
# stämplas så det inte provas varje körning. Rader kopplas bara
# vid entydig namn+nummer eller entydigt namn i setet, och
# klienten dubbelkollar namnet innan priset används.
JAPANESE_CONSOLE_SLUG = {
    "base1": "japanese-expansion-pack",
    "sv03.5": "japanese-scarlet-&-violet-151",
}


def japanese_console_slug(s, priority=False):
    if s["id"] in JAPANESE_CONSOLE_SLUG:
        return JAPANESE_CONSOLE_SLUG[s["id"]]
    if not priority:
        return None
    slug = console_slug(s)
    return f"japanese-{slug}" if slug else None


def parse_console(page_html, keep_unknown_variants=False):
    """Rader ur en konsolsida: bas- och variantprodukter.

    Returnerar [{name, num, variant, ungraded, grade9, psa10,
    path}] där variant är None för basprodukten eller en
    VARIANT_KEYS-slug ("reverse-holo" m.fl.). Okända varianter
    hoppas över; identitetsvarianter ([Gold Star]) läggs till
    namnet."""
    rows = []
    for m in ROW_RE.finditer(page_html or ""):
        title = html_lib.unescape(m.group("title")).strip()
        tm = re.match(r"^(.*?)\s+#(\S+)$", title)
        if not tm:
            continue
        name, num = tm.group(1).strip(), tm.group(2)
        variant = None
        vm = re.match(r"^(.*?)\s*\[([^\]]+)\]$", name)
        if vm:
            variant = vm.group(2).strip().lower()
            if variant in IDENTITY_VARIANTS:
                name = f"{vm.group(1).strip()} {vm.group(2).strip()}"
                variant = None
            elif variant == "holo":
                # Behålls markerad: Celebrations Classic Claydol
                # ÄR [Holo]-produkten; match_rows släpper bara
                # igenom den för classic-kort som väntar den.
                name = vm.group(1).strip()
            elif variant in VARIANT_KEYS:
                name = vm.group(1).strip()
                variant = VARIANT_KEYS[variant]
            elif keep_unknown_variants and variant not in SKIP_VARIANTS:
                # Japanska promos: [CoroCoro], [Nagaba] m.fl. är
                # en del av produktidentiteten, inte en finish —
                # behåll i namnet så 123/XY-P inte blandas ihop
                # med annan Rayquaza EX-promo.
                name = f"{vm.group(1).strip()} [{vm.group(2).strip()}]"
                variant = None
            elif variant in SKIP_VARIANTS or variant:
                continue
        ungraded = _usd(m.group("used"))
        if ungraded is None:
            continue
        rows.append({"name": name, "num": num, "variant": variant,
                     "ungraded": ungraded,
                     "grade9": _usd(m.group("cib")),
                     "psa10": _usd(m.group("new")),
                     "path": m.group("path")})
    return rows


def match_rows(s, rows, index_cards, paths=None):
    """Koppla konsolrader till manual_index-nycklar för setet.

    Bara entydiga namn+nummer-träffar som finns i indexet tas
    med; två rader med olika pris för samma kort/variant =
    osäkert, priset utelämnas hellre än att gissa. Variantpriser
    nycklas "<set>|<nummer>|<variant>", baspriser "<set>|<nummer>"."""
    by_key = {}
    for lid, name in s["cards"]:
        classic = fetch.PC_CLASSIC.get((s["id"], fetch.lid_key(lid)))
        # Classic-nytryck: konsolraden bär originalets tryckta
        # nummer och ibland annat namn (Palkia LV.X, Pikachu
        # Birthday) — kartan i fetch.PC_CLASSIC styr.
        num = str(classic[0]) if classic else lid
        pcname = classic[1] if classic and classic[1] else name
        if pcname.endswith(" Holo"):
            pcname = pcname[:-5]  # radnamnet saknar [Holo]
        by_key.setdefault(
            (fetch.lid_key(num),
             fetch.compact(fetch.pc_name(pcname))), []).append(lid)
    out, conflict = {}, set()
    for row in rows:
        lids = by_key.get((fetch.lid_key(row["num"]),
                           fetch.compact(fetch.pc_name(row["name"]))),
                          [])
        if row.get("variant") == "holo":
            # [Holo]-rad bara för classic-kort vars PriceCharting-
            # namn är "<namn> Holo" (Claydol); annars är holo en
            # egen produkt skild från baspriset.
            lids = [lid for lid in lids
                    if (fetch.PC_CLASSIC.get(
                        (s["id"], fetch.lid_key(lid))) or (0, ""))[1]
                    == f"{row['name']} Holo"]
        elif row.get("variant"):
            # Variantpriset gäller originaltrycket, aldrig ett
            # classic-nytryck som delar konsol/tryckt nummer
            # (reverse Lugia #149 är Aquapolis, inte 029/30).
            if s["id"] in ("30th-c", "cel25cc"):
                continue
            lids = [lid for lid in lids
                    if (s["id"], fetch.lid_key(lid))
                    not in fetch.PC_CLASSIC]
        if len(lids) != 1:
            continue
        key = f"{s['id']}|{fetch.lid_key(lids[0])}"
        if row.get("variant") and row["variant"] != "holo":
            key += f"|{row['variant']}"
        if key.split("|")[0] + "|" + key.split("|")[1] \
                not in index_cards:
            continue
        price = [row["ungraded"], row["grade9"], row["psa10"]]
        if paths is not None and row.get("path"):
            paths.setdefault(key, row["path"])
        if key in out and out[key] != price:
            conflict.add(key)
        else:
            out[key] = price
    for key in conflict:
        out.pop(key, None)
    return out


def promo_entries(rows, stamp):
    """Japanska promo-rader -> {kod|namn: entry}.

    Nyckeln är promokoden + basnamnet (123/XY-P|rayquazaex);
    samma kod med olika namn är olika kort. Konflikt (samma
    nyckel, olika pris) utelämnas hellre än att gissa."""
    out, conflict = {}, set()
    for row in rows:
        num = str(row["num"]).upper()
        if "/" not in num:
            continue
        base = re.sub(r"\s*\[[^\]]+\]\s*$", "", row["name"]).strip()
        key = f"{num}|{fetch.compact(fetch.pc_name(base))}"
        entry = {"p": [row["ungraded"], row["grade9"], row["psa10"]],
                 "d": stamp, "name": row["name"], "num": num,
                 "path": row["path"]}
        if key in out and out[key]["p"] != entry["p"]:
            conflict.add(key)
        elif key not in out:
            out[key] = entry
    for key in conflict:
        out.pop(key, None)
    return out


def japanese_entries(s, rows, index_cards, stamp):
    """Japanska setrader -> (bas, varianter) med entry-objekt.

    match_rows kopplar entydigt namn+nummer; japansk numrering
    skiljer sig ibland (Expansion Pack No.006 mot engelska 4/102),
    så entydigt namn i både konsolen och setet kopplas också.
    Entry bär namn+path så klienten kan dubbelkolla och länka
    direkt till den japanska produkten."""
    matched = match_rows(s, rows, index_cards)
    row_by = {}
    for row in rows:
        row_by.setdefault(
            (fetch.lid_key(row["num"]),
             fetch.compact(fetch.pc_name(row["name"])),
             row.get("variant")), []).append(row)
    base, variants = {}, {}
    for key, price in matched.items():
        parts = key.split("|")
        lid = parts[1]
        card_name = next((n for l, n in s["cards"]
                          if fetch.lid_key(l) == lid), "")
        variant = parts[2] if len(parts) == 3 else None
        # Hitta raden för path/namn (nummer kan vara tryckt
        # classic-nummer; prova kortets nummer först).
        cands = []
        for num in (lid,):
            cands += row_by.get(
                (fetch.lid_key(num),
                 fetch.compact(fetch.pc_name(card_name)), variant), [])
        row = cands[0] if len(cands) == 1 else None
        entry = {"p": price, "d": stamp, "name": card_name,
                 "path": row["path"] if row else None}
        (variants if variant else base)[key] = entry
    # Entydigt namn-fallback för avvikande japansk numrering.
    name_rows = {}
    for row in rows:
        if not row.get("variant"):
            name_rows.setdefault(
                fetch.compact(fetch.pc_name(row["name"])), []).append(row)
    name_cards = {}
    for lid, name in s["cards"]:
        name_cards.setdefault(
            fetch.compact(fetch.pc_name(name)), []).append((lid, name))
    for cname, rws in name_rows.items():
        cards = name_cards.get(cname) or []
        if len(rws) != 1 or len(cards) != 1:
            continue
        lid, name = cards[0]
        key = f"{s['id']}|{fetch.lid_key(lid)}"
        if key in base or key not in index_cards:
            continue
        row = rws[0]
        base[key] = {"p": [row["ungraded"], row["grade9"],
                           row["psa10"]],
                     "d": stamp, "name": name, "path": row["path"]}
    return base, variants


def parse_product_grades(page_html):
    """Betygstabell ur produktsidan: {7, 8, 9, 9.5, 10: USD}.

    Konsolsidan ger bara ograderad/Grade 9/PSA 10; graderade
    japanska kort med t.ex. CGC 8 (Robins Rayquaza EX 123/XY-P)
    behöver Grade 8-priset från produktsidan — aldrig gissat
    fram ur Grade 9/PSA 10."""
    out = {}
    # Bolagets eget pris (CGC 7/CGC 10/BGS 10 ...) tas bara ur
    # tabellceller — sålda-annonsernas titlar ("... CGC 10 $699")
    # får aldrig bli ett "pris" (Robin 2026-12-20: CGC 7 eget
    # pris om det finns, annars Grade 7/PSA 7-nivån).
    for label, price in re.findall(
            r"<t[dh][^>]*>\s*([^<]{1,30}?)\s*</t[dh]>\s*"
            r"<t[dh][^>]*>[^$<]*\$([\d,]+\.\d{2})",
            page_html or ""):
        m = re.fullmatch(
            r"(PSA|CGC|BGS|BECKETT|SGC|TAG|ACE|ARS|PCA|MNT|GMA|RAUK)\s+"
            r"(10|9\.5|9|8\.5|8|7\.5|7|6|5|4|3|2|1)",
            label.strip(), re.I)
        if m:
            # Beckett = BGS (samma nyckel som klientens pcGradeOf),
            # Rauk m.fl. får egen nyckel (rauk10) i tabellen.
            company = m.group(1).lower().replace("beckett", "bgs")
            key = company + m.group(2).replace(".", "")
            out.setdefault(key, float(price.replace(",", "")))
            if key == "psa10":
                out.setdefault("10",
                               float(price.replace(",", "")))
            continue
        m = re.fullmatch(r"Grade\s+(10|9\.5|9|8\.5|8|7\.5|7)",
                         label.strip(), re.I)
        if m:
            out.setdefault(m.group(1),
                           float(price.replace(",", "")))
        elif label.strip().lower() == "ungraded":
            out.setdefault("ungraded",
                           float(price.replace(",", "")))
    text = re.sub(r"<[^>]+>", " ", page_html or "")
    text = html_lib.unescape(re.sub(r"\s+", " ", text))
    for grade in ("7", "8", "9", "9.5"):
        m = re.search(rf"\bGrade {re.escape(grade)}\b[^$]{{0,40}}"
                      rf"\$([\d,]+\.\d{{2}})", text)
        if m:
            out.setdefault(grade,
                           float(m.group(1).replace(",", "")))
    m = re.search(r"\bPSA 10\b[^$]{0,40}\$([\d,]+\.\d{2})", text)
    if m:
        out.setdefault("10", float(m.group(1).replace(",", "")))
    m = re.search(r"\bUngraded\b[^$]{0,40}\$([\d,]+\.\d{2})", text)
    if m:
        out.setdefault("ungraded",
                       float(m.group(1).replace(",", "")))
    return out


class StopScrape(RuntimeError):
    pass


def fetch_text(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept": "text/html,text/plain"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            if r.geturl() != url:
                raise StopScrape(
                    f"Omdirigering från PriceCharting ({url}) — "
                    "hämtningen pausas tills åtkomsten kontrollerats.")
            return r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429, 451):
            raise StopScrape(
                f"PriceCharting svarade HTTP {e.code}; hämtningen "
                "stoppas tills tillståndet kontrollerats.")
        raise


def usd_sek(previous=None):
    if os.environ.get("USD_SEK"):
        return float(os.environ["USD_SEK"]), "fast kurs (USD_SEK)"
    try:
        d = fetch.http_json(
            "https://api.frankfurter.app/latest?from=USD&to=SEK",
            timeout=20)
        return float(d["rates"]["SEK"]), f"ECB {d.get('date', '')}"
    except Exception:
        if previous:
            return previous, "senaste kända kurs"
        return 10.5, "fallback 10,50 (kurs kunde inte hämtas)"


def previous_section(index):
    """Tidigare pricecharting-sektion: ur indexet eller filen på
    disk (workflowens checkout har förra körningens index)."""
    if isinstance(index.get("pricecharting"), dict):
        return index["pricecharting"]
    try:
        old = json.loads((ROOT / "data/manual_index.json")
                         .read_text(encoding="utf-8"))
        if isinstance(old.get("pricecharting"), dict):
            return old["pricecharting"]
    except Exception:
        pass
    return {}


def update_pricecharting(index, db, priority_set_ids=(),
                         only_set_ids=None, max_sets=None,
                         delay=None, fetch_fn=None, now=None,
                         japanese_priority_set_ids=(),
                         japanese_promo=False, japanese_graded=(), graded=(),
                         variant_priority_set_ids=()):
    """Hämta ett roterande urval set och uppdatera indexet.

    Japanska konsoler (promo + set med japanska annonser) hämtas
    först inom samma tak; graderade japanska kort med betyg som
    konsolen saknar (7/8/9.5) får produktsidans betygstabell
    hämtad (tak 6/körning, samma paus/robots/stopp-regler).
    Returnerar statistik {sets, prices, status}. Gamla priser
    behålls alltid vid fel/stopp; sektionen skrivs in i index
    även om hämtningen stoppas, så inget går förlorat."""
    cfg = load_config()
    prev = previous_section(index)
    section = {
        "source": "PriceCharting konsolsidor (tillstånd bekräftat "
                  "av ägaren 2026-12-18)",
        "generatedAt": prev.get("generatedAt"),
        "usdSek": prev.get("usdSek"),
        "usdSekSource": prev.get("usdSekSource"),
        "sets": dict(prev.get("sets") or {}),
        "prices": dict(prev.get("prices") or {}),
        "variantPrices": dict(prev.get("variantPrices") or {}),
        # Japanska priser separat — engelska priset används
        # aldrig för japanskt kort (Robin 2026-12-20).
        "japaneseSets": dict(prev.get("japaneseSets") or {}),
        "japanesePrices": dict(prev.get("japanesePrices") or {}),
        "japaneseVariantPrices": dict(
            prev.get("japaneseVariantPrices") or {}),
        "japanesePromoPrices": dict(
            prev.get("japanesePromoPrices") or {}),
        # Betygstabeller för engelska graderade annonser
        # (Grade 7/8/9.5, CGC 10 m.fl. ur produktsidan).
        "gradedPrices": dict(prev.get("gradedPrices") or {}),
        "status": prev.get("status") or "ok",
    }
    index["pricecharting"] = section
    # Priser för kort som lämnat indexet rensas.
    section["prices"] = {k: v for k, v in section["prices"].items()
                         if k in index.get("cards", {})}
    section["variantPrices"] = {
        k: v for k, v in section["variantPrices"].items()
        if "|".join(k.split("|")[:2]) in index.get("cards", {})}
    section["japanesePrices"] = {
        k: v for k, v in section["japanesePrices"].items()
        if k in index.get("cards", {})}
    section["japaneseVariantPrices"] = {
        k: v for k, v in section["japaneseVariantPrices"].items()
        if "|".join(k.split("|")[:2]) in index.get("cards", {})}
    section["gradedPrices"] = {
        k: v for k, v in section["gradedPrices"].items()
        if "|".join(k.split("|")[:2]) in index.get("cards", {})}
    if cfg.get("authorized") is not True:
        section["status"] = "avstängd i config"
        return {"sets": 0, "prices": len(section["prices"]),
                "status": section["status"]}
    fetch_fn = fetch_fn or fetch_text
    now = now or datetime.now(fetch.TZ)
    stamp = now.isoformat(timespec="seconds")
    max_sets = max_sets or int(cfg.get("maxSetsPerRun") or 8)
    delay = cfg.get("delaySeconds", 3) if delay is None else delay
    jp_priority = set(japanese_priority_set_ids or ())

    # Grupper: (slag, slug, set) — engelska, japanska set och
    # japanska promo-konsolen. Japanska gissade sluggs bara vid
    # prioritet (japansk annons väntar), verifierade i rotation.
    groups = []
    en_groups = {}
    for st in db["sets"]:
        slug = console_slug(st)
        if slug:
            en_groups.setdefault(slug, []).append(st)
    if only_set_ids:
        wanted = set(only_set_ids)
        en_groups = {slug: [x for x in ss if x["id"] in wanted]
                     for slug, ss in en_groups.items()}
        en_groups = {slug: ss for slug, ss in en_groups.items() if ss}
    for slug, ss in en_groups.items():
        groups.append(("en", slug, ss))
    if not only_set_ids:
        ja_groups = {}
        for st in db["sets"]:
            slug = japanese_console_slug(
                st, priority=st["id"] in jp_priority)
            if slug:
                ja_groups.setdefault(slug, []).append(st)
        for slug, ss in ja_groups.items():
            groups.append(("ja", slug, ss))
        groups.append(("jp-promo", "japanese-promo", []))
    priority = set(priority_set_ids or ())
    variant_priority = set(variant_priority_set_ids or ())

    def group_age(kind, ss):
        stamps = section["japaneseSets"] if kind != "en" \
            else section["sets"]
        if kind == "jp-promo":
            return stamps.get("jp-promo") or ""
        fetched = [stamps.get(x["id"]) for x in ss]
        return min(fetched) if fetched and all(fetched) else ""

    def is_priority(kind, ss):
        if kind == "jp-promo":
            return bool(japanese_promo or japanese_graded)
        if kind == "ja":
            return any(x["id"] in jp_priority for x in ss)
        return False

    def variant_first(kind, ss):
        # Variantpris som saknas (shadowless/1st/reverse m.fl.,
        # Robin 2026-12-20): setet hämtas före rotationen så
        # värdet inte väntar i dagar. Bara om konsolen inte
        # hämtats de senaste 6 timmarna — annars skulle ett set
        # vars variant inte listas (topp 150) blockera kön
        # varje körning. Andra set väntar längre; det är priset.
        if kind != "en" or not any(x["id"] in variant_priority
                                   for x in ss):
            return False
        age = group_age(kind, ss)
        if not age:
            return True
        try:
            fetched = datetime.fromisoformat(age)
        except ValueError:
            return True
        if fetched.tzinfo is None:
            fetched = fetched.replace(tzinfo=now.tzinfo)
        return (now - fetched).total_seconds() >= 6 * 3600

    # Japansk prioritet först (annonsen väntar på priset), sedan
    # saknade variantpriser, sedan rotation äldst först som
    # förut — taket gäller totalt.
    ordered = sorted(
        groups,
        key=lambda g: (0 if is_priority(g[0], g[2]) else 1,
                       0 if variant_first(g[0], g[2]) else 1,
                       group_age(g[0], g[2]),
                       0 if any(x["id"] in priority for x in g[2])
                       else 1))
    todo = ordered[:max_sets]

    fetched_sets, status = 0, "ok"
    console_paths = {}
    try:
        robots_text = fetch_fn(BASE + "/robots.txt")
        robots = urllib.robotparser.RobotFileParser()
        robots.parse(robots_text.splitlines())
        crawl_delay = robots.crawl_delay(USER_AGENT) or 0
        delay = max(delay, crawl_delay)
        for kind, slug, sets in todo:
            url = f"{BASE}/console/pokemon-{slug}"
            if not robots.can_fetch(USER_AGENT, url):
                raise StopScrape(
                    "robots.txt tillåter inte konsolsidan "
                    f"{url}.")
            time.sleep(delay)
            try:
                page = fetch_fn(url)
            except urllib.error.HTTPError as e:
                if kind == "ja" and e.code == 404:
                    # Gissad japansk konsol finns inte — stämpla
                    # så den inte provas varje körning, fortsätt.
                    for st in sets:
                        section["japaneseSets"][st["id"]] = stamp
                    continue
                raise
            rows = parse_console(
                page, keep_unknown_variants=kind == "jp-promo")
            if not rows:
                raise StopScrape(
                    f"Inga prisrader på {url} — sidformatet kan "
                    "ha ändrats, gamla priser behålls.")
            if kind == "jp-promo":
                for key, entry in promo_entries(
                        rows, stamp[:10]).items():
                    old = section["japanesePromoPrices"].get(key)
                    if old and old.get("g"):
                        entry["g"] = old["g"]  # betygstabellen kvar
                    section["japanesePromoPrices"][key] = entry
                section["japaneseSets"]["jp-promo"] = stamp
                fetched_sets += 1
                continue
            for st in sets:
                if kind == "ja":
                    base, variants = japanese_entries(
                        st, rows, index.get("cards", {}), stamp[:10])
                    for key, entry in base.items():
                        old = section["japanesePrices"].get(key)
                        if old and old.get("g"):
                            entry["g"] = old["g"]
                        section["japanesePrices"][key] = entry
                    for key, entry in variants.items():
                        old = section["japaneseVariantPrices"].get(key)
                        if old and old.get("g"):
                            entry["g"] = old["g"]
                        section["japaneseVariantPrices"][key] = entry
                    section["japaneseSets"][st["id"]] = stamp
                else:
                    for key, price in match_rows(
                            st, rows, index.get("cards", {}),
                            paths=console_paths).items():
                        target = (section["variantPrices"]
                                  if key.count("|") == 2
                                  else section["prices"])
                        target[key] = price + [stamp[:10]]
                    section["sets"][st["id"]] = stamp
                fetched_sets += 1
        # Graderade japanska kort: betyg 7/8/9.5 finns bara på
        # produktsidan. Hämta den för aktuella annonser (tak 6),
        # spara hela betygstabellen på entryt.
        graded_todo = []
        for need in japanese_graded or ():
            entry = _japanese_entry_for(section, need)
            if entry and entry.get("path"):
                graded_todo.append(entry)
        seen_paths = set()
        for entry in graded_todo[:6]:
            path = entry["path"]
            if path in seen_paths:
                continue
            seen_paths.add(path)
            url = BASE + path
            if not robots.can_fetch(USER_AGENT, url):
                raise StopScrape(
                    "robots.txt tillåter inte produktsidan "
                    f"{url}.")
            time.sleep(delay)
            grades = parse_product_grades(fetch_fn(url))
            if grades:
                entry["g"] = grades
                entry["d"] = stamp[:10]
                fetched_sets += 0  # pris uppdaterat, inget nytt set
        # Engelska graderade annonser (Robin 2026-12-20, Umbreon
        # Aquapolis CGC 7): betygstabellen från produktsidan —
        # CGC 7 eget pris om det finns, annars Grade 7/PSA
        # 7-nivån, plus CGC 10/ograderad som referens. Tak
        # 6/körning, tabell färskare än 7 dagar hoppas över så
        # kön roterar. Bara direktlänk till produkten används,
        # aldrig sök-URL:en.
        en_todo, seen_keys = [], set()
        for need in graded or ():
            key = need.get("key")
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            old_entry = section["gradedPrices"].get(key) or {}
            if old_entry.get("d") and \
                    old_entry["d"] >= _days_ago(now, 7):
                continue
            path = console_paths.get(key) or old_entry.get("path")
            if not path:
                url = need.get("url") or ""
                if "/game/" in url:
                    path = url[url.index("/game/"):]
            if path:
                en_todo.append((key, path))
        for key, path in en_todo[:6]:
            url = BASE + path
            if not robots.can_fetch(USER_AGENT, url):
                raise StopScrape(
                    "robots.txt tillåter inte produktsidan "
                    f"{url}.")
            time.sleep(delay)
            grades = parse_product_grades(fetch_fn(url))
            if grades:
                section["gradedPrices"][key] = {
                    "g": grades, "d": stamp[:10], "path": path}
    except StopScrape as e:
        status = str(e)
    except Exception as e:  # nätfel ska inte fälla hela körningen
        status = f"fel: {e}"
    if fetched_sets or japanese_graded or graded:
        rate, rate_src = usd_sek(section.get("usdSek"))
        section["usdSek"], section["usdSekSource"] = rate, rate_src
        if fetched_sets:
            section["generatedAt"] = stamp
    section["status"] = status
    return {"sets": fetched_sets,
            "prices": len(section["prices"]),
            "variantPrices": len(section["variantPrices"]),
            "japanesePrices": len(section["japanesePrices"]),
            "japanesePromoPrices": len(
                section["japanesePromoPrices"]),
            "gradedPrices": len(section["gradedPrices"]),
            "status": status}


def _days_ago(now, days):
    from datetime import timedelta
    return (now.date() - timedelta(days=days)).isoformat()


def _japanese_entry_for(section, need):
    """Entry för en graderad japansk annons (promo eller set)."""
    code = fetch.japanese_promo_code(need.get("title") or "")
    if code or need.get("setId") == "jp-promo":
        code = code or need.get("cardNumber")
        name = fetch.compact(fetch.pc_name(need.get("name") or ""))
        entry = section["japanesePromoPrices"].get(f"{code}|{name}")
        if entry:
            return entry
        # Namnet ur rubriken kan sakna suffix — entydig kod räcker.
        hits = [v for k, v in section["japanesePromoPrices"].items()
                if k.startswith(f"{code}|")]
        return hits[0] if len(hits) == 1 else None
    if need.get("setId") and need.get("cardNumber"):
        lid = fetch.lid_key(str(need["cardNumber"]).split("/")[0])
        return section["japanesePrices"].get(
            f"{need['setId']}|{lid}")
    return None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sets", help="kommaseparerade set-id, "
                        "annars roterande urval")
    parser.add_argument("--max-sets", type=int)
    args = parser.parse_args()
    index = json.loads((ROOT / "data/manual_index.json")
                       .read_text(encoding="utf-8"))
    db = fetch.load_setdb()
    stats = update_pricecharting(
        index, db,
        only_set_ids=args.sets.split(",") if args.sets else None,
        max_sets=args.max_sets)
    (ROOT / "data/manual_index.json").write_text(
        json.dumps(index, ensure_ascii=False,
                   separators=(",", ":")), encoding="utf-8")
    print(f"PriceCharting: {stats['sets']} set hämtade, "
          f"{stats['prices']} priser + "
          f"{stats.get('variantPrices', 0)} variantpriser i "
          f"indexet, status {stats['status']}")
    return 0 if stats["status"] == "ok" else 2


if __name__ == "__main__":
    sys.exit(main())
