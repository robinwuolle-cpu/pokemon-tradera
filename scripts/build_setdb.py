#!/usr/bin/env python3
"""Bygger data/setdb.json: set + kortnummer -> kort, med Cardmarket-expansion.

Källor (öppna, ingen nyckel):
  - TCGdex API (api.tcgdex.net/v2/en): alla set, officiell setstorlek
    (t.ex. Base Set = 102) och kort per nummer (4/102 = Charizard).
  - Cardmarkets produktlista: idExpansion per produkt. Expansionen för ett
    set hittas genom att matcha kortnamnens ordning i setet mot produkternas
    ordning (idProduct) i varje expansion (LCS). Täckningen sparas som
    cmCoverage; fetch.py litar bara på expansioner med hög täckning.

Kör manuellt när nya set släppts:  python3 scripts/build_setdb.py
TCG Pocket-set (A*/B*) och miscp utesluts — de är inte fysiska kort.
"""
import collections, gzip, json, re, subprocess, sys, unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
TCGDEX = "https://api.tcgdex.net/v2/en"
CM_PRODUCTS = ("https://downloads.s3.cardmarket.com/productCatalog/"
               "productList/products_singles_6.json")
EXCLUDE = re.compile(r"^([AB]\d|P-A$|miscp$)")


def get_json(url):
    """Hämtar JSON med gzip + retry; curl som reserv (vissa nät trunkerar)."""
    last = None
    for _ in range(4):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": "pokescalpergang setdb builder",
                "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return json.loads(raw)
        except Exception as e:
            last = e
    out = subprocess.run(["curl", "-sS", "--retry", "5", "--retry-all-errors",
                          "--compressed", url], capture_output=True, timeout=300)
    if out.returncode == 0 and out.stdout:
        return json.loads(out.stdout)
    raise last


def compact(s):
    """Namn för jämförelse: utan skiljetecken, Lv.-suffix och δ-tillägg.

    Cardmarket skriver t.ex. "Charizard Lv.76" och "Metagross δ Delta
    Species" där TCGdex har "Charizard" resp. "Metagross δ".
    """
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("δ", "delta")
    s = re.sub(r"\blv\.?\s*(x|\d+)?\b", "", s)
    s = re.sub(r"\b(delta species|gold star)\b", "", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def lcs(a, b):
    prev = [0] * (len(b) + 1)
    for x in a:
        cur = [0]
        for j, y in enumerate(b, 1):
            cur.append(prev[j - 1] + 1 if x == y else max(prev[j], cur[-1]))
        prev = cur
    return prev[-1]


def main():
    briefs = [s for s in get_json(f"{TCGDEX}/sets") if not EXCLUDE.match(s["id"])]
    print(f"{len(briefs)} set från TCGdex", flush=True)

    def detail(s):
        d = get_json(f"{TCGDEX}/sets/{s['id']}")
        return {"id": d["id"], "name": d["name"],
                # serie behövs för kortbild: assets.tcgdex.net/en/{serie}/{set}/{nr}
                "serie": (d.get("serie") or {}).get("id"),
                "official": d["cardCount"].get("official"),
                "total": d["cardCount"].get("total"),
                "cards": [[c["localId"], c["name"]] for c in d.get("cards", [])]}

    with ThreadPoolExecutor(8) as ex:
        sets = list(ex.map(detail, briefs))

    products = get_json(CM_PRODUCTS).get("products") or []
    by_exp = collections.defaultdict(list)
    for p in products:
        by_exp[p["idExpansion"]].append(p)
    exp_names, exp_count = {}, {}
    for exp, ps in by_exp.items():
        ps.sort(key=lambda p: p["idProduct"])
        exp_names[exp] = [compact(p["name"].split(" [")[0]) for p in ps]
        exp_count[exp] = collections.Counter(exp_names[exp])
    print(f"{len(products)} Cardmarket-produkter i {len(by_exp)} expansioner")

    for s in sets:
        seq = [compact(n) for _, n in s["cards"]]
        s["cmExpansion"], s["cmCoverage"] = None, 0
        if not seq:
            continue
        sc = collections.Counter(seq)
        cand = sorted(((sum((sc & cnt).values()), exp)
                       for exp, cnt in exp_count.items()
                       if sum((sc & cnt).values()) >= 3), reverse=True)[:15]
        best = max(((lcs(seq, exp_names[exp]), exp) for _, exp in cand),
                   default=(0, None))
        s["cmExpansion"] = best[1]
        s["cmCoverage"] = round(best[0] / len(seq), 3)

    sets.sort(key=lambda s: s["id"])
    out = {"source": "TCGdex (set/kort) + Cardmarket produktlista (expansion)",
           "generatedAt": datetime.now(ZoneInfo("Europe/Stockholm"))
           .isoformat(timespec="seconds"),
           "sets": sets}
    (ROOT / "data/setdb.json").write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    good = sum(1 for s in sets if s["cmCoverage"] >= 0.9)
    print(f"{len(sets)} set, {sum(len(s['cards']) for s in sets)} kort, "
          f"{good} set med cmCoverage>=0.9 -> data/setdb.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
