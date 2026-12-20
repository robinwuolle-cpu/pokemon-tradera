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


def parse_console(page_html):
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


def match_rows(s, rows, index_cards):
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
        if key in out and out[key] != price:
            conflict.add(key)
        else:
            out[key] = price
    for key in conflict:
        out.pop(key, None)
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
                         delay=None, fetch_fn=None, now=None):
    """Hämta ett roterande urval set och uppdatera indexet.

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
        "status": prev.get("status") or "ok",
    }
    index["pricecharting"] = section
    # Priser för kort som lämnat indexet rensas.
    section["prices"] = {k: v for k, v in section["prices"].items()
                         if k in index.get("cards", {})}
    section["variantPrices"] = {
        k: v for k, v in section["variantPrices"].items()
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

    # Gruppera set per konsolslug (delset delar huvudsetets sida).
    groups = {}
    for s in db["sets"]:
        slug = console_slug(s)
        if slug:
            groups.setdefault(slug, []).append(s)
    if only_set_ids:
        wanted = set(only_set_ids)
        groups = {slug: [s for s in ss if s["id"] in wanted]
                  for slug, ss in groups.items()}
        groups = {slug: ss for slug, ss in groups.items() if ss}
    priority = set(priority_set_ids or ())

    def group_age(ss):
        fetched = [section["sets"].get(s["id"]) for s in ss]
        return min(fetched) if all(fetched) else ""

    ordered = sorted(
        groups.items(),
        key=lambda kv: (group_age(kv[1]),
                        0 if any(s["id"] in priority
                                 for s in kv[1]) else 1))
    todo = ordered[:max_sets]

    fetched_sets, status = 0, "ok"
    try:
        robots_text = fetch_fn(BASE + "/robots.txt")
        robots = urllib.robotparser.RobotFileParser()
        robots.parse(robots_text.splitlines())
        crawl_delay = robots.crawl_delay(USER_AGENT) or 0
        delay = max(delay, crawl_delay)
        for slug, sets in todo:
            url = f"{BASE}/console/pokemon-{slug}"
            if not robots.can_fetch(USER_AGENT, url):
                raise StopScrape(
                    "robots.txt tillåter inte konsolsidan "
                    f"{url}.")
            time.sleep(delay)
            rows = parse_console(fetch_fn(url))
            if not rows:
                raise StopScrape(
                    f"Inga prisrader på {url} — sidformatet kan "
                    "ha ändrats, gamla priser behålls.")
            for s in sets:
                for key, price in match_rows(
                        s, rows, index.get("cards", {})).items():
                    target = (section["variantPrices"]
                              if key.count("|") == 2
                              else section["prices"])
                    target[key] = price + [stamp[:10]]
                section["sets"][s["id"]] = stamp
                fetched_sets += 1
    except StopScrape as e:
        status = str(e)
    except Exception as e:  # nätfel ska inte fälla hela körningen
        status = f"fel: {e}"
    if fetched_sets:
        rate, rate_src = usd_sek(section.get("usdSek"))
        section["usdSek"], section["usdSekSource"] = rate, rate_src
        section["generatedAt"] = stamp
    section["status"] = status
    return {"sets": fetched_sets,
            "prices": len(section["prices"]),
            "variantPrices": len(section["variantPrices"]),
            "status": status}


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
