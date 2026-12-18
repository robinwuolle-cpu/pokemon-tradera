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
check("reverse holo skipped", len(
    [r for r in rows if r["name"] == "Gengar"]) == 1
    and by_name["Gengar"]["ungraded"] == 90.0)
check("1st edition skipped", "Charizard" not in by_name)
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
check("charizard variant not stored",
      "base1|4" not in index["pricecharting"]["prices"])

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

print(f"\n{len(FAIL)} fel" if FAIL else "\nAlla gröna")
sys.exit(1 if FAIL else 0)
