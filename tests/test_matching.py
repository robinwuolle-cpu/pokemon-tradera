#!/usr/bin/env python3
"""Regressionstester för matchning/prislogik. Kör: python3 tests/test_matching.py

Kända felkort som inte får komma tillbaka:
- "Förseglat – Pikachu med grå filthatt 85 SVP" visade 134 kr / +4028%
  (namn-fallback median av 553 Pikachu-varianter). Ska identifieras som
  Pikachu with Grey Felt Hat SVP 85, markeras förseglat, ingen diff.
"""
import collections
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch

DB = fetch.load_setdb()


def fake_cm():
    """Minimal Cardmarket-struktur: SVP-expansion + Base Set."""
    prods = [
        {"idProduct": 735302, "name": "Pikachu with Grey Felt Hat [Pika-Portrait]",
         "idExpansion": 5241},
        {"idProduct": 703195, "name": "Pikachu [Adventuring Together]",
         "idExpansion": 5241},
        {"idProduct": 703196, "name": "Pikachu [Adventuring Together]",
         "idExpansion": 5241},
        {"idProduct": 1, "name": "Charizard [Energy Burn | Fire Spin]",
         "idExpansion": 1523},
        {"idProduct": 2, "name": "Pikachu [Gnaw | Thunder Jolt]",
         "idExpansion": 1523},
    ]
    price = {
        735302: {"trend": 504.65, "avg30": 730.3},
        703195: {"trend": 15.2, "avg30": 17.56},
        703196: {"trend": 168.34, "avg30": 157.39},
        1: {"trend": 300.0, "avg30": 320.0},
        2: {"trend": 20.0, "avg30": 22.0},
    }
    by_name = {}
    for p in prods:
        by_name.setdefault(fetch.norm(p["name"].split("[")[0]), []).append(p)
    by_exp = collections.defaultdict(list)
    for p in prods:
        by_exp[p["idExpansion"]].append(p)
    return by_name, price, None, by_exp


def item(title, bid=100, bids=3, hours=5):
    end = (datetime.now(fetch.TZ) + timedelta(hours=hours)).isoformat()
    return {"id": 1, "shortDescription": title, "maxBid": bid,
            "bidCount": bids, "endDate": end, "thumbnailLink": None,
            "itemUrl": "https://www.tradera.com/item/1", "categoryId": 1}


def one(title, **kw):
    return fetch.build([item(title, **kw)], fake_cm(), 11.0, DB)[0]


def check(name, cond, extra=""):
    print(("OK  " if cond else "FAIL"), name, extra)
    if not cond:
        raise SystemExit(1)


# 1. Pikachu SVP 85 förseglat: exakt identifiering, förseglat, ingen diff.
c = one("Förseglat – Pikachu med grå filthatt 85 SVP Black Star-promokort",
        bid=5531, bids=20)
check("SVP85 kind sealed", c["kind"] == "sealed", c["kind"])
check("SVP85 exact", c["cardmarket"]["confidence"] == "exact", c["cardmarket"])
check("SVP85 name", c["cardmarket"]["name"] == "Pikachu with Grey Felt Hat")
check("SVP85 method promo-code", c["cardmarket"]["method"] == "promo-code")
check("SVP85 label", c["cardmarket"]["cardNumber"] == "SVP 85")
check("SVP85 no diff/normal", c["diffPct"] is None and c["normalPriceSek"] is None)
check("SVP85 cardImage", c["cardImage"].endswith("/sv/svp/085/high.webp"),
      c["cardImage"])

# 2. Samma kort löst: exakt pris från rätt produkt, inte median.
c = one("Pikachu with Grey Felt Hat SVP 085 promo", bid=5531, bids=20)
check("SVP85 loose exact price", c["normalPriceSek"] == round(730.3 * 11),
      c["normalPriceSek"])
check("SVP85 loose not suspect", c["suspect"] is None, c["suspect"])

# 3. Promokoder i olika former identifieras.
for title, label in [("Pikachu SWSH039 promo", "SWSH 39"),
                     ("Ash's Pikachu SM110 promo", "SM 110"),
                     ("Giratina XY184 promo", "XY 184"),
                     ("Mega Emboar ex 35 MEP promo", "MEP 35"),
                     ("Garchomp C LV.X #DP46 promo", "DP 46")]:
    r = fetch.resolve_card(title, DB)
    check(f"promo {label}", r and r["label"] == label, r and r["label"])

# 4. Nummer/set exakt som förut.
c = one("Charizard 4/102 Base Set holo", bid=3000)
check("Charizard 4/102 exact", c["cardmarket"]["confidence"] == "exact"
      and c["normalPriceSek"] == round(320 * 11), c["cardmarket"])

# 5. Osäker namnmatchning: inget jämförelsepris/%.
c = one("Pikachu holo kort", bid=500)
check("uncertain no price", c["normalPriceSek"] is None and c["diffPct"] is None,
      c["cardmarket"])

# 6. Sanity: bud >> matchat pris flaggas och diff döljs.
c = one("Pikachu 58/102 Base Set holo", bid=5000, bids=10)
check("suspect flagged", bool(c["suspect"]), c["suspect"])
check("suspect diff hidden", c["diffPct"] is None and c["normalPriceSek"] is None)

# 7. Sanity: lågt startbud tidigt flaggas inte; nära slut med bud flaggas.
c = one("Charizard 4/102 Base Set holo", bid=10, bids=1, hours=10)
check("low early bid ok", c["suspect"] is None and c["diffPct"] is not None)
c = one("Charizard 4/102 Base Set holo", bid=10, bids=9, hours=1)
check("low late many bids flagged", bool(c["suspect"]), c["suspect"])

# 8. Förseglat booster/tin: sealed, ingen jämförelse.
c = one("Pokemon Crown Zenith Tin Galarian Moltres oöppnad", bid=900)
check("sealed tin", c["kind"] == "sealed" and c["diffPct"] is None, c["kind"])

# 9. Graderat vinner över förseglat-ord.
c = one("Charizard 4/102 PSA 10 sealed slab", bid=9000)
check("graded wins", c["kind"] == "graded", c["kind"])

# 10. Korskontroll: Tradera-median stödjer Cardmarket -> avflaggas.
def pricing_ok(title, cat):
    return {"suggested": 240, "low": 200, "high": 300}

c = fetch.build([item("Pikachu 58/102 Base Set holo", bid=5000, bids=10)],
                fake_cm(), 11.0, DB, pricing_ok)[0]
check("cross-check unflags", c["suspect"] is None and c["diffPct"] is not None,
      (c["suspect"], c["diffPct"]))

# 11. Setnamn får inte matcha inuti kortnamn ("Dragon" i "Dragonite"),
# och promokod med fel kortnamn identifierar ingenting.
check("no substring set match",
      fetch.resolve_card("Dragonite EX XY157 promo", DB) is None)

# 12. Frakt: billigaste alternativet, avhämtning != gratis, okänd gissas ej.
check("shipping cheapest", fetch.parse_shipping({"shippingOptions": [
    {"shippingProviderId": 8, "cost": 0},
    {"shippingProviderId": 12, "cost": 59},
    {"shippingProviderId": 13, "cost": 22}]}) == (22, False))
check("shipping pickup only", fetch.parse_shipping(
    {"shippingOptions": [{"shippingProviderId": 8, "cost": 0}]}) == (None, True))
check("shipping unknown", fetch.parse_shipping({}) == (None, False))
check("shipping free", fetch.parse_shipping(
    {"shippingOptions": [{"shippingProviderId": 12, "cost": 0}]}) == (0, False))

# 13. Maxbud exakt 35 %: marknadspris/1,35 minus frakt.
mb = fetch.max_bid(1300, 100)
check("maxbid 35%", mb == 862, mb)
check("maxbid fee", fetch.max_bid(1300, 100, fee_pct=10) == 766)
check("maxbid unknown shipping excl", fetch.max_bid(1300, None) == 962)
check("maxbid no margin", fetch.max_bid(100, 90) is None)

# 14. Maxbud i build: bara exakt + ograderat; okänd frakt = EXKLUSIVE FRAKT.
it = item("Charizard 4/102 Base Set holo", bid=1000)
it["shippingOptions"] = [{"shippingProviderId": 12, "cost": 49}]
c = fetch.build([it], fake_cm(), 11.0, DB)[0]
check("build shipping+maxbid", c["shippingSek"] == 49
      and c["maxBidSek"] == int(320 * 11 / 1.35 - 49)
      and not c["maxBidExclShipping"], c)
c = one("Charizard 4/102 Base Set holo", bid=1000)  # frakt okänd
check("maxbid excl shipping unknown",
      c["shippingSek"] is None
      and c["maxBidSek"] == int(320 * 11 / 1.35)
      and c["maxBidExclShipping"], c)
for title in ["Förseglat Charizard 4/102 Base Set holo",
              "Charizard 4/102 Base Set holo PSA 10",
              "Pikachu holo kort",
              "Pikachu 58/102 Base Set holo"]:
    it = item(title, bid=5000, bids=10)
    it["shippingOptions"] = [{"shippingProviderId": 12, "cost": 49}]
    c = fetch.build([it], fake_cm(), 11.0, DB)[0]
    check(f"no maxbid: {title[:30]}", c["maxBidSek"] is None,
          (c["kind"], c["suspect"], c["maxBidSek"]))
    c = one(title, bid=5000, bids=10)  # frakt okänd: ändå inget maxbud
    check(f"no maxbid excl: {title[:30]}", c["maxBidSek"] is None
          and not c["maxBidExclShipping"],
          (c["kind"], c["suspect"], c["maxBidSek"]))

# 15. Säljare: namn/id ur sökresultat + ItemResponse, antal per säljare.
check("seller search item", fetch.parse_seller(
    {"sellerAlias": "kortbutiken", "sellerId": 101}) == ("kortbutiken", 101))
check("seller item response", fetch.parse_seller(
    {"seller": {"id": 202, "alias": "pokesamlaren"}}) == ("pokesamlaren", 202))
check("seller unknown", fetch.parse_seller({}) == (None, None))
items = []
for i, (sid, alias) in enumerate([(202, "pokesamlaren"), (202, "pokesamlaren"),
                                  (101, "kortbutiken"), (None, None)]):
    it = item("Charizard 4/102 Base Set holo", bid=1000)
    it["id"] = 100 + i
    if sid: it.update({"sellerId": sid, "sellerAlias": alias})
    items.append(it)
built = fetch.build(items, fake_cm(), 11.0, DB)
by_id = {c["id"]: c for c in built}
check("seller on card", by_id[100]["seller"] == "pokesamlaren"
      and by_id[100]["sellerId"] == 202)
check("seller count same seller", by_id[100]["sellerCount"] == 2
      and by_id[101]["sellerCount"] == 2)
check("seller count single", by_id[102]["sellerCount"] == 1)
check("seller count unknown", by_id[103]["seller"] is None
      and by_id[103]["sellerCount"] is None)

# 16. Vintage-bild: unlimited-standardtryck, aldrig 1st edition/shadowless.
img, fallback, standard = fetch.card_images("Mewtwo 10/102 Base Set holo", DB)
check("mewtwo standard image", standard and "img.cardcorpus.com" in img, img)
check("mewtwo no 1st-ed fallback", fallback is None)
for title in ["Charizard 4/102 Base Set", "Clefable 1/64 Jungle",
              "Dark Raichu 83/82 Team Rocket", "Ampharos 1/111 Neo Genesis"]:
    img, _, standard = fetch.card_images(title, DB)
    check(f"vintage standard: {title[:24]}", standard and img, img)
check("variant note shadowless",
      fetch.variant_note("Mewtwo 10/102 shadowless") == "shadowless")
check("variant note 1st",
      fetch.variant_note("Charizard 1st edition") == "1st edition")
check("variant note none", fetch.variant_note("Mewtwo 10/102 holo") is None)
c = one("Mewtwo 10/102 Base Set holo shadowless", bid=800)
check("shadowless no exact price", c["diffPct"] is None
      and c["variantNote"] == "shadowless", c["cardmarket"])
check("shadowless image standard", c["cardImageStandard"]
      and "cardcorpus" in c["cardImage"])

# 17. Fraktprioritet = sidans ordning (störst underpris först).
# Mightyena-fallet: 3:a i listan (-100 %) men sen sluttid nåddes
# aldrig när prioriteten bara var sluttid bland exakt matchade.
def ship_card(title, diff, end, **kw):
    c = {"title": title, "diffPct": diff, "endDate": end,
         "normalPriceSek": 278, "kind": "ungraded", "suspect": None,
         "shippingSek": None, "pickupOnly": False,
         "shippingChecked": False, "id": hash(title) % 10**6}
    c.update(kw); return c

mightyena = ship_card("Mightyena 12/107 Deoxys", -100, "2026-12-16T20:58:00+01:00")
early_small = ship_card("Tidigt litet underpris", -50, "2026-12-16T18:05:00+01:00")
unmatched = ship_card("Omatchad tidig", None, "2026-12-16T18:01:00+01:00",
                      normalPriceSek=None)
todo = fetch.shipping_todo([early_small, unmatched, mightyena], 10)
check("shipping priority deal first", todo[0] is mightyena, [c["title"] for c in todo])
check("shipping priority unmatched last", todo[-1] is unmatched)
checked = ship_card("Redan kontrollerad", -100, "2026-12-16T19:00:00+01:00",
                    shippingChecked=True)
check("shipping checked not refetched",
      checked not in fetch.shipping_todo([checked, mightyena], 10))
known = ship_card("Känd frakt", -100, "2026-12-16T19:00:00+01:00", shippingSek=49)
check("shipping known not refetched",
      known not in fetch.shipping_todo([known], 10))

# 18. Aquapolis har V1=Holo H28 och V2=standard 40, ID-ordningen
# motsvarar inte TCGdex. Samma verifiering används av Vinted.
prods = [
    {"idProduct":275071, "name":"Tyranitar [Destructive Roar | Tail Slap | Gigacrush]", "idExpansion":1537},
    {"idProduct":275112, "name":"Tyranitar [Destructive Roar | Tail Slap | Gigacrush]", "idExpansion":1537},
    {"idProduct":275070, "name":"Umbreon", "idExpansion":1537},
    {"idProduct":275113, "name":"Umbreon", "idExpansion":1537},
]
cm = ({"tyranitar":prods[:2], "umbreon":prods[2:]},
      {275071:{"avg30":712.64,"trend":1386.28}, 275112:{"avg30":43.79,"trend":44.59,"avg30-holo":120,"trend-holo":128},
       275070:{"avg30":700},275113:{"avg30":70}}, None, {1537:prods})
m = fetch.match_by_number("Tyranitar 40/147 Aquapolis", cm, DB)
check("Tyranitar 40 verified id", m["idProduct"]==275112 and m["confidence"]=="exact" and m["avg30Eur"]==43.79, m)
m = fetch.match_by_number("Tyranitar 40/147 Aquapolis non-holo", cm, DB)
check("Tyranitar non-holo uses standard", m["avg30Eur"]==43.79, m)
m = fetch.match_by_number("Tyranitar 40/147 Aquapolis reverse holo", cm, DB)
check("Tyranitar reverse uses separate guide", m["avg30Eur"]==120 and m["finish"]=="reverse holo", m)
m = fetch.match_by_number("Tyranitar H28/H32 Aquapolis Holo", cm, DB)
check("Tyranitar H28 verified id", m["idProduct"]==275071 and m["confidence"]=="exact" and m["avg30Eur"]==712.64, m)
m = fetch.match_by_number("Tyranitar H28 Aquapolis", cm, DB)
check("Tyranitar standalone H28", m and m["idProduct"]==275071, m)
m = fetch.match_by_number("Tyranitar 40/147 Aquapolis holo", cm, DB)
check("Tyranitar ambiguous holo", m["confidence"]=="uncertain" and m["avg30Eur"] is None, m)
m = fetch.match_by_number("Umbreon 41/147 Aquapolis", cm, DB)
check("unverified duplicate no guessing", m["confidence"]=="uncertain" and m["idProduct"] is None and m["avg30Eur"] is None, m)
c = fetch.build([item("Umbreon 41/147 Aquapolis")],cm,11,DB)[0]
check("duplicate cannot fall back to another print", c["normalPriceSek"] is None and c["maxBidSek"] is None, c["cardmarket"])
check("direct PriceCharting 40",fetch.pricecharting_url("Tyranitar 40/147 Aquapolis",DB).endswith("/tyranitar-40"))

print("Alla tester gröna.")
