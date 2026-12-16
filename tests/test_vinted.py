#!/usr/bin/env python3
"""Offline regressionstester: inga anrop till Vinted eller Cardmarket."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch
import fetch_vinted as v


class VintedTest(unittest.TestCase):
    def test_explicit_currencies(self):
        for raw, expected in [("1 200,50 kr", (1200.5, "SEK")), ("€ 12,99", (12.99, "EUR")),
                              ("12.99 EUR", (12.99, "EUR")), ("150 SEK", (150, "SEK"))]:
            self.assertEqual(v.money(raw), expected)
        for raw in ["120", "12 USD", "från 20 kr", "15 kr 18 kr", "0 kr"]:
            self.assertIsNone(v.money(raw))
        self.assertIsNone(v.money(12, None))

    def test_grid_listings(self):
        html = """
        <div data-testid="grid-item">
          <a data-testid="item--overlay-link" href="/items/123-charizard?ref=x"
             title="Charizard 4/102"></a>
          <p data-testid="item--price-text">150,00 kr</p>
          <p data-testid="item--buyer-protection-price">170 kr</p>
        </div>
        <div data-testid="grid-item">
          <a href="https://evil.example/items/123-fake" title="Fake"></a>
          <p data-testid="item--price-text">10 kr</p>
        </div>
        <div data-testid="grid-item">
          <a href="/items/999-no-price" title="Pikachu"></a>
          <p data-testid="item--buyer-protection-price">20 kr</p>
        </div>
        """
        self.assertEqual(v.extract_listings(html), [
            {"id":"123", "title":"Charizard 4/102", "url":"https://www.vinted.se/items/123-charizard",
             "price":150.0,"currency":"SEK"}])

    def test_generic_brand_and_image_alt(self):
        html = """
        <div data-testid="grid-item">
          <a href="/items/123-charizard-4102"></a>
          <p data-testid="item--title">Pokémon</p>
          <img alt="Charizard 4/102">
          <p data-testid="item--price-text">150 kr</p>
        </div>
        <div data-testid="grid-item">
          <a href="/items/456-raichu-holo"></a>
          <p data-testid="item--title">Pokémon</p>
          <p data-testid="item--price-text">90 kr</p>
        </div>
        """
        items = v.extract_listings(html)
        self.assertEqual(items[0]["title"], "Charizard 4/102")
        self.assertNotIn("titleSource", items[0])
        self.assertEqual(items[1]["title"], "raichu holo")
        self.assertEqual(items[1]["titleSource"], "url")

    def test_jsonld(self):
        data = {"@graph": [
          {"@type":"Product","name":"Pikachu 85 SVP","url":"/items/123-pikachu",
           "offers":{"@type":"Offer","price":"25.50","priceCurrency":"EUR"}},
          {"@type":"Product","name":"Sold","url":"/items/124-sold",
           "offers":{"price":10,"priceCurrency":"SEK","availability":"https://schema.org/SoldOut"}},
        ]}
        out = v.extract_listings('<script type="application/ld+json">' + json.dumps(data) + '</script>')
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["price"],25.5)
        self.assertEqual(out[0]["currency"],"EUR")

    def test_permission_and_robots(self):
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"0"}), patch.object(v, "get_text") as get:
            with self.assertRaises(RuntimeError):
                v.fetch_html()
            get.assert_not_called()
        self.assertFalse(v.allowed_by_robots("User-agent: *\nDisallow: /catalog",v.SEARCH))
        self.assertFalse(v.allowed_by_robots("User-agent: *\nDisallow: /*?*",v.SEARCH))
        self.assertFalse(v.allowed_by_robots("<html>login</html>",v.SEARCH))
        self.assertTrue(v.allowed_by_robots("User-agent: *\nDisallow: /private",v.SEARCH))

    def test_price_matching(self):
        product = {"idProduct":1,"name":"Charizard [Energy Burn | Fire Spin]","idExpansion":1523}
        cm = ({"charizard":[product]}, {1:{"avg30":100}}, None, {1523:[product]})
        db = fetch.load_setdb()
        items = [{"id":"1","title":"Charizard 4/102","url":"https://www.vinted.se/items/1",
                  "price":20.0,"currency":"EUR"},
                 {"id":"2","title":"Charizard 4/102 PSA 10","url":"https://www.vinted.se/items/2",
                  "price":100.0,"currency":"SEK"},
                 {"id":"3","title":"Charizard 1st edition 4/102","url":"https://www.vinted.se/items/3",
                  "price":50.0,"currency":"SEK"}]
        cards = {c["id"]:c for c in v.build_cards(items,cm,11,db)}
        self.assertEqual(cards["1"]["currentPriceSek"],220)
        self.assertEqual(cards["1"]["normalPriceSek"],1100)
        self.assertEqual(cards["1"]["diffPct"],-80)
        self.assertEqual(cards["1"]["maxPriceExclCostsSek"],814)
        self.assertIsNone(cards["1"]["shippingSek"])
        self.assertIsNone(cards["1"]["buyerProtectionSek"])
        for id in ["2","3"]:
            self.assertIsNone(cards[id]["normalPriceSek"])
            self.assertIsNone(cards[id]["maxPriceExclCostsSek"])

    def test_failure_retains_previous_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"data.json"
            v.write_data(out, {"status":"ok","count":1,"cards":[{"id":"1"}],"generatedAt":"old"})
            with patch.object(v,"fetch_html",side_effect=RuntimeError("blockerad")), patch.object(sys,"argv",["fetch", "--output",str(out)]):
                self.assertEqual(v.main(),2)
            result=json.loads(out.read_text())
            self.assertEqual(result["status"],"error")
            self.assertEqual(result["generatedAt"],"old")
            self.assertEqual(result["cards"],[{"id":"1"}])


if __name__ == "__main__":
    unittest.main()
