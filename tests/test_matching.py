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

# 8. Tin är en box (icke-singel, Robin 2026-12-19): category=box,
# kind=lot, inget värde/jämförelse.
c = one("Pokemon Crown Zenith Tin Galarian Moltres oöppnad", bid=900)
check("tin = box utan värde", c["category"] == "box" and c["kind"] == "lot"
      and c["diffPct"] is None and c["normalPriceSek"] is None
      and c["cardmarket"] is None, (c["category"], c["kind"]))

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
check("tradera url https", fetch.https_url(
    "http://www.tradera.com/item/1/2/x") == "https://www.tradera.com/item/1/2/x")
check("tradera url https kept", fetch.https_url(
    "https://www.tradera.com/item/1") == "https://www.tradera.com/item/1")
check("other http kept", fetch.https_url("http://example.com/x") == "http://example.com/x")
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
# Säljaromdöme: feedback/summary -> pos/neg 12 mån (+1 mån), ogiltigt=None.
check("feedback summary", fetch.parse_feedback_summary(
    {"lastMonth": {"totalPositive": 5, "totalNegative": 0},
     "lastSixMonth": {"totalPositive": 40, "totalNegative": 1},
     "lastTwelveMonth": {"totalPositive": 123, "totalNegative": 1}},
    "2026-12-19") == {"pos12": 123, "neg12": 1, "pos1": 5, "neg1": 0,
                      "fetchedAt": "2026-12-19"})
check("feedback invalid", fetch.parse_feedback_summary(
    {"lastTwelveMonth": {"totalPositive": -1}}) is None
    and fetch.parse_feedback_summary({}) is None)
_fb_cards = [{"sellerId": 202, "endDate": "2026-12-19T20:00:00"},
             {"sellerId": 202, "endDate": "2026-12-19T21:00:00"},
             {"sellerId": 101, "endDate": "2026-12-19T19:00:00"}]
_fb_calls = []
def _fb_fetch(sid):
    _fb_calls.append(sid)
    return {"lastTwelveMonth": {"totalPositive": 10, "totalNegative": 0}}
check("feedback enrich per seller", fetch.enrich_seller_feedback(
    _fb_cards, "id", "key", cache={}, fetcher=_fb_fetch) == 2
    and sorted(_fb_calls) == ["101", "202"]
    and all(c["sellerFeedback"]["pos12"] == 10 for c in _fb_cards))
check("feedback cache fresh no fetch", fetch.enrich_seller_feedback(
    _fb_cards, "id", "key",
    cache={sid: c["sellerFeedback"] for sid, c in
           zip(["202", "101"], [_fb_cards[0], _fb_cards[2]])},
    fetcher=lambda sid: (_ for _ in ()).throw(AssertionError)) == 0)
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
                    shippingChecked=True, imagesChecked=True)
check("shipping checked not refetched",
      checked not in fetch.shipping_todo([checked, mightyena], 10))
known = ship_card("Känd frakt", -100, "2026-12-16T19:00:00+01:00", shippingSek=49,
                  imagesChecked=True)
check("shipping known not refetched",
      known not in fetch.shipping_todo([known], 10))
# Samma detalj-anrop ger alla säljarbilder: kort vars bilder inte
# kontrollerats hämtas även om frakten redan är känd/kontrollerad.
no_images = ship_card("Saknar bilder", -100, "2026-12-16T19:00:00+01:00",
                      shippingSek=49, shippingChecked=True)
check("images unchecked refetched for photos",
      no_images in fetch.shipping_todo([no_images], 10))

# 17c. Detaljtak 1200/körning (Robin 2026-12-19: alla bilder ska
# dyka upp vid bläddring; tak 180 räckte inte för ~7200 annonser
# när bara några körningar landar per dygn) + 429 avbryter direkt.
import urllib.error as _ue
_calls = []
def _rate_limited(req, timeout=None):
    import time as _t; _t.sleep(0.05)
    _calls.append(req.full_url)
    raise _ue.HTTPError(req.full_url, 429, "Too Many", None, None)
_orig_urlopen = fetch.urllib.request.urlopen
fetch.urllib.request.urlopen = _rate_limited
try:
    _cards = [ship_card(f"429-kort {i}", -10, "2026-12-19T20:00:00+01:00")
              for i in range(50)]
    fetch.enrich_shipping(_cards, "id", "key")
finally:
    fetch.urllib.request.urlopen = _orig_urlopen
check("429 aborts detail fetch", len(_calls) <= 10, len(_calls))

# 17b. Alla säljarbilder ur ItemResponse: största formatet per bild.
# Traderas riktiga format (live-data 2026-12-19, Pinsir 9/64):
# images/preview/thumbs/minithumb per foto — varje format blev förut
# ett eget "foto" och bläddringen visade suddiga varianter.
imgs = fetch.parse_seller_images({
    "detailedImageLinks": [
        {"url": "https://img.tradera.net/images/895/aaa.jpg", "format": "images"},
        {"url": "https://img.tradera.net/preview/895/aaa.jpg", "format": "preview"},
        {"url": "https://img.tradera.net/thumbs/895/aaa.jpg", "format": "thumbs"},
        {"url": "https://img.tradera.net/minithumb/895/aaa.jpg", "format": "minithumb"},
        {"url": "https://img.tradera.net/preview/895/bbb.jpg", "format": "preview"},
        {"url": "https://img.tradera.net/images/895/bbb.jpg", "format": "images"},
        {"url": "https://evil.example/images/895/ccc.jpg", "format": "images"}],
    "imageLinks": ["http://img.tradera.net/thumbs/895/aaa.jpg",
                   "https://img.tradera.net/thumbs/895/ddd.jpg"],
    "thumbnailLink": "https://img.tradera.net/thumbs/895/aaa.jpg"})
check("seller images all, largest per photo", imgs == [
    "https://img.tradera.net/images/895/aaa.jpg",
    "https://img.tradera.net/images/895/bbb.jpg",
    "https://img.tradera.net/images/895/ddd.jpg"], imgs)
# Redan sparad förorenad cache (samma foto i 4 format) rensas likadant.
check("seller images polluted cache cleaned", fetch.parse_seller_images(
    {"imageLinks": [
        "https://img.tradera.net/images/895/aaa.jpg",
        "https://img.tradera.net/preview/895/aaa.jpg",
        "https://img.tradera.net/thumbs/895/aaa.jpg",
        "https://img.tradera.net/minithumb/895/aaa.jpg"]}) ==
    ["https://img.tradera.net/images/895/aaa.jpg"])
# Ensam thumbnail uppgraderas till skarpa images-formatet
# (sålda-arkivet visade suddig bild, Robin 2026-12-19).
check("seller images thumbnail fallback sharp", fetch.parse_seller_images(
    {"thumbnailLink": "https://img.tradera.net/thumbs/9/x.jpg"}) ==
    ["https://img.tradera.net/images/9/x.jpg"])
check("sold record thumbnail sharp", fetch.sold_record(
    {"id": 1, "title": "Pikachu", "thumbnail":
     "https://img.tradera.net/minithumb/9/x.jpg"})["thumbnail"] ==
    "https://img.tradera.net/images/9/x.jpg")
check("seller images none", fetch.parse_seller_images({}) == [])

# 18. Slutpriser ur pricing/sold-items: merge + 14-dagarsrensning.
now = datetime.now(fetch.TZ)
prev = {"1": {"soldPriceSek": 100, "bidCount": 3,
              "endDate": (now - timedelta(days=20)).isoformat()},
        "2": {"soldPriceSek": 200, "bidCount": 5,
              "endDate": (now - timedelta(days=1)).isoformat()}}
merged = fetch.merge_final_prices(prev, [
    {"itemId": 3, "soldPrice": 350, "bidCount": 9,
     "endDate": now.isoformat()},
    {"itemId": None, "soldPrice": 1},
    {"itemId": 4, "soldPrice": None}], now)
check("final prices merge", merged.get("3", {}).get("soldPriceSek") == 350
      and merged.get("2", {}).get("soldPriceSek") == 200, merged)
check("final prices prune 14d", "1" not in merged and "4" not in merged, merged)

# 18b. Sålda-arkiv: alla sålda sparas, slutpris uppdateras, osålda rensas.
ended_card = {"id": 10, "title": "Pinsir 9/64", "url": "https://www.tradera.com/item/1/10/x",
              "endDate": now.isoformat(), "kind": "ungraded", "currentPriceSek": 100,
              "bidCount": 3, "shippingSek": 49, "seller": "s1",
              "normalPriceSek": 237, "maxBidSek": 126,
              "cardmarket": {"name": "Pinsir", "setName": "Jungle",
                             "cardNumber": "9/64", "idProduct": 1,
                             "confidence": "exact", "trendEur": 29.04}}
arch = fetch.merge_sold_archive(
    [{"id": 11, "title": "Gammal", "endDate": (now - timedelta(days=60)).isoformat(),
      "finalPriceSek": 500, "finalBidCount": 9},
     {"id": 12, "title": "Osåld", "endDate": (now - timedelta(days=20)).isoformat()}],
    [ended_card],
    {"10": {"soldPriceSek": 180, "bidCount": 7, "endDate": now.isoformat()},
     "13": {"soldPriceSek": 90, "bidCount": 2,
            "endDate": (now - timedelta(days=1)).isoformat()}}, now)
by_id = {r["id"]: r for r in arch}
check("sold archive final price updated", by_id[10]["finalPriceSek"] == 180
      and by_id[10]["finalBidCount"] == 7 and by_id[10]["title"] == "Pinsir 9/64"
      and by_id[10]["cardmarket"]["name"] == "Pinsir", by_id.get(10))
check("sold archive keeps old sold forever", by_id[11]["finalPriceSek"] == 500, by_id)
check("sold archive prunes unsold pending", 12 not in by_id, by_id)
check("sold archive seeds finalPriceOnly", by_id[13].get("finalPriceOnly") is True
      and by_id[13]["finalPriceSek"] == 90, by_id.get(13))
# Andra körningen: väntande post får slutpris, full data behålls.
arch2 = fetch.merge_sold_archive(
    [{"id": 10, "title": "Pinsir 9/64", "endDate": now.isoformat(),
      "currentPriceSek": 100}], [],
    {"10": {"soldPriceSek": 210, "bidCount": 8, "endDate": now.isoformat()}}, now)
check("sold archive pending gets final later",
      arch2[0]["finalPriceSek"] == 210 and arch2[0]["title"] == "Pinsir 9/64", arch2)
# Månadsfiler + index skrivs och läses tillbaka.
import tempfile
with tempfile.TemporaryDirectory() as td:
    root = fetch.Path(td)
    idx = fetch.write_sold_archive(arch, now, root=root)
    back = fetch.previous_sold_records(root=root)
    check("sold archive month files roundtrip",
          idx["total"] == len(arch) and len(back) == len(arch)
          and idx["withFinalPrice"] == 3 and idx["pending"] == 0, idx)

# 18c. Bara sålda med bud + verifierat slutpris.
nobid = fetch.merge_sold_archive([], [
    {"id": 20, "title": "Utan bud", "endDate": now.isoformat(), "bidCount": 0},
    {"id": 21, "title": "Med bud", "endDate": now.isoformat(), "bidCount": 2,
     "currentPriceSek": 50, "kind": "ungraded",
     "cardmarket": {"name": "Pikachu", "cardNumber": "6/12",
                    "idProduct": 99, "confidence": "exact"}}],
    {"20": {"soldPriceSek": 10, "bidCount": 0, "endDate": now.isoformat()},
     "21": {"soldPriceSek": 80, "bidCount": 3, "endDate": now.isoformat()},
     "22": {"soldPriceSek": 10, "bidCount": 0, "endDate": now.isoformat()}}, now)
check("sold archive only with bids", [r["id"] for r in nobid] == [21]
      and nobid[0]["finalVerified"] is True, nobid)
wrong = fetch.merge_sold_archive([], [
    {"id": 23, "title": "Fel pris", "endDate": now.isoformat(), "bidCount": 5,
     "currentPriceSek": 500, "kind": "ungraded", "normalPriceSek": 600,
     "cardmarket": {"name": "Pikachu", "cardNumber": "6/12",
                    "idProduct": 99, "confidence": "exact"}}],
    {"23": {"soldPriceSek": 100, "bidCount": 6, "endDate": now.isoformat()}}, now)
check("sold archive flags final under last bid",
      wrong[0].get("finalVerified") is None
      and "under sista" in (wrong[0].get("finalFlag") or ""), wrong)

# 18d. Berikning av äldre minimala sålda-poster från Tradera-detalj.
class _HttpErr(Exception):
    def __init__(self, code): self.code = code
def fake_item(rec):
    if rec["id"] == 31:
        raise _HttpErr(404)
    return {"id": rec["id"], "shortDescription": "Pikachu 6/12",
            "thumbnailLink": "https://img.tradera.net/thumbs/1/p.jpg",
            "imageLinks": ["https://img.tradera.net/images/1/p.jpg"],
            "seller": {"id": 7, "alias": "saljare"},
            "shippingOptions": [{"cost": 49, "shippingProviderId": 1}],
            "endDate": rec["endDate"]}
minimal = [
    {"id": 30, "url": "https://www.tradera.com/item/30",
     "endDate": now.isoformat(), "finalPriceOnly": True,
     "finalPriceSek": 89, "finalBidCount": 1},
    {"id": 31, "url": "https://www.tradera.com/item/31",
     "endDate": now.isoformat(), "finalPriceOnly": True,
     "finalPriceSek": 50, "finalBidCount": 2}]
done, failed = fetch.enrich_sold_records(minimal, "id", "key",
                                         fetch_item=fake_item)
check("sold enrich fills title/image/seller", done == 1 and failed == 1
      and minimal[0]["title"] == "Pikachu 6/12"
      and minimal[0]["thumbnail"].endswith("/images/1/p.jpg")
      and minimal[0]["seller"] == "saljare"
      and minimal[0]["finalPriceSek"] == 89
      and not minimal[0].get("finalPriceOnly"), minimal)
cleaned = fetch.merge_sold_archive(minimal, [], {}, now)
check("sold enrich failed minimal pruned",
      [r["id"] for r in cleaned] == [30], cleaned)

# 18e. Sista bud = slutpris (Robin 2026-12-19: sista bud stämde ej).
sync = fetch.merge_sold_archive([], [
    {"id": 40, "title": "Pikachu 6/12", "endDate": now.isoformat(),
     "bidCount": 2, "currentPriceSek": 50, "kind": "ungraded",
     "normalPriceSek": 200,
     "cardmarket": {"name": "Pikachu", "cardNumber": "6/12",
                    "idProduct": 99, "confidence": "exact"}}],
    {"40": {"soldPriceSek": 180, "bidCount": 7,
            "endDate": now.isoformat()}}, now)
check("sista bud synkas till slutpris", sync[0]["currentPriceSek"] == 180
      and sync[0]["bidCount"] == 7 and sync[0]["lastKnownBidSek"] == 50
      and sync[0]["lastKnownBidCount"] == 2
      and sync[0]["finalVerified"] is True, sync)
# Flaggan final<snapshot överlever synken.
check("flagga kvar efter synk", wrong[0]["currentPriceSek"] == 100
      and wrong[0]["lastKnownBidSek"] == 500
      and "under sista" in (wrong[0].get("finalFlag") or ""), wrong)
# Väntande utan slutpris (titel utan "pokemon") fylls från detalj.
pending = [{"id": 41, "title": "Pikachu 6/12", "endDate": now.isoformat(),
            "bidCount": 3, "currentPriceSek": 60, "kind": "ungraded",
            "cardmarket": {"name": "Pikachu", "cardNumber": "6/12",
                           "idProduct": 99, "confidence": "exact"}},
           {"id": 42, "title": "Pågående", "endDate": (now + timedelta(days=1)).isoformat(),
            "bidCount": 1, "currentPriceSek": 10}]
filled = fetch.fill_pending_finals(
    pending, "id", "key", now=now,
    fetch_item=lambda rec: {"maxBid": 210, "nextBid": 220,
                            "totalBids": 9, "endDate": rec["endDate"]})
check("väntande slutpris från detalj, ej nextBid", filled == 1
      and pending[0]["finalPriceSek"] == 210
      and pending[0]["finalBidCount"] == 9
      and "finalPriceSek" not in pending[1], pending)
# build: nextBid är aldrig sista bud när bud finns.
nb = fetch.build([{"id": 43, "shortDescription": "Pikachu 6/12",
                   "nextBid": 220, "bidCount": 4,
                   "endDate": now.isoformat()}], None, 11.0, DB)
check("nextBid ej sista bud", nb[0]["currentPriceSek"] is None, nb)
nb0 = fetch.build([{"id": 44, "shortDescription": "Pikachu 6/12",
                    "nextBid": 50, "bidCount": 0,
                    "endDate": now.isoformat()}], None, 11.0, DB)
check("utan bud visas utropspris", nb0[0]["currentPriceSek"] == 50, nb0)

# 19. Manuellt matchningsindex: setdb-kort -> Cardmarket-produkt/pris.
idx = fetch.build_manual_index(fake_cm(), DB)
check("manual index charizard", "base1|4" in idx["cards"]
      and idx["cards"]["base1|4"][0] == "Charizard", idx["cards"].get("base1|4"))
check("manual index price", idx["cards"]["base1|4"][4] is not None
      or idx["cards"]["base1|4"][5] is not None, idx["cards"]["base1|4"])

# 20. Promo-mappning (cmProducts) + Dark Charizard-duplikat exakt.
promo_set = {"id": "basep", "name": "Wizards Black Star Promos",
             "official": 53, "cmExpansion": 1607, "cmCoverage": 0.98,
             "cards": [["1", "Pikachu"], ["4", "Pikachu"], ["27", "Pikachu"]],
             "cmProducts": {"4": 275423, "27": 275446}}
promo_cm = ({}, {}, None, {1607: [
    {"idProduct": 275420, "name": "Pikachu [Growl | Thundershock]"},
    {"idProduct": 275423, "name": "Pikachu [Recharge | Thunderbolt]"},
    {"idProduct": 275446, "name": "Pikachu [Thundershock | Agility]"}]})
prod, exact, _ = fetch.product_for_card(promo_set, "4", "Pikachu", promo_cm)
check("wizards pikachu 4 exact product", exact and prod["idProduct"] == 275423, prod)
prod, exact, _ = fetch.product_for_card(promo_set, "27", "Pikachu", promo_cm)
check("wizards pikachu 27 exact product", exact and prod["idProduct"] == 275446, prod)
check("compact lvx", fetch.compact("Dialga LV.X") == "dialga"
      and fetch.compact("Pikachu Lv.15") == "pikachu")

# 21. Budhistorik: punkt vid ändring, ingen dubblett vid stillastående.
hist_cards = [{"id": 9, "currentPriceSek": 120, "bidCount": 4}]
prev_hist = {9: [{"t": (now - timedelta(minutes=30)).isoformat(),
                  "priceSek": 100, "bidCount": 3}]}
fetch.attach_bid_history(hist_cards, prev_hist, now)
check("bid history appends change", len(hist_cards[0]["bidHistory"]) == 2
      and hist_cards[0]["bidHistory"][-1]["priceSek"] == 120, hist_cards)
fetch.attach_bid_history(hist_cards, {9: hist_cards[0]["bidHistory"]}, now)
check("bid history no duplicate", len(hist_cards[0]["bidHistory"]) == 2, hist_cards)

print("Alla tester gröna.")

# 22. PriceCharting-sökning: namn + nummer, finish rätt.
# Robins exempel: hela rubriken ska inte sökas.
check("pc beautifly", fetch.pricecharting_query(
    "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices", DB)
    == "Beautifly 219/217")
check("pc reverse", fetch.pricecharting_query(
    "Eevee 133/203 Evolving Skies reverse holo", DB)
    == "Eevee 133/203 reverse holo")
check("pc holo utelämnas", fetch.pricecharting_query(
    "Charizard 4/102 Base Set Holo", DB) == "Charizard 4/102")
check("pc non-holo", fetch.pricecharting_query(
    "Blastoise 2/102 non-holo", DB) == "Blastoise 2/102 non-holo")
check("pc shadowless psa", fetch.pricecharting_query(
    "Charizard 4/102 shadowless PSA 10", DB)
    == "Charizard 4/102 shadowless PSA 10")
check("pc url direkt", fetch.pricecharting_url(
    "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices", DB)
    == "https://www.pricecharting.com/game/pokemon-ascended-heroes/"
       "beautifly-219")
# Symboler översätts, skickas aldrig råa (Robins Mew Gold Star:
# Cardmarket/setdb "Mew ☆ δ/Δ" sökte "Mew ☆ Δ 101/101", produkten
# heter "Mew [Gold Star] #101").
check("pc mew gold star", fetch.pricecharting_query(
    "Mew Gold Star 101/101 Dragon Frontiers", DB)
    == "Mew Gold Star 101/101")
check("pc mew symboler", fetch.pricecharting_query(
    "Mew ☆ Δ 101/101 Dragon Frontiers", DB)
    == "Mew Gold Star 101/101")
check("pc name gold/delta", fetch.pc_name("Mew ☆ δ") == "Mew Gold Star"
      and fetch.pc_name("Charizard ☆ δ") == "Charizard Gold Star"
      and fetch.pc_name("Espeon ★") == "Espeon Gold Star"
      and fetch.pc_name("Mew Gold Star ☆") == "Mew Gold Star")
check("pc name prism", fetch.pc_name("Arceus ◇") == "Arceus Prism Star"
      and fetch.pc_name("Dialga ♢") == "Dialga Prism Star")
check("pc prism rubrik", fetch.pricecharting_query(
    "Arceus ◇ 96/131 Forbidden Light", DB)
    == "Arceus Prism Star 96/131")
check("pc name kön/delta", fetch.pc_name("Nidoran♂ δ") == "Nidoran M"
      and fetch.pc_name("Nidoran ♀") == "Nidoran F"
      and fetch.pc_name("Pikachu δ") == "Pikachu")
# Robin: säger rubriken inte 1st edition/reverse holo ska de
# alternativen uteslutas. PriceChartings sökfilter
# exclude-variants=true döljer alla variantprodukter, så det
# sätts bara när annonsen inte självt är en variant.
# Säkert identifierat kort + känt set = direktlänk till produkten
# (Robins Gengar 11/110 Legendary Collection), ingen sökning alls.
check("pc direkt gengar", fetch.pricecharting_url(
    "Pokémonkort Gengar 11/110 Legendary Collection Holo", DB)
    == "https://www.pricecharting.com/game/"
       "pokemon-legendary-collection/gengar-11")
check("pc direkt reverse", fetch.pricecharting_url(
    "Gengar 11/110 Legendary Collection reverse holo", DB)
    .endswith("/gengar-reverse-holo-11"))
check("pc direkt shining/celebi/unlimited",
      fetch.pricecharting_url(
          "Shining Charizard 107/105 Holo Neo Destiny Pokemonkort", DB)
      .endswith("/pokemon-neo-destiny/shining-charizard-107")
      and fetch.pricecharting_url("Celebi 145/144 Skyridge", DB)
      .endswith("/pokemon-skyridge/celebi-145")
      and fetch.pricecharting_url(
          "Celebi 145/144 Skyridge reverse holo", DB)
      .endswith("/pokemon-skyridge/celebi-reverse-holo-145")
      and fetch.pricecharting_url(
          "Charizard 4/102 Base Set unlimited holo", DB)
      .endswith("/pokemon-base-set/charizard-4"))
check("pc direkt varianter",
      fetch.pricecharting_url(
          "Charizard 4/102 Base Set 1st edition", DB)
      .endswith("/charizard-1st-edition-4")
      and fetch.pricecharting_url("Charizard 4/102 shadowless PSA 10", DB)
      .endswith("/charizard-shadowless-4")
      and fetch.pricecharting_url(
          "Mew Gold Star 101/101 Dragon Frontiers", DB)
      .endswith("/pokemon-dragon-frontiers/mew-gold-star-101")
      and fetch.pricecharting_url(
          "Umbreon 64/116 Plasma Freeze non-holo", DB)
      .endswith("/pokemon-plasma-freeze/umbreon-non-holo-64"))
check("pc direkt set-undantag",
      fetch.pricecharting_url(
          "Flareon TG01/TG30 Brilliant Stars Trainer Gallery", DB)
      .endswith("/pokemon-brilliant-stars/flareon-tg01")
      and fetch.pricecharting_url(
          "Charizard GX SV49/SV94 Hidden Fates Shiny Vault", DB)
      .endswith("/pokemon-hidden-fates/charizard-gx-sv49")
      and fetch.pricecharting_url(
          "Blaine's Charizard 2/132 Gym Challenge", DB)
      .endswith("/pokemon-gym-challenge/blaine's-charizard-2")
      and fetch.pricecharting_url(
          "Reshiram & Charizard GX 20/214 Unbroken Bonds", DB)
      .endswith("/reshiram-&-charizard-gx-20"))
# Osäkerhet = sökfallback: promo-set, stamped, utländskt tryck,
# vintage non-holo (basprodukten), nytrycksord mot annat set.
check("pc fallback promo/stamped/utländsk",
      "search-products" in fetch.pricecharting_url("Pikachu SVP 85", DB)
      and "exclude-variants=true" in fetch.pricecharting_url(
          "Pikachu SVP 85", DB)
      and "search-products" in fetch.pricecharting_url(
          "Gengar 11/110 Legendary Collection stamped", DB)
      and "search-products" in fetch.pricecharting_url(
          "Gengar 11/110 Legendary Collection Japanese", DB)
      and "search-products" in fetch.pricecharting_url(
          "Muk 28/62 Fossil non-holo", DB)
      and "search-products" in fetch.pricecharting_url(
          "Charizard 4/102 Classic Collection", DB))
check("pc ingen exclude reverse",
      "exclude-variants" not in fetch.pricecharting_url(
          "Eevee 133/203 Evolving Skies reverse holo", DB))
check("pc ingen exclude 1st",
      "exclude-variants" not in fetch.pricecharting_url(
          "Shining Charizard 107/105 1st edition Neo Destiny", DB))
check("pc ingen exclude shadowless/non-holo",
      "exclude-variants" not in fetch.pricecharting_url(
          "Charizard 4/102 shadowless", DB)
      and "exclude-variants" not in fetch.pricecharting_url(
          "Blastoise 2/102 non-holo", DB))
check("pc ingen exclude gold/prism",
      "exclude-variants" not in fetch.pricecharting_url(
          "Mew Gold Star 101/101 Dragon Frontiers", DB)
      and "exclude-variants" not in fetch.pricecharting_url(
          "Mew 101/101 Dragon Frontiers", DB)
      and "exclude-variants" not in fetch.pricecharting_url(
          "Arceus ◇ 96/131 Forbidden Light", DB))
check("pc name övriga symboler",
      fetch.pc_name("Flabébé") == "Flabebe"
      and fetch.pc_name("Poké Ball") == "Poke Ball"
      and fetch.pc_name("Farfetch’d") == "Farfetch'd"
      and fetch.pc_name("Type: Null") == "Type Null"
      and fetch.pc_name("Unown [A]") == "Unown A"
      and fetch.pc_name("Unown !") == "Unown !"
      and fetch.pc_name("Miracle Sphere α") == "Miracle Sphere Alpha"
      and fetch.pc_name("ナッシー[Exeggutor]") == "Exeggutor"
      and fetch.pc_name("Arceus & Dialga & Palkia GX")
      == "Arceus & Dialga & Palkia GX")

# Vinted ska ha samma PriceCharting-logik som Tradera (Robin
# 2026-12-18): Vinted-rubriker bär katalogsuffix (", varumärke:
# Pokémon, skick: ..., 28.31 kr") som läckte in i sökningen för
# kort utan nummerfraktion/matchning. Suffixet klipps i både
# fetch.py och assets/pricecharting.js.
check("pc vinted suffix nummer",
      fetch.pricecharting_query(
          "Azumarill 2/111 Holo Neo Genesis Pokémon, varumärke: "
          "Pokémon, skick: Tillfredsställande, 122.46 kr, 136.08 kr",
          DB) == "Azumarill 2/111")
check("pc vinted suffix utan nummer",
      fetch.pricecharting_query(
          "Massa Pokémon kort, varumärke: Pokémon, skick: Ny utan "
          "prislapp, 30.00 kr, 39.00 kr", DB) == "Massa")
check("pc vinted suffix reverse",
      fetch.pricecharting_query(
          "Celebi 145/144 Skyridge reverse holo, varumärke: Pokémon, "
          "skick: Mycket bra, 160.20 kr, 175.71 kr", DB)
      == "Celebi 145/144 reverse holo"
      and "exclude-variants" not in fetch.pricecharting_url(
          "Celebi 145/144 Skyridge reverse holo, varumärke: Pokémon, "
          "skick: Mycket bra, 160.20 kr, 175.71 kr", DB))
check("pc vinted suffix direkt",
      fetch.pricecharting_url(
          "Celebi 145/144 Skyridge, varumärke: Pokémon, skick: "
          "Mycket bra, 160.20 kr, 175.71 kr", DB)
      .endswith("/pokemon-skyridge/celebi-145"))
check("pc vinted parentesnummer",
      fetch.pricecharting_url(
          "Pokemon Team Rocket's Raticate - DRI (292/182), "
          "varumärke: Pokémon, skick: Ny utan prislapp, 64.34 kr, "
          "75.06 kr", DB)
      .endswith("/pokemon-destined-rivals/team-rocket's-raticate-292")
      or "Raticate" in fetch.pricecharting_query(
          "Pokemon Team Rocket's Raticate - DRI (292/182), "
          "varumärke: Pokémon, skick: Ny utan prislapp, 64.34 kr, "
          "75.06 kr", DB))

# 23. Cardmarket-länk: matchad produkt direkt via idProduct.
check("cm url helper engelska", fetch.cardmarket_product_url(123456)
      == "https://www.cardmarket.com/en/Pokemon/Products?idProduct=123456&language=1")
check("cm english url", fetch.cardmarket_english_url(
      "https://www.cardmarket.com/en/Pokemon/Products/Singles/X/Y")
      .endswith("?language=1")
      and fetch.cardmarket_english_url("https://x/?language=3")
      == "https://x/?language=3")
c = one("Charizard 4/102 Base Set holo", bid=3000)
check("cm url in match", c["cardmarket"].get("cardmarketUrl")
      == "https://www.cardmarket.com/en/Pokemon/Products?idProduct=1&language=1",
      c["cardmarket"])

# 24. Avvikelsekontroll trend/30-dagars.
# Robins Rayquaza EX 60/108: trend 0,02 (trasig), avg30 103,68,
# frakt 49, kurs ~11,34 -> värde 1175, maxbud 821 behålls.
check("basis trasig trend ignoreras",
      fetch.price_basis_eur(0.02, 103.68) == (103.68, False))
check("basis trasig avg30 ignoreras",
      fetch.price_basis_eur(103.68, 0.02) == (103.68, False))
check("basis >10x osäkert",
      fetch.price_basis_eur(5.0, 80.0) == (None, True)
      and fetch.price_basis_eur(80.0, 5.0) == (None, True))
check("basis normal avg30 först",
      fetch.price_basis_eur(90.0, 103.68) == (103.68, False))
check("basis enstaka/billigt",
      fetch.price_basis_eur(None, 12.0) == (12.0, False)
      and fetch.price_basis_eur(0.05, 0.04) == (0.04, False)
      and fetch.price_basis_eur(None, None) == (None, False))
normal = round(103.68 * 11.34)
check("rayquaza maxbud 821",
      normal == 1176 or normal == 1175, normal)
check("rayquaza maxbud exakt",
      fetch.max_bid(1175, 49) == 821, fetch.max_bid(1175, 49))

# 25. Utländska tryck: tyska/franska m.fl. får inte exakt engelskt pris.
check("foreign tyska/franska",
      bool(fetch.FOREIGN_RE.search("Charizard 4/102 Base Set german"))
      and bool(fetch.FOREIGN_RE.search("Dracaufeu 4/102 français"))
      and bool(fetch.FOREIGN_RE.search("Charizard 4/102 tyskt kort"))
      and bool(fetch.FOREIGN_RE.search("Charizard 4/102 fransk version"))
      and not fetch.FOREIGN_RE.search("Charizard 4/102 Base Set holo"))
c = one("Charizard 4/102 Base Set german", bid=3000)
check("foreign german osäker", c["cardmarket"]["confidence"] != "exact"
      or not c.get("normalPriceSek"), c["cardmarket"])

# 26. Auto-matchning namn+nummer-dubbelkontroll (Robin 2026-12-18,
# gäller Tradera + Vinted via samma fetch.match_by_number).
# Manuella listan gav oftast två alternativ där bara ett matchade
# namn+nummer. Nu auto när dubbelkontrollen är entydig, annars
# fortfarande osäkert (variant/nytryck/utländskt/flera alternativ).
r = fetch.resolve_card("Oricorio ex - 018/080", DB)
check("auto namn+nummer fel nämnare", r and r["method"] == "name+number"
      and r["set"]["name"] == "Phantasmal Flames", r)
r = fetch.resolve_card("Pokémon Eevee #173 Promo", DB)
check("auto namn+#nummer promo", r and r["method"] == "name+number"
      and r["set"]["id"] == "svp", r)
check("auto affix avvisas",
      fetch.resolve_card("Mega Absol EX Pokémonkort 038/063", DB) is None
      and fetch.resolve_card("Ice Rider Calyrex VMAX - 045/122", DB) is None
      and fetch.resolve_card("Cynthia's Gabite 089/193", DB) is None)
check("auto birthday pikachu avvisas",
      fetch.resolve_card("Birthday Pikachu – Promo #24", DB) is None)
r = fetch.resolve_card("Pikachu Gold Star 104/110 – 2006", DB)
check("auto gold star namn", r and r["name"] == "Pikachu Star"
      and r["set"]["name"] == "Holon Phantoms", r)
check("foreign script/kod",
      bool(fetch.FOREIGN_RE.search("Pikachu 皮卡丘 034/103"))
      and bool(fetch.FOREIGN_RE.search("Kyogre m1S KO 016/063"))
      and bool(fetch.FOREIGN_RE.search("Heracross M6 JP 001/076")))
# Sekvensjustering: Aquapolis-blocket pekar entydigt trots
# totalratio <90 % (H-kort/Crystal-dubbletter), promo-set med
# låg ratio förblir overifierade.
aq = DB["by_id"]["ecard2"]
aq_cm = ({}, {}, None, {1537: [
    {"idProduct": 1000 + i, "name": n, "idExpansion": 1537}
    for i, (_lid, n) in enumerate(aq["cards"])]})
# Bygg expansion i setordning med H-dubbletter insprängda i början
# så totalration sjunker men blocket runt kort 1 förblir långt.
prods = ([{"idProduct": 9000 + i, "name": n, "idExpansion": 1537}
          for i, (_lid, n) in enumerate(aq["cards"][:20])]
         + [{"idProduct": 1000 + i, "name": n, "idExpansion": 1537}
            for i, (_lid, n) in enumerate(aq["cards"])])
aq_cm = ({}, {}, None, {1537: prods})
fetch._ALIGN_CACHE.clear()
prod, exact, _ = fetch.product_for_card(aq, "1", "Ampharos", aq_cm)
check("auto alignment långt block", exact and prod is not None, prod)
# Nytrycksord som bekräftar setet vs pekar på annat set.
def fake_30th():
    prods = [{"idProduct": 907619, "name": "Victini [x]",
              "idExpansion": 6601},
             {"idProduct": 279624, "name": "Gengar [x]",
              "idExpansion": 1569}] + [
             {"idProduct": i, "name": "Pikachu ex [x]", "idExpansion": 6601}
             for i in (907660, 907661, 907756, 907757)]
    price = {907619: {"trend": 1.05, "avg30": 1.11},
             279624: {"trend": 368.78, "avg30": 387.37}}
    by_name = {}
    for p in prods:
        by_name.setdefault(fetch.norm(p["name"].split("[")[0]), []).append(p)
    by_exp = collections.defaultdict(list)
    for p in prods:
        by_exp[p["idExpansion"]].append(p)
    return by_name, price, None, by_exp

m = fetch.match_by_number("Victini 013/128, 30th", fake_30th(), DB)
check("auto 30th bekräftar set", m and m["confidence"] == "exact"
      and m["avg30Eur"] == 1.11, m)
m = fetch.match_by_number("Gengar 94/102 Holo 30th Classic Collection",
                          fake_30th(), DB)
check("classic collection förblir osäker",
      m and m["confidence"] == "uncertain" and m["avg30Eur"] is None, m)

# Salamence LV.X 98/99 Arceus saknades i manual_index (Robin
# 2026-12-18): live-indexet var genererat före auto-matchningen, och
# syskonen Zapdos G/Porygon-Z G/Beedrill G tappades för att
# Cardmarkets identitetsparentes [G] klipptes som attackparentes.
check("cm_base_name G", fetch.compact(fetch.cm_base_name(
    "Zapdos [G] Lv.60 [Charge Beam | Lightning Strike]")) == "zapdosg")
check("cm_base_name E4", fetch.compact(fetch.cm_base_name(
    "Bronzong [4] Lv.54 [Hand Refresh]")) == "bronzonge4")
check("cm_base_name attacker bort", fetch.compact(fetch.cm_base_name(
    "Salamence LV.X [Double Fall | Steam Blast]")) == "salamence")
check("compact Nidoran kön", fetch.compact("Nidoran♂")
      == fetch.compact(fetch.cm_base_name("Nidoran [M] [Horn Hazard]")))
pl4 = DB["by_id"]["pl4"]
def cm_name(name):
    for suf in (" G", " GL", " FB", " C"):
        if name.endswith(suf):
            return f"{name[:-len(suf)]} [{suf.strip()}] Lv.60 [Attack]"
    return f"{name} [Attack]"
pl4_prods = [{"idProduct": 5000 + i, "name": cm_name(n), "idExpansion": 1565}
             for i, (_lid, n) in enumerate(pl4["cards"])]
pl4_price = {p["idProduct"]: {"trend": 33.53, "avg30": 44.68}
             for p in pl4_prods}
pl4_cm = ({}, pl4_price, None, {1565: pl4_prods})
fetch._ALIGN_CACHE.clear()
idx = fetch.build_manual_index(pl4_cm, {"sets": [pl4]})["cards"]
check("manual_index Salamence LV.X 98", "pl4|98" in idx, sorted(idx)[:5])
check("manual_index Zapdos G 12", "pl4|12" in idx)
check("manual_index Beedrill G 53", "pl4|53" in idx)

# 30th Classic Collection (Robin 2026-12-18): nytrycken bär
# originalets tryckta nummer + Pikachu-30-ikonen, så "Lugia
# 149/147 Holo 30th Classic Collection" är 029/30-nytrycket, inte
# Aquapolis-originalet (fel pris 3 178 kr i söken). Kort vars namn
# också finns i huvudsetet (samma expansion) tappades dessutom ur
# manual_index för att namnet inte var unikt.
for title, set_id, lid in [
        ("Lugia 149/147 Holo 30th Classic Collection Pokemon",
         "30th-c", "029"),
        ("Lugia 149/147 Holo 30th", "30th-c", "029"),
        ("Gengar 94/102 Holo 30th Classic Collection", "30th-c", "018"),
        ("Charizard 4/102 30th Classic Collection", "30th-c", "001"),
        ("Blastoise 2/102 Celebrations Classic Collection",
         "cel25cc", "CC001"),
        ("Lugia 149/147 Aquapolis", "ecard2", "149"),
        ("Lycanroc 138/128, 30th", "30th", "138")]:
    r = fetch.resolve_card(title, DB)
    check(f"classic-reprint {title}",
          r and r["set"]["id"] == set_id and r["localId"] == lid, r)
# Vinted 2026-12-20: "Pikachu 10/30- 30th Celebration" matchades
# exakt mot Classic-Pikachu 014/30 (395 kr mot 15 kr pris) för att
# namnet var unikt i classic-setet. Nämnaren 30 är classic-setets
# egen, så täljaren måste vara kortets nummer; 14/30 är rätt.
for title in ["Pikachu 10/30- 30th Celebration",
              "Pikachu 16/30- 30th Celebration",
              "Pikachu 30/30- 30th Celebration"]:
    r = fetch.resolve_card(title, DB)
    check(f"classic fel nummer {title}",
          not r or r["method"] != "classic-reprint", r)
# Robin 2026-12-21: Pikachu 14/30 är OCKSÅ huvudsetets
# Pikachu-delset (036/128 bär ikonen 14/30). Utan orden
# classic collection är det tvetydigt mot Classic-nytrycket
# 014/30 (original 58/102) — inget exakt pris. Med classic
# collection eller originalfraktionen är det nytrycket, med
# huvudsetets fraktion delsetet, och x/30 (x != 14) delsetet
# Pikachu (22+x)/128.
r = fetch.resolve_card("Pikachu 14/30 30th Celebration", DB)
check("Pikachu 14/30 tvetydigt delset/classic",
      r and r["method"] == "pikachu-14-30-ambiguous", r)
for title, set_id, lid in [
        ("Pikachu 14/30 30th Classic Collection", "30th-c", "014"),
        ("Pikachu 58/102 Holo 30th Classic Collection", "30th-c", "014"),
        ("Pikachu 036/128 14/30 30th", "30th", "036"),
        ("Pikachu 14/30 036/128 30th", "30th", "036"),
        ("Pikachu 10/30 30th Celebration", "30th", "032"),
        ("Pikachu 33/128 Holo 30th Classic Collection", "30th", "033")]:
    r = fetch.resolve_card(title, DB)
    check(f"pikachu delset/classic {title}",
          r and r["set"]["id"] == set_id and r["localId"] == lid, r)
# Ensamt "Classic Collection" med Charizard i båda classic-seten
# och Darkrai & Cresselia LEGEND med två halvor: ingen gissning.
for title in ["Charizard 4/102 Classic Collection",
              "Darkrai & Cresselia LEGEND 30th Classic Collection"]:
    r = fetch.resolve_card(title, DB)
    check(f"classic tvetydig {title}",
          not r or r["method"] != "classic-reprint", r)

# Originalsetet default, remake angivet (Robin 2026-12-20):
# "Charizard 4/102" = Base Set, men "Charizard 4/102 Base Set 2"
# är Base Set 2 (tryckt 4/130) — förut kapades det av delsträngen
# "Base Set" och fick originalets pris. Längsta setnamnet vinner.
for title, set_id, label in [
        ("Charizard 4/102", "base1", "4/102"),
        ("Charizard 4/102 Base Set holo", "base1", "4/102"),
        ("Charizard 4/102 Base Set 2", "base4", "4/130"),
        ("Charizard 4/130 Base Set 2", "base4", "4/130"),
        ("Blastoise 2/102 Base Set 2", "base4", "2/130"),
        ("Charizard 3/102 Legendary Collection", "lc", "3/110"),
        ("Charizard #4 Base Set 2", "base4", "4/130")]:
    r = fetch.resolve_card(title, DB)
    check(f"angivet set {title}",
          r and r["set"]["id"] == set_id and r["label"] == label, r)
check("Mega Charizard Base Set 2 ej exakt",
      fetch.resolve_card("Mega Charizard 4/102 Base Set 2", DB) is None)
classic_cm = ({}, {908147: {"trend": 72.13, "avg30": 75.4},
                   908101: {"trend": 2.5, "avg30": 2.5},
                   908151: {"trend": 4, "avg30": 7}}, None,
              {6604: [
                  {"idProduct": 908101,
                   "name": "Lugia [Elemental Blast | 30]",
                   "idExpansion": 6604},
                  {"idProduct": 908147,
                   "name": "Lugia [Crystal Type | Psychic | Steam Blast]",
                   "idExpansion": 6604},
                  {"idProduct": 908151,
                   "name": "Metagross δ Delta Species [Delta Control]",
                   "idExpansion": 6604}]})
fetch._ALIGN_CACHE.clear()
m = fetch.match_by_number(
    "Lugia 149/147 Holo 30th Classic Collection Pokemon",
    classic_cm, DB)
check("classic Lugia exakt nytryckspris",
      m and m["confidence"] == "exact" and m["setId"] == "30th-c"
      and m["idProduct"] == 908147 and m["avg30Eur"] == 75.4, m)
idx = fetch.build_manual_index(
    classic_cm, {"sets": [DB["by_id"]["30th-c"]]})["cards"]
check("manual_index classic Lugia+Metagross",
      "30th-c|29" in idx and "30th-c|3" in idx, sorted(idx))
# PriceCharting direktlänkar classic-nytryck under huvudsetets
# konsol med tryckta numret (Robin 2026-12-18: Lugia #149 Pokemon
# 30th Celebration), inte sökning och inte indexlabeln 029/30.
for title, url in [
        ("Lugia 149/147 Holo 30th Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-30th-celebration/lugia-149"),
        ("Lugia 149/147 30th celebration",
         "https://www.pricecharting.com/game/"
         "pokemon-30th-celebration/lugia-149"),
        ("Charizard 4/102 30th Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-30th-celebration/charizard-4"),
        ("Charizard 4/102 Celebrations Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-celebrations/charizard-4"),
        ("Blastoise 2/102 Celebrations Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-celebrations/blastoise-2"),
        ("Umbreon 17/17 Celebrations Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-celebrations/umbreon-17"),
        ("Claydol 15/106 Celebrations Classic Collection",
         "https://www.pricecharting.com/game/"
         "pokemon-celebrations/claydol-holo-15"),
        ("Lugia 121/128 30th Celebration",
         "https://www.pricecharting.com/game/"
         "pokemon-30th-celebration/lugia-121"),
        ("Lugia 149/147 Aquapolis",
         "https://www.pricecharting.com/game/pokemon-aquapolis/lugia-149")]:
    check(f"pc direct {title}",
          fetch.pricecharting_url(title, DB) == url,
          fetch.pricecharting_url(title, DB))
# Variant/utländskt på classic = originalet, ingen direktlänk;
# sökfallbacken bär tryckta numret + 30th, ingen exclude.
for title in ["Lugia 149/147 Holo 30th Classic Collection Japanese",
              "Charizard 4/102 1st edition 30th Classic Collection"]:
    u = fetch.pricecharting_url(title, DB)
    check(f"pc classic fallback {title}",
          "search-products" in u and "30th" in u
          and "exclude-variants" not in u and "029" not in u, u)
check("pc classic karta komplett",
      len(fetch.PC_CLASSIC) == 55
      and fetch.PC_CLASSIC[("30th-c", "29")] == (149, None)
      and fetch.PC_CLASSIC[("cel25cc", "cc2")] == (4, None))

# 30th huvudset secret rares 143/151/152/154 (Robin 2026-12-18:
# Kommo-o 143/128 hittades men saknade Cardmarket-pris i indexet):
# de fyra saknas i expansionens huvudsekvens och ligger som sent
# block 908352-908355 efter classic-nytrycken, så sekvens-
# justeringen missade dem och namnen är inte unika i setet.
secret_prods = [
    {"idProduct": i, "name": "Pikachu ex [x]", "idExpansion": 6601}
    for i in (907660, 907661, 907756, 907757)] + [
    {"idProduct": 907719, "name": "Kommo-o [Blazing Uppercut]",
     "idExpansion": 6601},
    {"idProduct": 908352, "name": "Kommo-o [Blazing Uppercut]",
     "idExpansion": 6601},
    {"idProduct": 908353,
     "name": "Mewtwo ex [Photon Bullets | Psychic Powers]",
     "idExpansion": 6601},
    {"idProduct": 908354,
     "name": "Mew ex [Memory Helix | Teleportation Burst]",
     "idExpansion": 6601},
    {"idProduct": 908355,
     "name": "Gengar ex [Fainting Spell | Chaotic Pain]",
     "idExpansion": 6601}]
secret_price = {908352: {"trend": 1.13, "avg30": 1.09},
                908353: {"trend": 37.12, "avg30": 37.24},
                908354: {"trend": 77.56, "avg30": 74.1},
                908355: {"trend": 58.31, "avg30": 58.3},
                907719: {"trend": 0.05, "avg30": 0.05}}
secret_by_name = {}
for _p in secret_prods:
    secret_by_name.setdefault(
        fetch.norm(fetch.cm_base_name(_p["name"])), []).append(_p)
secret_cm = (secret_by_name, secret_price, None, {6601: secret_prods})
fetch._ALIGN_CACHE.clear()
for title, pid, avg30 in [
        ("Kommo-o 143/128 Holo 30th Celebration Pokemon",
         908352, 1.09),
        ("Mewtwo ex 151/128 30th Celebration", 908353, 37.24),
        ("Mew ex 152/128 30th Celebration", 908354, 74.1),
        ("Gengar ex 154/128 30th Celebration", 908355, 58.3)]:
    m = fetch.match_by_number(title, secret_cm, DB)
    check(f"30th secret {title}",
          m and m["confidence"] == "exact" and m["setId"] == "30th"
          and m["idProduct"] == pid and m["avg30Eur"] == avg30, m)
idx = fetch.build_manual_index(
    secret_cm, {"sets": [DB["by_id"]["30th"]]})["cards"]
check("manual_index 30th secret rares",
      all(f"30th|{n}" in idx for n in (143, 151, 152, 154)),
      sorted(k for k in idx if k.startswith("30th|1")))

# Hämtfönster idag+imorgon (2026-12-19): varje landad körning
# laddar nästkommande dag också, så listan aldrig står tom när
# GitHubs schema tappas över midnatt.
from zoneinfo import ZoneInfo as _ZI
_tz = _ZI("Europe/Stockholm")
for _label, _t, _want in [
        ("12:00", datetime(2026, 12, 19, 12, 0, tzinfo=_tz), "2026-12-20"),
        ("23:24", datetime(2026, 12, 18, 23, 24, tzinfo=_tz), "2026-12-19"),
        ("01:53", datetime(2026, 12, 19, 1, 53, tzinfo=_tz), "2026-12-20"),
        ("02:32", datetime(2026, 12, 19, 2, 32, tzinfo=_tz), "2026-12-20")]:
    _end = fetch.fetch_window_end(_t)
    check(f"fönster {_label} = imorgon 23:59",
          _end.date().isoformat() == _want and _end.hour == 23
          and _end > _t + timedelta(hours=20), _end)

# Syskonfynd 2026-12-18: 30th Classic 4/17/22/25 (Genesect EX,
# Solgaleo GX, Palkia, Scizor ex) har verifierade ID:n men bara low
# i prisguiden, så de tappades ur manual_index ("saknas i indexet")
# trots exakt identitet. Verifierade produkter tas med utan pris;
# priset fylls i automatiskt när trend/avg30 dyker upp.
classic_prods = [
    {"idProduct": pid, "name": name, "idExpansion": 6604}
    for pid, name in [(908160, "Genesect EX [x]"),
                      (908162, "Solgaleo GX [x]"),
                      (908152, "Palkia [x]"),
                      (908150, "Scizor ex [x]")]]
classic_by_name = {}
for _p in classic_prods:
    classic_by_name.setdefault(
        fetch.norm(fetch.cm_base_name(_p["name"])), []).append(_p)
classic_cm = (classic_by_name, {}, None, {6604: classic_prods})
fetch._ALIGN_CACHE.clear()
idx = fetch.build_manual_index(
    classic_cm, {"sets": [DB["by_id"]["30th-c"]]})["cards"]
check("manual_index 30th classic utan pris",
      all(idx.get(f"30th-c|{n}", [None]*5)[4] is None
          for n in (4, 17, 22, 25))
      and idx["30th-c|4"][3] == 908160
      and idx["30th-c|25"][3] == 908150,
      sorted(idx))

# Hämtningar landade inte (utrett 2026-12-19): sålda-arkivet
# pushades separat ur fetch.py, remote flyttades, och workflowens
# efterföljande `git push` av today.json (utan pull --rebase)
# avvisades non-fast-forward. commit_sold_archive ska committa
# today + manual_index + arkiv i EN push, även om main rört sig.
import os as _os
import subprocess as _sp
with tempfile.TemporaryDirectory() as _tmp:
    _root = Path(_tmp) / "repo"
    (_root / "data").mkdir(parents=True)
    def _git(*a, cwd=_root):
        return _sp.run(["git", *a], cwd=cwd, capture_output=True,
                       text=True)
    _git("init", "-q", "-b", "main")
    _git("config", "user.email", "t@t.se"); _git("config", "user.name", "t")
    for _f in ("today.json", "manual_index.json", "sold.json",
               "sold-2026-12.json"):
        (_root / "data" / _f).write_text('{"v":1}')
    _git("add", "."); _git("commit", "-qm", "init")
    _bare = Path(_tmp) / "bare.git"
    _sp.run(["git", "clone", "-q", "--bare", str(_root), str(_bare)],
            capture_output=True)
    _git("remote", "add", "origin", str(_bare))
    _git("push", "-q", "-u", "origin", "main")
    # Main rör sig under körningen (annan commit på remote).
    _other = Path(_tmp) / "other"
    _sp.run(["git", "clone", "-q", str(_bare), str(_other)],
            capture_output=True)
    _git("config", "user.email", "t@t.se", cwd=_other)
    _git("config", "user.name", "t", cwd=_other)
    (_other / "kod.txt").write_text("ny kod")
    _git("add", ".", cwd=_other); _git("commit", "-qm", "kod", cwd=_other)
    _git("push", "-q", cwd=_other)
    for _f in ("today.json", "sold.json"):
        (_root / "data" / _f).write_text('{"v":2}')
    _old = _os.environ.get("GITHUB_ACTIONS")
    _os.environ["GITHUB_ACTIONS"] = "true"
    try:
        _ok = fetch.commit_sold_archive(root=_root)
    finally:
        if _old is None:
            _os.environ.pop("GITHUB_ACTIONS", None)
        else:
            _os.environ["GITHUB_ACTIONS"] = _old
    _remote_today = _sp.run(
        ["git", "--git-dir", str(_bare), "show", "main:data/today.json"],
        capture_output=True, text=True).stdout
    check("data-push en commit trots flyttad main",
          _ok and _remote_today == '{"v":2}', _remote_today)

# --- Kategorier icke-singel (Robin 2026-12-19) -------------------------
for _title, _cat in [
    ("Pokemon samling 500 kort bulk pärm", "bulk"),
    ("Mixed lot pokemon cards", "bulk"),
    ("2 kort Pikachu Eevee", "bulk"),
    ("151 Elite Trainer Box sealed", "box"),
    ("Booster box Surging Sparks", "box"),
    ("Pokemon 151 booster bundle", "box"),
    ("Surging Sparks booster pack", "booster"),
    ("Deck box + sleeves", "accessory"),
    ("Pikachu tin promo 123", "single"),
    ("Booster pack art Charizard 4/102", "single"),
    ("1 kort Pikachu 58/102", "single"),
    ("Charizard 4/102", "single"),
    ("Sealed promo Pikachu", "sealed"),
    # Robin 2026-12-25: polsk t-shirt, inte japansk promo.
    ("Koszulka Pikachu SuperMan xs s szara hape Japan style, "
     "varumärke: Pokémon, skick: Mycket bra, storlek: S, "
     "98.90 kr, 111.35 kr", "accessory"),
    ("Pikachu numer 01/30 sprzedam z koszulką", "accessory"),
]:
    check(f"kategori {_cat}: {_title}",
          fetch.classify_category(_title) == _cat,
          fetch.classify_category(_title))
    _kind, _ = fetch.classify({"title": _title})
    if _cat in fetch.NON_SINGLE_CATEGORIES:
        check(f"icke-singel kind=lot: {_title}", _kind == "lot", _kind)

# --- Felsökning 2026-12-19 -------------------------------------------
for _title in ["PSA Charizard 4/102", "Beckett Charizard 4/102",
               "Beckett 9.5 Charizard 4/102"]:
    check(f"graderat utan/med siffra: {_title}",
          fetch.classify({"title": _title})[0] == "graded",
          fetch.classify({"title": _title}))
check("par = bulk",
      fetch.classify_category("Charizard 4/102 + Blastoise 2/102") == "bulk")
check("Mega-affix konflikt",
      fetch._affix_conflict("Charizard", fetch.norm("Mega Charizard 4/102")))
check("inget affix på vanligt kort",
      not fetch._affix_conflict("Charizard", fetch.norm("Charizard 4/102 Base")))
check("skick-risk upptäcks",
      bool(fetch.CONDITION_RISK_RE.search("Charizard 4/102 damaged")))
check("variant cracked ice",
      bool(fetch.VARIANT_RE.search("Pikachu cracked ice")))
# Korrupt sålda-månad: läsning kastar, filen raderas aldrig.
import tempfile as _tf
from pathlib import Path as _P
with _tf.TemporaryDirectory() as _td:
    _root = _P(_td); (_root / "data").mkdir()
    (_root / "data/sold-2026-11.json").write_text("{korrupt")
    try:
        fetch.previous_sold_records(root=_root); _raised = False
    except RuntimeError:
        _raised = True
    check("korrupt sålda-månad kastar", _raised)
    fetch.write_sold_archive(
        [{"id": 1, "endDate": "2026-12-01T10:00:00+01:00",
          "finalPriceSek": 100, "bidCount": 2, "title": "Pikachu"}],
        root=_root)
    check("månadsfil raderas aldrig av write",
          (_root / "data/sold-2026-11.json").exists())
# Slutpris 0 = väntande, fält bevaras vid merge.
_merged = fetch.merge_sold_archive(
    [{"id": 7, "title": "Pikachu 6/12", "sellerImages": ["x"],
      "finalPriceSek": 0, "bidCount": 3,
      "endDate": "2026-12-18T10:00:00+01:00"}],
    [{"id": 7, "title": "Pikachu 6/12", "bidCount": 3,
      "endDate": "2026-12-18T10:00:00+01:00"}], {})
check("slutpris 0 väntande + bilder bevarade",
      _merged and _merged[0].get("finalPriceSek") is None
      and _merged[0].get("sellerImages") == ["x"], _merged)

# Japanska kort (Robin 2026-12-20): exakt identitet, aldrig
# engelska priset. Promo-kod är egen identitet; japanskt setkort
# utan entydig japansk Cardmarket-produkt får inget CM-pris
# (värdet bärs av japanska PriceCharting i klienten).
c = one("Rayquaza EX 123/XY-P japansk CGC 8", bid=1811)
check("japansk promo exakt identitet",
      c["cardmarket"]["confidence"] == "exact"
      and c["cardmarket"]["language"] == "ja"
      and c["cardmarket"]["cardNumber"] == "123/XY-P"
      and c["cardmarket"]["idProduct"] is None
      and not c.get("normalPriceSek"), c["cardmarket"])
c = one("Charizard 4/102 Base Set japansk", bid=3000)
check("japanskt setkort: exakt, inget engelskt pris",
      c["cardmarket"]["confidence"] == "exact"
      and c["cardmarket"]["language"] == "ja"
      and c["cardmarket"]["trendEur"] is None
      and not c.get("normalPriceSek"), c["cardmarket"])
c = one("Charizard 4/102 Base Set german", bid=3000)
check("tyskt fortfarande osäkert utan pris",
      c["cardmarket"]["confidence"] != "exact"
      and not c.get("normalPriceSek"), c["cardmarket"])
check("japansk promokod parsas",
      fetch.japanese_promo_code("Ash's Pikachu 076/SM-P japansk")
      == "76/SM-P")
check("PC-sökning japansk promo",
      "Japanese" in fetch.pricecharting_query(
          "Rayquaza EX 123/XY-P japansk CGC 8", DB))

# XY Black Star Promos Rayquaza EX XY66/XY69 (Robin 2026-12-20:
# "Den har inget set matchning"): samma namn+attacker
# (Mega Ascension/Aeroscream) och fyra Cardmarket-produkter med
# samma namn+attacker i expansion 1612 gjorde attackmappningen
# oavgjord, så båda tappades. Verifierade ID (CM_VERIFIED):
# XY66 grön = 289723, XY69 shiny = 289780 — aldrig 2018-
# dubbletterna 363674/363675 och aldrig varandras pris.
xy_cm_prods = [
    {"idProduct": pid, "name": "Rayquaza EX [Mega Ascension | Aeroscream]",
     "idExpansion": 1612}
    for pid in (289723, 289780, 363674, 363675)]
xy_cm = ({}, {289723: {"trend": 63.18, "avg30": 40.57},
              289780: {"trend": 63.37, "avg30": 75.08},
              363674: {"trend": 9.79, "avg30": 8.96},
              363675: {"trend": 23.8, "avg30": 21.24}},
         None, {1612: xy_cm_prods})
for title, pid, avg30 in [
        ("Rayquaza EX XY66 XY Black Star Promos Pokemon", 289723, 40.57),
        ("Rayquaza EX XY69 XY Black Star Promos Pokemon", 289780, 75.08)]:
    m = fetch.match_by_number(title, xy_cm, DB)
    check(f"XY-promo {pid} exakt setmatchning",
          m and m["confidence"] == "exact"
          and m["setName"] == "XY Black Star Promos"
          and m["idProduct"] == pid and m["avg30Eur"] == avg30, m)
xy_index = fetch.build_manual_index(xy_cm, DB)["cards"]
check("XY66/XY69 i manual_index",
      xy_index.get("xyp|xy66", [None] * 4)[3] == 289723
      and xy_index.get("xyp|xy69", [None] * 4)[3] == 289780,
      {k: xy_index.get(k) for k in ("xyp|xy66", "xyp|xy69")})

# Lost Origin Trainer Gallery (Robin 2026-12-21: "Gengar
# TG06/TG30 lost origon finns den ens?"): kortet finns, men TG
# delar Cardmarket-expansion 5093 med huvudsetet och samma namn
# (Gengar 066/196 + TG06) gjorde produkten tvetydig — 14 TG-kort
# + 12 huvudsetkort tappades och visades osäkra utan pris.
# Verifierade ID (CM_VERIFIED): TG06 = 674226, aldrig
# huvudsetets 674075.
lo_names = {}
for _sid in ("swsh11", "swsh11tg"):
    for _lid, _n in DB["by_id"][_sid]["cards"]:
        lo_names[(_sid, fetch.lid_key(_lid))] = _n
lo_prods = [{"idProduct": pid, "name": f"{lo_names[key]} [x]",
             "idExpansion": 5093}
            for key, (pid, _u) in fetch.CM_VERIFIED.items()
            if key[0] in ("swsh11", "swsh11tg")]
lo_prods.append({"idProduct": 674075,
                 "name": "Gengar [Netherworld Gate | Screaming Circle]",
                 "idExpansion": 5093})
lo_cm = ({}, {p["idProduct"]: {"trend": 34.49, "avg30": 33.7}
              for p in lo_prods}, None, {5093: lo_prods})
fetch._ALIGN_CACHE.clear()
m = fetch.match_by_number(
    "Pokémon Gengar TG06/TG30 – Lost Origin Trainer Gallery 2022 – LP",
    lo_cm, DB)
check("Gengar TG06/TG30 exakt, egen produkt",
      m and m["confidence"] == "exact"
      and m["setName"] == "Lost Origin Trainer Gallery"
      and m["idProduct"] == 674226, m)
m = fetch.match_by_number("Gengar 66/196 Lost Origin", lo_cm, DB)
check("Gengar 66/196 huvudsetet, ej TG-produkten",
      m and m["confidence"] == "exact" and m["idProduct"] == 674075, m)
lo_index = fetch.build_manual_index(lo_cm, DB)["cards"]
check("alla 27 Lost Origin/TG i manual_index",
      all(lo_index.get(f"{sid}|{lid}", [None] * 4)[3] == pid
          for (sid, lid), (pid, _u) in fetch.CM_VERIFIED.items()
          if sid in ("swsh11", "swsh11tg")),
      {k: lo_index.get(k) for k in ("swsh11tg|tg6", "swsh11|130")})

# Graderingsnummer (Robin 2026-12-21: "Grading PSA Beckett
# Rauk" / "Graderingsnummer"): bolag + betyg ska kännas igen
# överallt, även Beckett/Rauk och svenskt decimalkomma 9,5 —
# förut saknades Beckett/Rauk i PriceCharting-sökningen.
for _title, _label in [
        ("Charizard 4/102 PSA 10", "PSA 10"),
        ("Charizard 4/102 Beckett 9,5 Gem Mint", "BECKETT 9.5"),
        ("Charizard 4/102 BGS 9.5", "BGS 9.5"),
        ("Charizard 4/102 Rauk 10", "RAUK 10"),
        ("Charizard 4/102 RAUK 8,5", "RAUK 8.5")]:
    check(f"graderingsnummer {_label}",
          fetch.classify(item(_title)) == ("graded", _label)
          and _label in fetch.pricecharting_query(_title, DB),
          (fetch.classify(item(_title)),
           fetch.pricecharting_query(_title, DB)))


# Classic-nytryck utan nytrycksord i rubriken (Robin 2026-12-20:
# "Misty 18/132" på Vinted blev Gym Heroes 598 kr mot pris 67 kr,
# fotot visade 30th-nytrycket; "Inte bara Misty, alla" — allmänt
# rubrikproblem). Nytrycket bär originalets tryckta nummer, så
# utan setangivelse går original/nytryck inte att skilja åt:
# osäker matchning med skäl och inget pris, för alla 55 classic-
# original. Angivet originalset gäller; reverse/non-holo/1st
# edition bevisar originalet (nytrycket är holo standardtryck).
check("classic-original karta komplett",
      len(fetch.CLASSIC_ORIGINALS) == 54 and all(
          any(fetch.lid_key(lid) == k[1]
              for lid, _n in DB["by_id"][k[0]]["cards"])
          for k in fetch.CLASSIC_ORIGINALS),
      sorted(fetch.CLASSIC_ORIGINALS))
# Gym Heroes har två Misty (18/102): hela expansionen i ordning
# så sekvensjusteringen verifierar 18-produkten som i riktig data.
gym1_prods = [{"idProduct": 1000 + i, "name": f"{n} [x]",
               "idExpansion": 1529}
              for i, (_lid, n) in enumerate(DB["by_id"]["gym1"]["cards"])]
ex1_prods = [{"idProduct": 2000 + i, "name": f"{n} [x]",
              "idExpansion": 1539}
             for i, (_lid, n) in enumerate(DB["by_id"]["ex1"]["cards"])]
fetch._ALIGN_CACHE.clear()
ambig_cm = ({}, {1017: {"trend": 52.79, "avg30": 34.28},
                 12: {"trend": 140.0, "avg30": 139.0},
                 13: {"trend": 350.0, "avg30": 351.0},
                 2004: {"trend": 12.0, "avg30": 11.0,
                      "trend-holo": 20.0, "avg30-holo": 19.0}},
            None, {1529: gym1_prods,
                   1548: [{"idProduct": 12, "name": "Scizor ex [x]",
                           "idExpansion": 1548}],
                   1523: [{"idProduct": 13, "name": "Charizard [x]",
                           "idExpansion": 1523}],
                   1539: ex1_prods})
for title in ["Misty 18/132", "Scizor ex 108/115",
              "Charizard 4/102", "Lugia 149/147 Holo"]:
    m = fetch.match_by_number(title, ambig_cm, DB)
    check(f"classic-tvetydig {title}",
          m and m["confidence"] == "uncertain"
          and m["avg30Eur"] is None
          and "Classic Collection" in (m.get("reason") or ""), m)
for title in ["Misty 18/132 Gym Heroes",
              "Charizard 4/102 Base Set"]:
    m = fetch.match_by_number(title, ambig_cm, DB)
    check(f"classic-original angivet set {title}",
          m and m["confidence"] == "exact"
          and m["avg30Eur"] is not None, m)
m = fetch.match_by_number("Delcatty 5/109 Reverse Holo", ambig_cm, DB)
check("classic-original reverse bevisar originalet",
      m and m["confidence"] == "exact" and m["avg30Eur"] == 19.0, m)
# Gengar 94/165 är 151-kortet, inte Triumphant-originalet till
# 30th-nytrycket — samma namn+nummer i fel set flaggas inte.
check("Gengar 151 ej classic-original",
      fetch.classic_counterpart(
          {"setId": "sv03.5", "localId": "094"}) is None)
# Nytrycksord löser nytrycket även när ikonen nämns i rubriken
# ("Pikachu 30th Anniversary" gav två namnträffar) och när bara
# Celebrations står.
for title, set_id, lid in [
        ("Pokémon Mew VMAX 114/264 – Fusion Strike – "
         "Pikachu 30th Anniversary", "30th-c", "026"),
        ("Charizard 4/102 Celebrations", "cel25cc", "CC002"),
        ("Misty 18/132 30th", "30th-c", "005"),
        ("Misty 18/132 Gym Heroes 30th", "30th-c", "005")]:
    r = fetch.resolve_card(title, DB)
    check(f"classic-nytrycksord {title}",
          r and r["set"]["id"] == set_id and r["localId"] == lid, r)
# Fast pris långt under originalets värde = misstänkt nytryck
# även med angivet set; rimligt pris och reverse flaggas inte.
misty_match = {"setId": "gym1", "localId": "18"}
check("classic_suspect Misty 67 mot 598",
      "Classic Collection" in (fetch.classic_suspect(
          "Misty 18/132 Gym Heroes", misty_match, 67, 598) or ""))
check("classic_suspect rimligt pris ej flaggat",
      fetch.classic_suspect(
          "Misty 18/132 Gym Heroes", misty_match, 400, 598) is None)
check("classic_suspect reverse ej flaggat",
      fetch.classic_suspect(
          "Misty 18/132 Reverse Holo", misty_match, 67, 598) is None)
