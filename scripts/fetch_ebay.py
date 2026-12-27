#!/usr/bin/env python3
"""eBay Browse API: aktiva Pokémonkort-annonser (auktion + fast pris).

Nycklar läses bara från miljön (GitHub Secrets EBAY_CLIENT_ID /
EBAY_CLIENT_SECRET) och skrivs aldrig ut. Saknas nycklarna skrivs en
ärlig statusfil och körningen avslutas utan fel, så fliken kan visa
vad som saknas. Priserna är säljarnas önskade priser/bud — de räknas
aldrig in i kortets värde (Cardmarket + PriceCharting + sålda-snitt).
Matchning, skicklogik och maxbud (värde/1,35 − frakt, EXKLUSIVE FRAKT
vid okänd frakt) är samma motor som Tradera/Vinted (scripts/fetch.py).
Osäker matchning får ingen procent och inget maxbud.
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

import fetch

OUT = fetch.ROOT / "data/ebay.json"
CONFIG = fetch.ROOT / "config/ebay.json"
TOKEN_URL = "https://api.ebay.com/identity/v1/oauth2/token"
SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search"
SCOPE = "https://api.ebay.com/oauth/api_scope"
MAX_LISTINGS = 600
PAGE = 200


def load_config(path=CONFIG):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def previous_data(path=OUT):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"cards": [], "count": 0, "generatedAt": None}


def write_data(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n",
                   encoding="utf-8")
    tmp.replace(path)


def http_json(url, headers=None, body=None, timeout=60):
    req = urllib.request.Request(url, data=body, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def access_token(client_id, client_secret):
    basic = base64.b64encode(
        f"{client_id}:{client_secret}".encode()).decode()
    data = urllib.parse.urlencode({
        "grant_type": "client_credentials", "scope": SCOPE}).encode()
    out = http_json(TOKEN_URL, {
        "Authorization": f"Basic {basic}",
        "Content-Type": "application/x-www-form-urlencoded"}, data)
    token = out.get("access_token")
    if not token:
        raise RuntimeError("eBay gav ingen access token")
    return token


def search_items(token, config):
    marketplace = config.get("marketplace") or "EBAY_DE"
    query = config.get("query") or "pokemon card"
    items, offset = [], 0
    while len(items) < MAX_LISTINGS:
        params = {
            "q": query,
            "limit": str(min(PAGE, MAX_LISTINGS - len(items))),
            "offset": str(offset),
            "sort": "endingSoonest",
            # Bara annonser som levereras till Sverige; auktion och
            # fast pris. Fraktkostnaden följer med i svaret när den
            # är känd, annars märks maxbudet EXKLUSIVE FRAKT.
            "filter": "deliveryCountry:SE,"
                      "buyingOptions:{AUCTION|FIXED_PRICE}",
        }
        url = SEARCH_URL + "?" + urllib.parse.urlencode(params)
        out = http_json(url, {
            "Authorization": f"Bearer {token}",
            "X-EBAY-C-MARKETPLACE-ID": marketplace,
            "Accept-Language": "de-DE",
        })
        batch = out.get("itemSummaries") or []
        items.extend(batch)
        offset += len(batch)
        if not batch or offset >= int(out.get("total") or 0):
            break
    seen, unique = set(), []
    for it in items:
        iid = str(it.get("itemId") or "")
        if iid and iid not in seen:
            seen.add(iid)
            unique.append(it)
    return unique


def money_sek(value, rate):
    """eBay-belopp {value, currency} -> SEK. EUR via dagskursen;
    annan valuta räknas aldrig om med gissad kurs."""
    if not isinstance(value, dict):
        return None
    try:
        amount = float(value.get("value"))
    except (TypeError, ValueError):
        return None
    if not math.isfinite(amount) or amount < 0:
        return None
    currency = (value.get("currency") or "").upper()
    if currency == "SEK":
        return round(amount, 2)
    if currency == "EUR" and rate:
        return round(amount * rate, 2)
    return None


def parse_item(it, rate):
    title = (it.get("title") or "").strip()
    url = it.get("itemWebUrl") or ""
    if not title or not url.startswith("https://"):
        return None
    options = it.get("buyingOptions") or []
    auction = "AUCTION" in options
    price = money_sek(it.get("currentBidPrice") if auction
                      else it.get("price"), rate)
    if price is None:
        price = money_sek(it.get("price"), rate)
    if price is None:
        return None
    shipping = None
    for opt in it.get("shippingOptions") or []:
        shipping = money_sek(opt.get("shippingCost"), rate)
        if shipping is not None:
            break
    seller = it.get("seller") or {}
    image = (it.get("image") or {}).get("imageUrl")
    thumbs = [t.get("imageUrl") for t in it.get("thumbnailImages") or []
              if t.get("imageUrl")]
    return {
        "id": str(it.get("itemId")),
        "title": title,
        "url": url,
        "currentPriceSek": price,
        "shippingSek": shipping,
        "bidCount": it.get("bidCount") if auction else None,
        "endDate": it.get("itemEndDate") if auction else None,
        "buyingOptions": options,
        "fixedPrice": not auction,
        "thumbnail": image,
        "sellerImage": image,
        "sellerImages": ([image] if image else []) +
                        [t for t in thumbs if t != image],
        "seller": seller.get("username"),
        "sellerId": seller.get("username"),
        "sellerUrl": ("https://www.ebay.de/usr/" +
                      urllib.parse.quote(seller["username"]))
                     if seller.get("username") else None,
        "conditionText": it.get("condition"),
        "itemLocation": (it.get("itemLocation") or {}).get("country"),
    }


def build_cards(items, cm, rate, db):
    cards = []
    for item in items:
        title = item["title"]
        kind, grade = fetch.classify({"title": title})
        category = fetch.classify_category(title)
        match = (fetch.match_by_number(title, cm, db)
                 if cm and kind != "lot"
                 and category not in fetch.NON_SINGLE_CATEGORIES else None)
        normal = diff = suspect = None
        if kind == "ungraded" and match and match["confidence"] == "exact":
            eur, price_uncertain = fetch.price_basis_eur(
                match.get("trendEur"), match.get("avg30Eur"))
            if price_uncertain:
                match["priceUncertain"] = True
            if eur:
                normal = round(eur * rate, 2)
                suspect = fetch.classic_suspect(
                    title, match, item["currentPriceSek"], normal) or \
                    fetch.sanity_check(item["currentPriceSek"], normal,
                                       item.get("bidCount"),
                                       item.get("endDate"))
                if suspect:
                    normal = None
                if normal:
                    diff = round((item["currentPriceSek"] - normal)
                                 / normal * 100)
        image, fallback, standard = (fetch.card_images(title, db)
            if db and kind != "lot"
            and category not in fetch.NON_SINGLE_CATEGORIES
            else (None, None, False))
        cards.append({**item, "source": "ebay", "kind": kind,
                      "grade": grade, "category": category,
                      "cardmarket": match, "normalPriceSek": normal,
                      "diffPct": diff, "suspect": suspect,
                      "cardImage": image, "cardImageFallback": fallback,
                      "cardImageStandard": standard,
                      "variantNote": fetch.variant_note(title),
                      "priceChartingUrl": fetch.pricecharting_url(title, db)})
    fetch.apply_max_bid(cards)
    fetch.apply_seller_counts(cards)
    return sorted(cards, key=lambda c: (c["diffPct"] is None,
                                        c["diffPct"] or 0,
                                        c["endDate"] or "9999"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--items-json", type=Path,
                        help="Lokalt sparade itemSummaries (offline-test)")
    args = parser.parse_args()
    now = datetime.now(fetch.TZ)
    stamp = now.isoformat(timespec="seconds")
    old = previous_data(args.output)
    config = load_config()
    client_id = os.environ.get("EBAY_CLIENT_ID")
    client_secret = os.environ.get("EBAY_CLIENT_SECRET")
    if not args.items_json and not (client_id and client_secret):
        # Ärlig status i stället för tom lista utan förklaring.
        # Befintliga kort behålls; bara statusen uppdateras.
        data = {**old, "status": "awaiting-key",
                "message": "eBay-nycklar saknas ännu (GitHub Secrets "
                           "EBAY_CLIENT_ID och EBAY_CLIENT_SECRET).",
                "checkedAt": stamp}
        data.setdefault("cards", [])
        data["count"] = len(data["cards"])
        write_data(args.output, data)
        print("eBay: nycklar saknas, status skriven, inga anrop gjorda.")
        return 0
    try:
        rate, rate_src = fetch.eur_sek()
        if args.items_json:
            raw = json.loads(args.items_json.read_text(encoding="utf-8"))
            summaries = raw.get("itemSummaries") or raw
        else:
            token = access_token(client_id, client_secret)
            summaries = search_items(token, config)
    except Exception as e:  # behåll gammal data, säg vad som föll
        data = {**old, "status": "error",
                "message": f"eBay-hämtningen misslyckades: {type(e).__name__}",
                "checkedAt": stamp}
        data.setdefault("cards", [])
        data["count"] = len(data["cards"])
        write_data(args.output, data)
        print(f"eBay: hämtning misslyckades ({type(e).__name__}), "
              "gammal data behållen.", file=sys.stderr)
        return 2
    items = [p for p in (parse_item(it, rate) for it in summaries) if p]
    cm = None
    try:
        cm = fetch.fetch_cardmarket()
    except Exception as e:
        print(f"VARNING: Cardmarket: {e}", file=sys.stderr)
    cards = build_cards(items, cm, rate, fetch.load_setdb())
    write_data(args.output, {
        "generatedAt": stamp, "status": "ok", "message": None,
        "count": len(cards), "cards": cards, "eurSek": rate,
        "eurSekSource": rate_src, "cardmarketAvailable": bool(cm),
        "marketplace": config.get("marketplace") or "EBAY_DE",
    })
    print(f"eBay: {len(cards)} annonser skrivna.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
