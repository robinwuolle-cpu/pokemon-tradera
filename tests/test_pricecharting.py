#!/usr/bin/env python3
"""Offline-tester för PriceCharting-hämtningen (ingen nätverkstrafik)."""
import os, sys
from pathlib import Path

os.environ["USD_SEK"] = "10.50"  # ingen nätverkstrafik i testet

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch
import fetch_pricecharting as pc

FAIL = []


def check(name, cond):
    print(("OK  " if cond else "FAIL"), name)
    if not cond:
        FAIL.append(name)


def row(path, title, used, cib, new):
    return (f'<tr><td class="title" title="1">'
            f'<a href="{path}">{title}</a></td>'
            f'<td class="price numeric used_price">'
            f'<span class="js-price">{used}</span></td>'
            f'<td class="price numeric cib_price">'
            f'<span class="js-price">{cib}</span></td>'
            f'<td class="price numeric new_price">'
            f'<span class="js-price">{new}</span></td></tr>')


HTML = "<table>" + "".join([
    row("/game/pokemon-mcdonalds-2019/pikachu-6", "Pikachu #6",
        "$16.66", "$126.00", "$151.00"),
    row("/game/pokemon-legendary-collection/gengar-11", "Gengar #11",
        "$90.00", "$500.00", "$900.00"),
    row("/game/pokemon-legendary-collection/gengar-reverse-holo-11",
        "Gengar [Reverse Holo] #11", "$1,859.48", "$2,000.00",
        "$3,000.00"),
    row("/game/pokemon-base-set/charizard-1st-edition-4",
        "Charizard [1st Edition] #4", "$5,444.46", "", ""),
    row("/game/pokemon-dragon-frontiers/mew-gold-star-101",
        "Mew [Gold Star] #101", "$1,000.00", "$2,000.00", "$5,000.00"),
]) + "</table>"

rows = pc.parse_console(HTML)
by_name = {r["name"]: r for r in rows}
check("pikachu row parsed", by_name["Pikachu"]["ungraded"] == 16.66
      and by_name["Pikachu"]["grade9"] == 126.0
      and by_name["Pikachu"]["psa10"] == 151.0)
# Robin 2026-12-20: reverse holo (och andra kända varianter) ska
# sökas och hämtas från PriceCharting — separat från baspriset,
# aldrig som baspris. Ditto 63/113 Reverse Holo var exemplet.
gengar_rows = [r for r in rows if r["name"] == "Gengar"]
check("reverse holo egen rad", len(gengar_rows) == 2
      and any(r["variant"] is None and r["ungraded"] == 90.0
              for r in gengar_rows)
      and any(r["variant"] == "reverse-holo"
              and r["ungraded"] == 1859.48 for r in gengar_rows))
check("1st edition egen rad",
      by_name["Charizard"]["variant"] == "1st-edition"
      and by_name["Charizard"]["ungraded"] == 5444.46)
check("gold star identity kept", "Mew Gold Star" in by_name)

check("mcdonalds slug", pc.console_slug(
    {"id": "2019sm", "name": "McDonald's Collection 2019"})
    == "mcdonalds-2019")
check("promo slug not guessed", pc.console_slug(
    {"id": "svp", "name": "Scarlet & Violet Promos"}) is None)
check("base slug", pc.console_slug(
    {"id": "base1", "name": "Base Set"}) == "base-set")

db = {"sets": [
    {"id": "2019sm", "name": "McDonald's Collection 2019",
     "cards": [["6", "Pikachu"]]},
    {"id": "base1", "name": "Base Set",
     "cards": [["4", "Charizard"]]},
]}
index = {"cards": {"2019sm|6": ["Pikachu"], "base1|4": ["Charizard"]},
         "pricecharting": {}}  # tom sektion: läs inte diskens index
pages = {
    pc.BASE + "/robots.txt": "User-agent: *\nDisallow: /buy\n",
    pc.BASE + "/console/pokemon-mcdonalds-2019": HTML,
    pc.BASE + "/console/pokemon-base-set": HTML,
}
stats = pc.update_pricecharting(
    index, db, delay=0, fetch_fn=lambda url: pages[url])
check("update ok", stats["status"] == "ok" and stats["sets"] == 2)
check("pikachu price stored",
      index["pricecharting"]["prices"]["2019sm|6"][:3]
      == [16.66, 126.0, 151.0])
check("charizard variant ej baspris",
      "base1|4" not in index["pricecharting"]["prices"])
check("charizard 1st edition variantpris lagrat",
      index["pricecharting"]["variantPrices"]["base1|4|1st-edition"][:1]
      == [5444.46])

# Rotation: redan hämtade set står sist nästa körning.
stats = pc.update_pricecharting(
    index, db, delay=0, max_sets=1,
    fetch_fn=lambda url: pages[url])
check("rotation caps sets", stats["sets"] == 1)

# Nekad åtkomst stoppar och behåller gamla priser.
def denied(url):
    if url.endswith("/robots.txt"):
        return pages[url]
    raise pc.StopScrape("PriceCharting svarade HTTP 403")

before = dict(index["pricecharting"]["prices"])
stats = pc.update_pricecharting(index, db, delay=0, fetch_fn=denied)
check("403 stops, prices kept",
      "403" in stats["status"]
      and index["pricecharting"]["prices"] == before)

# Classic-nytryck delar huvudsetets konsol och matchas på
# tryckta numret (Lugia 029/30 = Lugia #149 Pokemon 30th
# Celebration), inte indexlabeln. Claydol är [Holo]-produkten.
check("classic slug 30th-c", pc.console_slug(
    {"id": "30th-c", "name": "30th Classic Collection"})
    == "30th-celebration")
check("classic slug cel25cc", pc.console_slug(
    {"id": "cel25cc", "name": "Celebrations Classic Collection"})
    == "celebrations")
classic_html = "<table>" + "".join([
    row("/game/pokemon-30th-celebration/lugia-149", "Lugia #149",
        "$140.35", "$192.25", "$386.50"),
    row("/game/pokemon-30th-celebration/lugia-121", "Lugia #121",
        "$1.19", "$7.01", "$42.16"),
    row("/game/pokemon-30th-celebration/palkia-lvx-106",
        "Palkia LV.X #106", "$7.52", "$32.00", "$136.13"),
    row("/game/pokemon-celebrations/claydol-holo-15",
        "Claydol [Holo] #15", "$0.75", "$7.50", "$15.76"),
    row("/game/pokemon-celebrations/pikachu-birthday-24",
        "Pikachu Birthday #24", "$26.62", "$49.64", "$152.50"),
]) + "</table>"
classic_rows = pc.parse_console(classic_html)
s30c = {"id": "30th-c", "name": "30th Classic Collection",
        "cards": [["029", "Lugia"], ["022", "Palkia"]]}
s30 = {"id": "30th", "name": "30th Celebration",
       "cards": [["121", "Lugia"]]}
scelcc = {"id": "cel25cc", "name": "Celebrations Classic Collection",
          "cards": [["CC016", "Claydol"],
                    ["CC008", "_____'s Pikachu"]]}
idx_cards = {"30th-c|29": [], "30th-c|22": [], "30th|121": [],
             "cel25cc|cc16": [], "cel25cc|cc8": []}
m = pc.match_rows(s30c, classic_rows, idx_cards)
check("classic Lugia pris på tryckta numret",
      m.get("30th-c|29") == [140.35, 192.25, 386.50])
check("classic Palkia LV.X namnbyte",
      m.get("30th-c|22") == [7.52, 32.0, 136.13])
m = pc.match_rows(s30, classic_rows, idx_cards)
check("huvudset Lugia eget pris",
      m.get("30th|121") == [1.19, 7.01, 42.16])
m = pc.match_rows(scelcc, classic_rows, idx_cards)
check("classic Claydol holo-rad",
      m.get("cel25cc|cc16") == [0.75, 7.5, 15.76])
check("classic Pikachu Birthday namnbyte",
      m.get("cel25cc|cc8") == [26.62, 49.64, 152.50])
# [Holo]-rad ger aldrig baspris för vanliga set.
m = pc.match_rows({"id": "dp4", "name": "Great Encounters",
                   "cards": [["15", "Claydol"]]},
                  classic_rows, {"dp4|15": []})
check("holo-rad ej baspris vanligt set", "dp4|15" not in m)

# Ditto 63/113 Delta Species Reverse Holo (Robins skärmbild):
# reverse-raden lagras under variantnyckeln, basraden separat.
ditto_html = "<table>" + "".join([
    row("/game/pokemon-delta-species/ditto-63", "Ditto #63",
        "$12.00", "$30.00", "$80.00"),
    row("/game/pokemon-delta-species/ditto-reverse-holo-63",
        "Ditto [Reverse Holo] #63", "$210.50", "$400.00",
        "$900.00"),
]) + "</table>"
m = pc.match_rows({"id": "ex11", "name": "Delta Species",
                   "cards": [["63", "Ditto"]]},
                  pc.parse_console(ditto_html), {"ex11|63": []})
check("Ditto baspris", m.get("ex11|63") == [12.0, 30.0, 80.0])
check("Ditto reverse holo-pris",
      m.get("ex11|63|reverse-holo") == [210.5, 400.0, 900.0])
# Reverse-rad på delad classic-konsol är originalet, aldrig
# nytrycket (reverse Lugia #149 != Lugia 029/30).
rev_classic = pc.parse_console("<table>" + row(
    "/game/pokemon-30th-celebration/lugia-reverse-holo-149",
    "Lugia [Reverse Holo] #149", "$999.00", "", "") + "</table>")
m = pc.match_rows(s30c, rev_classic, idx_cards)
check("reverse ej classic-nytryck", not m)

print(f"\n{len(FAIL)} fel" if FAIL else "\nAlla gröna")
sys.exit(1 if FAIL else 0)
