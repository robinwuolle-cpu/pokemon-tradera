#!/usr/bin/env python3
"""Offline-tester för eBay-hämtningen (inga nätverksanrop)."""
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_ebay  # noqa: E402

RATE = 11.0
AUCTION = {
    "itemId": "v1|123|0", "title": "Charizard 4/102 Base Set Pokemon",
    "itemWebUrl": "https://www.ebay.de/itm/123",
    "buyingOptions": ["AUCTION"],
    "currentBidPrice": {"value": "100.00", "currency": "EUR"},
    "bidCount": 3, "itemEndDate": "2026-12-28T20:00:00.000Z",
    "shippingOptions": [{"shippingCost": {"value": "5.00",
                                          "currency": "EUR"}}],
    "seller": {"username": "cardshop"},
    "image": {"imageUrl": "https://i.ebayimg.com/x.jpg"},
}
FIXED = {
    "itemId": "v1|456|0", "title": "Pikachu hoodie shirt size L",
    "itemWebUrl": "https://www.ebay.de/itm/456",
    "buyingOptions": ["FIXED_PRICE"],
    "price": {"value": "20.00", "currency": "EUR"},
    "seller": {"username": "merch"},
}


def main():
    a = fetch_ebay.parse_item(AUCTION, RATE)
    assert a["currentPriceSek"] == 1100.0, a
    assert a["shippingSek"] == 55.0 and a["bidCount"] == 3
    assert a["fixedPrice"] is False and a["endDate"]
    f = fetch_ebay.parse_item(FIXED, RATE)
    assert f["fixedPrice"] is True and f["shippingSek"] is None
    assert f["endDate"] is None
    # Okänd valuta gissas aldrig om.
    assert fetch_ebay.money_sek({"value": "10", "currency": "USD"},
                                RATE) is None
    # Utan Cardmarket: ingen exakt jämförelse, ingen procent/maxbud.
    # Kläder är tillbehör, aldrig singel med värde.
    cards = fetch_ebay.build_cards([a, f], None, RATE, None)
    by_id = {c["id"]: c for c in cards}
    assert by_id[a["id"]]["diffPct"] is None
    assert by_id[a["id"]]["maxBidSek"] is None
    assert by_id[f["id"]]["category"] == "accessory", by_id[f["id"]]
    assert by_id[f["id"]]["normalPriceSek"] is None
    # Maxbud: värde/1,35 − känd frakt; okänd frakt = EXKLUSIVE FRAKT.
    import fetch
    exact = {"confidence": "exact", "idProduct": 1, "candidates": 1,
             "productMatch": "verified-id"}
    probe = [
        {"kind": "ungraded", "suspect": None, "cardmarket": exact,
         "normalPriceSek": 1350, "shippingSek": 50},
        {"kind": "ungraded", "suspect": None, "cardmarket": exact,
         "normalPriceSek": 1350, "shippingSek": None},
        {"kind": "ungraded", "suspect": None,
         "cardmarket": {"confidence": "uncertain"},
         "normalPriceSek": 1350, "shippingSek": 50},
    ]
    fetch.apply_max_bid(probe)
    assert probe[0]["maxBidSek"] == 949 and not probe[0]["maxBidExclShipping"]
    assert probe[1]["maxBidSek"] == 999 and probe[1]["maxBidExclShipping"]
    assert probe[2]["maxBidSek"] is None  # osäker: aldrig maxbud
    # Saknade nycklar: ärlig status, inga anrop, gammal data behålls.
    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / "ebay.json"
        out.write_text(json.dumps({"cards": [{"id": "x"}], "count": 1}))
        env = {k: v for k, v in os.environ.items()
               if not k.startswith("EBAY_")}
        old_env, sys.argv = os.environ, ["fetch_ebay.py",
                                         "--output", str(out)]
        os.environ = env
        try:
            assert fetch_ebay.main() == 0
        finally:
            os.environ = old_env
        data = json.loads(out.read_text())
        assert data["status"] == "awaiting-key" and data["count"] == 1
    print("test_ebay.py OK")


if __name__ == "__main__":
    main()
