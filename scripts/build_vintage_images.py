#!/usr/bin/env python3
"""Bygger data/vintage_images.json: unlimited-standardbilder för WotC-set.

pokemontcg.io:s (och möjligen TCGdex) skanningar av Base Set/Jungle/
Fossil/Team Rocket/Gym/Neo är 1st edition-stämplade (Base även
shadowless) — fel bild för ett vanligt unlimited-kort. CardCorpus
(cardcorpus.com, CC BY 4.0) har bild per variant; här plockas
standardvarianten (unlimited) per kort.

Kör när det behövs: python3 scripts/build_vintage_images.py
"""
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# TCGdex set-id -> CardCorpus slug. Bara set som haft 1st edition;
# Base Set 2/Legendary Collection/ecard hade ingen 1st edition.
SETS = {
    "base1": "base-set", "base2": "jungle", "base3": "fossil",
    "base5": "team-rocket", "gym1": "gym-heroes", "gym2": "gym-challenge",
    "neo1": "neo-genesis", "neo2": "neo-discovery",
    "neo3": "neo-revelation", "neo4": "neo-destiny",
}


def standard_image(card):
    """Bild-id för standardvarianten (unlimited), annars None."""
    for v in card.get("variants") or []:
        if v.get("role") == "standard":
            img = ((v.get("picture") or {}).get("front") or {}).get("image")
            if img:
                return img
    pic = ((card.get("picture") or {}).get("front") or {})
    of = pic.get("of") or {}
    if of.get("id", "").startswith("unlimited"):
        return pic.get("image")
    return None


def main():
    out = {}
    for set_id, slug in SETS.items():
        url = f"https://pokemon.cardcorpus.com/v1/sets/english/{slug}.json"
        req = urllib.request.Request(url, headers={"User-Agent": "pokescalpergang"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = json.load(r)
        images = {}
        for card in data.get("cards") or []:
            img = standard_image(card)
            if img:
                images[str(card["id"])] = img
        out[set_id] = images
        print(f"{set_id} ({slug}): {len(images)} standardbilder")
    path = ROOT / "data/vintage_images.json"
    path.write_text(json.dumps(
        {"source": "CardCorpus (cardcorpus.com), standardvariant unlimited",
         "imageUrl": "https://img.cardcorpus.com/s1/480/{id}.avif",
         "sets": out}, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"Skrev {path} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
