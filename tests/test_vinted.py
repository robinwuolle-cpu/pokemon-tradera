#!/usr/bin/env python3
"""Offline regressionstester: inga anrop till Vinted eller Cardmarket."""
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta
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

    def test_catalog_fee(self):
        title = "Tyranitar 40/147, varumärke: Pokémon, skick: Bra, 803,29 kr, 850,95 kr"
        self.assertEqual(v.total_from_label(title, (803.29, "SEK")), (850.95, "SEK"))
        self.assertIsNone(v.total_from_label(title, (800, "SEK")))
        self.assertIsNone(v.total_from_label("Tyranitar 40/147, 803,29 kr, 850,95 kr", (803.29, "SEK")))
        item = {"id":"1","title":title,"url":"https://www.vinted.se/items/1","price":803.29,"currency":"SEK"}
        self.assertEqual(v.observed_total(item), ((850.95, "SEK"), "catalog-label"))
        self.assertEqual(v.observed_total({**item,"catalogTotal":860,"catalogTotalCurrency":"SEK"}), (None,"conflict"))
        self.assertIsNone(v.observed_total({**item,"title":"Tyranitar 40/147"})[0])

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
             "price":150.0,"currency":"SEK","seller":None,"sellerId":None,
             "sellerUrl":None,"sellerFeedback":None,"sellerImage":None,"sellerImageLarge":None,"sellerImages":[]}])

    def test_seller_link_grid_flight_and_jsonld(self):
        # Säljarlänk i grid-kortet: namn + profil-URL plockas ut så
        # sidan kan länka till säljarens Pokémonkort (garderoben).
        html = """
        <div data-testid="grid-item">
          <a href="/member/123456-poke_robin">poke_robin</a>
          <a data-testid="item--overlay-link" href="/items/123-charizard"
             title="Charizard 4/102"></a>
          <p data-testid="item--price-text">150 kr</p>
        </div>
        <div data-testid="grid-item">
          <a href="https://evil.example/member/999-fake">fake</a>
          <a href="/items/456-pikachu" title="Pikachu 85 SVP"></a>
          <p data-testid="item--price-text">50 kr</p>
        </div>
        """
        items = {x["id"]: x for x in v.extract_listings(html)}
        self.assertEqual(items["123"]["seller"], "poke_robin")
        self.assertEqual(items["123"]["sellerId"], "123456")
        self.assertEqual(items["123"]["sellerUrl"],
                         "https://www.vinted.se/member/123456-poke_robin")
        self.assertIsNone(items["456"]["sellerUrl"])  # främmande värd
        # Flight-datan (user-objekt) berikar när DOM:en saknar länk.
        import json as _json
        stream = _json.dumps({"items": {"items": [
            {"productItem": {"id": 789, "title": "Mew 151"},
             "user": {"id": 777, "login": "mew_seller"}}]}})
        flight = ('<script>self.__next_f.push([1,'
                  + _json.dumps("x" + stream) + '])</script>')
        html2 = flight + """
        <div data-testid="grid-item">
          <a href="/items/789-mew" title="Mew 151"></a>
          <p data-testid="item--price-text">80 kr</p>
        </div>"""
        item = v.extract_listings(html2)[0]
        self.assertEqual(item["seller"], "mew_seller")
        self.assertEqual(item["sellerUrl"],
                         "https://www.vinted.se/member/777")
        # JSON-LD-säljare.
        data = {"@type": "Product", "name": "Pikachu 85 SVP",
                "url": "/items/321-pikachu",
                "offers": {"price": 25, "priceCurrency": "SEK",
                           "seller": {"name": "pika_shop",
                                      "url": "/member/555-pika_shop"}}}
        out = v.extract_listings(
            '<script type="application/ld+json">'
            + _json.dumps(data) + '</script>')
        self.assertEqual(out[0]["seller"], "pika_shop")
        self.assertEqual(out[0]["sellerId"], "555")
        # sellerCount räknas per säljare i build_cards.
        db = fetch.load_setdb()
        cards = v.build_cards([
            {"id": "1", "title": "Pikachu", "url": "https://www.vinted.se/items/1",
             "price": 10.0, "currency": "SEK", "seller": "poke_robin",
             "sellerId": "123456",
             "sellerUrl": "https://www.vinted.se/member/123456-poke_robin"},
            {"id": "2", "title": "Mew", "url": "https://www.vinted.se/items/2",
             "price": 10.0, "currency": "SEK", "seller": "poke_robin",
             "sellerId": "123456",
             "sellerUrl": "https://www.vinted.se/member/123456-poke_robin"},
            {"id": "3", "title": "Eevee", "url": "https://www.vinted.se/items/3",
             "price": 10.0, "currency": "SEK"}], None, 11, db)
        counts = {c["id"]: c["sellerCount"] for c in cards}
        self.assertEqual(counts, {"1": 2, "2": 2, "3": None})

    def test_large_signed_photo_from_flight(self):
        # Popupen blev suddig med gridens 310x430. Vinted-URL:er är
        # signerade, så f800-varianten fångas ur flight-datan (samma
        # foto-token), aldrig genom att ändra storleken i URL:en.
        import json as _json
        small = ("https://images1.vinted.net/t/05_abc_XyZ/310x430/"
                 "aa11.webp?s=111")
        big = ("https://images1.vinted.net/t/05_abc_XyZ/f800/"
               "aa11.webp?s=222")
        other = ("https://images1.vinted.net/t/05_zzz_QwE/f800/"
                 "bb22.webp?s=333")
        self.assertEqual(v.largest_image([small, big, other]), big)
        stream = _json.dumps({"items": {"items": [
            {"productItem": {"id": 789, "title": "Mew 151",
                             "photo": {"url": small, "thumbnails": [
                                 {"url": small}, {"url": big}]}},
             "user": {"id": 777, "login": "mew_seller"}}]}})
        flight = ('<script>self.__next_f.push([1,'
                  + _json.dumps("x" + stream) + '])</script>')
        html = flight + """
        <div data-testid="grid-item">
          <a href="/items/789-mew" title="Mew 151"></a>
          <img src="%s">
          <p data-testid="item--price-text">80 kr</p>
        </div>""" % small
        item = v.extract_listings(html)[0]
        self.assertEqual(item["sellerImage"], small)
        self.assertEqual(item["sellerImageLarge"], big)
        self.assertEqual(item["sellerImages"], [big])

    def test_all_seller_photos_from_flight(self):
        # Annonsens alla foton (photos) till popupen: största
        # signerade varianten per foto, i ordning, inga dubbletter.
        import json as _json
        def u(tok, size, sig):
            return f"https://images1.vinted.net/t/{tok}/{size}/x.webp?s={sig}"
        stream = _json.dumps({"items": {"items": [
            {"productItem": {"id": 790, "title": "Mew 151", "photos": [
                {"url": u("05_aaa", "310x430", 1), "thumbnails": [
                    {"url": u("05_aaa", "310x430", 1)},
                    {"url": u("05_aaa", "f800", 2)}]},
                {"url": u("05_bbb", "310x430", 3), "thumbnails": [
                    {"url": u("05_bbb", "f800", 4)}]},
                {"url": u("05_ccc", "310x430", 5)}]},
             "user": {"id": 777, "login": "mew_seller"}}]}})
        flight = ('<script>self.__next_f.push([1,'
                  + _json.dumps("x" + stream) + '])</script>')
        html = flight + """
        <div data-testid="grid-item">
          <a href="/items/790-mew" title="Mew 151"></a>
          <img src="%s">
          <p data-testid="item--price-text">80 kr</p>
        </div>""" % u("05_aaa", "310x430", 1)
        item = v.extract_listings(html)[0]
        self.assertEqual(item["sellerImages"], [
            u("05_aaa", "f800", 2), u("05_bbb", "f800", 4),
            u("05_ccc", "310x430", 5)])
        self.assertEqual(item["sellerImageLarge"], u("05_aaa", "f800", 2))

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
                v.fetch_pages(10, 10)
            get.assert_not_called()
        self.assertFalse(v.allowed_by_robots("User-agent: *\nDisallow: /catalog",v.SEARCH))
        self.assertFalse(v.allowed_by_robots("User-agent: *\nDisallow: /*?*",v.SEARCH))
        self.assertFalse(v.allowed_by_robots("<html>login</html>",v.SEARCH))
        self.assertTrue(v.allowed_by_robots("User-agent: *\nDisallow: /private",v.SEARCH))

    @staticmethod
    def catalog_fixture(*ids):
        return "".join(f'<div data-testid="grid-item"><a href="/items/{i}-pikachu" title="Pikachu 85 SVP"></a><p data-testid="item--price-text">150 kr</p></div>' for i in ids)

    def test_multiscreen_deduplicates_and_stops_on_repeated_page(self):
        robots = "User-agent: *\nDisallow: /private\nCrawl-delay: 15"
        responses = [robots, self.catalog_fixture(1,2), self.catalog_fixture(2,3), self.catalog_fixture(1,3)]
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v, "get_text", side_effect=responses) as get, patch.object(v.time,"sleep") as sleep:
            items, pages, note = v.fetch_pages(10,10)
        self.assertEqual([x["id"] for x in items], ["1","2","3"])
        self.assertEqual(pages,3)
        self.assertIn("utan nya",note)
        self.assertEqual(get.call_count,4)
        self.assertTrue(get.call_args_list[2].args[0].endswith("&page=2"))
        self.assertTrue(all(c.args[0]==15 for c in sleep.call_args_list))

    def test_limit_ten_pages(self):
        robots = "User-agent: *\nDisallow: /private"
        responses = [robots] + [self.catalog_fixture(*range(p*60+1,p*60+61)) for p in range(10)]
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",side_effect=responses) as get, patch.object(v.time,"sleep"):
            items, pages, note = v.fetch_pages(10,10)
        self.assertEqual(len(items),600)
        self.assertEqual(pages,10)
        self.assertIsNone(note)
        self.assertEqual(get.call_count,11)

    def test_targeted_searches_first_and_listing_cap(self):
        robots = "User-agent: *\nDisallow: /private"
        # Riktad sökning först (id 100,101), sedan huvudflödet (1,2 / 3,4).
        responses = [robots, self.catalog_fixture(100,101),
                     self.catalog_fixture(1,2), self.catalog_fixture(3,4)]
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",side_effect=responses) as get, patch.object(v.time,"sleep") as sleep:
            items, pages, note = v.fetch_pages(2,10,searches=["Pokémon Charizard"],search_pages=1)
        self.assertEqual([x["id"] for x in items], ["100","101","1","2","3","4"])
        self.assertEqual(pages,3)
        self.assertIsNone(note)
        urls=[c.args[0] for c in get.call_args_list[1:]]
        self.assertIn("search_text=Pok%C3%A9mon%20Charizard", urls[0])
        self.assertIn("search_text=Pok%C3%A9mon&", urls[1])
        self.assertTrue(urls[2].endswith("&page=2"))
        self.assertTrue(all(c.args[0]==10 for c in sleep.call_args_list))
        # Taket: riktade fynd trängs aldrig ut av huvudflödet.
        responses = [robots, self.catalog_fixture(100,101), self.catalog_fixture(1,2)]
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",side_effect=responses), patch.object(v.time,"sleep"), patch.object(v,"MAX_LISTINGS",3):
            items, pages, note = v.fetch_pages(2,10,searches=["Pokémon PSA"],search_pages=1)
        self.assertEqual([x["id"] for x in items], ["100","101","1"])

    def test_twenty_pages_reach_1200(self):
        robots = "User-agent: *\nDisallow: /private"
        responses = [robots] + [self.catalog_fixture(*range(p*60+1,p*60+61)) for p in range(20)]
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",side_effect=responses) as get, patch.object(v.time,"sleep"):
            items, pages, note = v.fetch_pages(20,10)
        self.assertEqual(len(items),1200)
        self.assertEqual(pages,20)
        self.assertEqual(get.call_count,21)

    def test_robots_pauses_before_catalog(self):
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",return_value="User-agent: *\nDisallow: /catalog") as get, patch.object(v.time,"sleep"):
            with self.assertRaises(v.PauseScrape):
                v.fetch_pages(10,10)
        self.assertEqual(get.call_count,1)

    def test_rate_limit_stops_following_pages(self):
        error = urllib.error.HTTPError(v.SEARCH,429,"Too Many Requests",{"Retry-After":"172800"},None)
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), patch.object(v,"get_text",side_effect=["User-agent: *\nDisallow: /private", self.catalog_fixture(1),error]) as get, patch.object(v.time,"sleep"):
            with self.assertRaises(v.PauseScrape) as ctx:
                v.fetch_pages(10,10)
        self.assertEqual(get.call_count,3)
        self.assertGreater(ctx.exception.until, datetime.now(fetch.TZ)+timedelta(hours=47))

    def test_paused_snapshot_no_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"data.json"
            v.write_data(out, {"status":"paused","pauseToken":0,"pauseUntil":None,"cards":[{"id":"1"}]})
            with patch.object(v,"load_config",return_value=({"authorized":True},10,10,0)), patch.object(v,"fetch_pages") as get, patch.object(sys,"argv",["fetch","--output",str(out)]):
                self.assertEqual(v.main(),0)
                get.assert_not_called()
            self.assertEqual(json.loads(out.read_text())["cards"],[{"id":"1"}])
            self.assertFalse(v.pause_active(json.loads(out.read_text()),1,datetime.now(fetch.TZ)))

    def test_price_matching(self):
        product = {"idProduct":1,"name":"Charizard [Energy Burn | Fire Spin]","idExpansion":1523}
        cm = ({"charizard":[product]}, {1:{"avg30":100}}, None, {1523:[product]})
        db = fetch.load_setdb()
        # Angivet originalset: exakt. Utan setangivelse är
        # Charizard 4/102 tvetydig mot Classic-nytrycken (samma
        # tryckta nummer) och får inget pris — se test_matching.
        items = [{"id":"1","title":"Charizard 4/102 Base Set","url":"https://www.vinted.se/items/1",
                  "price":50.0,"currency":"EUR","catalogTotal":55,"catalogTotalCurrency":"EUR"},
                 {"id":"2","title":"Charizard 4/102 PSA 10","url":"https://www.vinted.se/items/2",
                  "price":100.0,"currency":"SEK"},
                 {"id":"3","title":"Charizard 1st edition 4/102","url":"https://www.vinted.se/items/3",
                  "price":50.0,"currency":"SEK"}]
        cards = {c["id"]:c for c in v.build_cards(items,cm,11,db)}
        self.assertEqual(cards["1"]["currentPriceSek"],550)
        self.assertEqual(cards["1"]["normalPriceSek"],1100)
        self.assertEqual(cards["1"]["diffPct"],-45)
        self.assertEqual(cards["1"]["buyerTotalPriceSek"],605)
        self.assertEqual(cards["1"]["maxTotalPriceExclShippingSek"],814)
        self.assertIsNone(cards["1"]["shippingSek"])
        self.assertEqual(cards["1"]["buyerProtectionSek"],55)
        for id in ["2","3"]:
            self.assertIsNone(cards[id]["normalPriceSek"])
            self.assertIsNone(cards[id]["maxPriceExclCostsSek"])
        # Misty 18/132 (Robin 2026-12-20): utan set = osäker mot
        # 30th-nytrycket; med Gym Heroes angivet men pris 67 kr
        # mot värde ~598 kr = misstänkt nytryck, inget fyndpris.
        gym1_prods = [{"idProduct":1000+i,"name":f"{n} [x]","idExpansion":1529}
                      for i,(_lid,n) in enumerate(db["by_id"]["gym1"]["cards"])]
        fetch._ALIGN_CACHE.clear()
        cm2 = ({}, {1017:{"avg30":54.4}}, None, {1529:gym1_prods})
        items2 = [{"id":"m1","title":"Misty 18/132","url":"https://www.vinted.se/items/m1",
                   "price":56.59,"currency":"SEK"},
                  {"id":"m2","title":"Misty 18/132 Gym Heroes","url":"https://www.vinted.se/items/m2",
                   "price":56.59,"currency":"SEK"}]
        cards2 = {c["id"]:c for c in v.build_cards(items2,cm2,11,db)}
        self.assertEqual(cards2["m1"]["cardmarket"]["confidence"],"uncertain")
        self.assertIsNone(cards2["m1"]["normalPriceSek"])
        self.assertIn("Classic Collection", cards2["m2"]["suspect"] or "")
        self.assertIsNone(cards2["m2"]["normalPriceSek"])

    def test_reprice_without_live_listing_fetch(self):
        prods=[{"idProduct":275071,"name":"Tyranitar","idExpansion":1537},
               {"idProduct":275112,"name":"Tyranitar","idExpansion":1537}]
        cm=({"tyranitar":prods},{275071:{"avg30":712.64},275112:{"avg30":43.79}},None,{1537:prods})
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"data.json"
            v.write_data(out, {"status":"ok","generatedAt":"old","eurSek":11,
                              "cards":[{"id":"123","title":"Tyranitar 40/147 Aquapolis, varumärke: Pokémon, skick: Bra, 803.29 kr, 850.95 kr","url":"https://www.vinted.se/items/123","price":803.29,"currency":"SEK","normalPriceSek":8102}]})
            with patch.object(v.fetch,"fetch_cardmarket",return_value=cm), patch.object(v,"fetch_pages") as get:
                self.assertEqual(v.reprice_existing(out),0)
                get.assert_not_called()
            data=json.loads(out.read_text());c=data["cards"][0]
            self.assertEqual(data["generatedAt"],"old")
            self.assertEqual(c["cardmarket"]["idProduct"],275112)
            self.assertEqual(c["normalPriceSek"],481.69)
            self.assertEqual(c["buyerTotalPriceSek"],850.95)
            self.assertEqual(c["buyerProtectionSek"],47.66)
            self.assertEqual(c["diffPct"],77)
            self.assertTrue(c["priceChartingUrl"].endswith("/tyranitar-40"))

    def test_shared_matcher_and_manual_index_protect_variants(self):
        prods=[{"idProduct":275071,"name":"Tyranitar","idExpansion":1537},
               {"idProduct":275112,"name":"Tyranitar","idExpansion":1537},
               {"idProduct":10,"name":"Umbreon","idExpansion":1537},
               {"idProduct":11,"name":"Umbreon","idExpansion":1537}]
        cm=({"tyranitar":prods[:2],"umbreon":prods[2:]},
            {275071:{"avg30":712.64},
             275112:{"avg30":43.79,"avg30-holo":120},
             10:{"avg30":20},11:{"avg30":60}},None,{1537:prods})
        db=fetch.load_setdb()
        self.assertEqual(fetch.match_by_number("Tyranitar H28/H32 Aquapolis",cm,db)["idProduct"],275071)
        self.assertEqual(fetch.match_by_number("Tyranitar 40/147 non-holo",cm,db)["avg30Eur"],43.79)
        self.assertEqual(fetch.match_by_number("Tyranitar 40/147 reverse holo",cm,db)["avg30Eur"],120)
        self.assertEqual(fetch.match_by_number("Umbreon 41/147 Aquapolis",cm,db)["confidence"],"uncertain")
        aqua=next(s for s in db["sets"] if s["id"]=="ecard2")
        manual=fetch.build_manual_index(cm,{"sets":[aqua]})["cards"]
        self.assertEqual(manual["ecard2|40"][3],275112)
        self.assertEqual(manual["ecard2|h28"][3],275071)
        self.assertNotIn("ecard2|41",manual)
        self.assertTrue(fetch.pricecharting_url("Tyranitar 40/147 Aquapolis",db).endswith("/tyranitar-40"))

    def test_30th_celebration_pikachu_ex(self):
        # Omvänd ID-ordning med olika priser: kortnumret måste styra.
        ids={"053":907660,"054":907661,"149":907756,"150":907757}
        prods=[{"idProduct":pid,"name":"Pikachu ex","idExpansion":7777}
               for pid in reversed(list(ids.values()))]
        # Setdb pekar på 6604, där det finns fyra parallella tryck.
        parallel=[{"idProduct":pid,"name":"Pikachu ex","idExpansion":6604}
                  for pid in (908031,908032,908132,908133)]
        cm=({"pikachu ex":prods+parallel}, {907660:{"avg30":0.87},
             907661:{"avg30":1.00},907756:{"avg30":38.11},
             907757:{"avg30":43.59}},None,{7777:prods,6604:parallel})
        db=fetch.load_setdb()
        for number,pid in ids.items():
            title=f"Pikachu ex {number}/128 30th Celebration Holo"
            m=fetch.match_by_number(title,cm,db)
            self.assertEqual(m["idProduct"],pid)
            self.assertEqual(m["idExpansion"],7777)
            self.assertEqual(m["confidence"],"exact")
            self.assertEqual(m["finish"],"holo")
            self.assertTrue(fetch.pricecharting_url(title,db).endswith("/pikachu-ex-"+str(int(number))))
        self.assertEqual(fetch.match_by_number("Pikachu ex 054/128 30th Celebration non-holo",cm,db)["confidence"],"uncertain")
        self.assertEqual(fetch.match_by_number("Pikachu ex 054/128 30th Celebration reverse holo",cm,db)["confidence"],"uncertain")
        title="Karta Pokemon TCG Pikachu ex 054/128 Double Rare Holo 30th Celebration 30C EN, varumärke: Pokémon, skick: Mycket bra, 15.45 kr, 23.72 kr"
        items=[{"id":"pikachu","title":title,"url":"https://www.vinted.se/items/123","price":15.45,"currency":"SEK"}]
        card=v.build_cards(items,cm,11.3685,db)[0]
        self.assertEqual(card["normalPriceSek"],11.37)
        self.assertEqual(card["buyerTotalPriceSek"],23.72)
        self.assertEqual(card["diffPct"],109)
        self.assertEqual(card["cardmarket"]["idProduct"],907661)
        # Ingen gissning om just rätt ID skulle saknas.
        missing=({ "pikachu ex":prods[:-3]},cm[1],None,{6604:prods[:-3]})
        self.assertEqual(fetch.match_by_number(title,missing,db)["confidence"],"uncertain")
        set30=next(s for s in db["sets"] if s["id"]=="30th")
        manual=fetch.build_manual_index(cm,{"sets":[set30]})["cards"]
        self.assertEqual(manual["30th|54"][3],907661)

    def test_detail_photos_all_gallery_not_related(self):
        # Robin 2026-12-19: bläddringen visade inte alla bilder på
        # Vinted. Katalogen bär bara huvudfotot; detaljsidans galleri
        # (photos med huvudfotots token) ger alla, relaterade
        # annonsers photos-listor får aldrig läcka in.
        def u(tok, size, sig):
            return f"https://images1.vinted.net/t/{tok}/{size}/x.webp?s={sig}"
        main = u("05_aaa", "310x430", 1)
        stream = json.dumps({"item": {"id": 790, "photos": [
            {"url": main, "thumbnails": [{"url": main},
                                         {"url": u("05_aaa", "f800", 2)}]},
            {"url": u("05_bbb", "310x430", 3), "thumbnails": [
                {"url": u("05_bbb", "f800", 4)}]},
            {"url": u("05_ccc", "f800", 5)}]},
            "related": [{"id": 791, "photos": [
                {"url": u("05_zzz", "f800", 6)},
                {"url": u("05_yyy", "f800", 7)}]}]})
        html = ('<script>self.__next_f.push([1,'
                + json.dumps("x" + stream) + '])</script>')
        self.assertEqual(v.extract_item_photos(html, main), [
            u("05_aaa", "f800", 2), u("05_bbb", "f800", 4),
            u("05_ccc", "f800", 5)])
        # JSON-LD-bildlista som reserv, samma huvudfoto-krav.
        ld = {"@type": "Product", "name": "Mew",
              "image": [main, u("05_bbb", "f800", 4)]}
        html_ld = ('<script type="application/ld+json">'
                   + json.dumps(ld) + '</script>')
        self.assertEqual(v.extract_item_photos(html_ld, main),
                         [main, u("05_bbb", "f800", 4)])
        self.assertEqual(v.extract_item_photos(html_ld, u("05_qqq", "f800", 9)), [])

    def test_detail_enrichment_cap_cache_and_robots(self):
        def u(tok, size, sig):
            return f"https://images1.vinted.net/t/{tok}/{size}/x.webp?s={sig}"
        def card(i, tok):
            return {"id": str(i), "url": f"https://www.vinted.se/items/{i}-mew",
                    "sellerImage": u(tok, "310x430", 1),
                    "sellerImageLarge": u(tok, "f800", 2),
                    "sellerImages": [u(tok, "f800", 2)]}
        cards = [card(1, "05_aaa"), card(2, "05_bbb"), card(3, "05_ccc")]
        detail = ('<script type="application/ld+json">' + json.dumps(
            {"@type": "Product", "name": "Mew",
             "image": [u("05_aaa", "f800", 2), u("05_bak", "f800", 3)]})
            + '</script>')
        def fake_get(url):
            return "User-agent: *\nDisallow: /private" if url.endswith("/robots.txt") else detail
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED": "1"}), \
                patch.object(v, "catalog_text", side_effect=fake_get), \
                patch.object(v.time, "sleep") as sleep:
            self.assertEqual(v.enrich_detail_photos(cards, 10, 1), 1)
        sleep.assert_called_once_with(10)
        self.assertTrue(cards[0]["imagesChecked"])
        self.assertEqual(cards[0]["sellerImages"],
                         [u("05_aaa", "f800", 2), u("05_bak", "f800", 3)])
        self.assertNotIn("imagesChecked", cards[1])
        # Cache från förra körningen bevaras bara vid samma huvudfoto.
        listings = [card(1, "05_aaa"), card(2, "05_ny")]
        old = {"cards": [{**cards[0]}, {**card(2, "05_bbb"),
                                        "imagesChecked": True}]}
        self.assertEqual(v.merge_previous_photos(listings, old), 1)
        self.assertTrue(listings[0]["imagesChecked"])
        self.assertNotIn("imagesChecked", listings[1])
        # robots.txt som spärrar detaljsidan stoppar allt (paus).
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED": "1"}), \
                patch.object(v, "catalog_text",
                             return_value="User-agent: *\nDisallow: /items/"):
            with self.assertRaises(v.PauseScrape):
                v.enrich_detail_photos([card(9, "05_aaa")], 10, 5)

    def test_seller_name_not_blocked_by_url_only_source(self):
        # Regression (live: sellerUrl/sellerId 1200/1200, seller 0):
        # grid/JSON-LD gav bara profil-URL+id utan namn, och flight-
        # berikningen hoppades över eftersom sellerUrl redan fanns.
        # Namnet ska fyllas fältvis ur samma katalog-HTML.
        stream = json.dumps({"items": {"items": [
            {"productItem": {"id": 789, "title": "Mew 151"},
             "user": {"id": 777, "login": "mew_seller"}}]}})
        flight = ('<script>self.__next_f.push([1,'
                  + json.dumps("x" + stream) + '])</script>')
        html = flight + """
        <div data-testid="grid-item">
          <a href="/member/777">Se profil</a>
          <a href="/items/789-mew" title="Mew 151"></a>
          <p data-testid="item--price-text">80 kr</p>
        </div>"""
        item = v.extract_listings(html)[0]
        self.assertEqual(item["seller"], "mew_seller")
        self.assertEqual(item["sellerId"], "777")
        # Login i egen flight-chunk utanför items + JSON-LD-säljare
        # med bara URL: namnregistret kopplar via exakt sellerId.
        stream2 = ('{"id":790,"title":"Mew",'
                   '"user":{"id":888,"login":"flat_seller"}}'
                   '{"user":{"id":999,"login":"annan_saljare"}}')
        flight2 = ('<script>self.__next_f.push([1,'
                   + json.dumps(stream2) + '])</script>')
        ld = {"@type": "Product", "name": "Mew 151",
              "url": "/items/790-mew",
              "offers": {"price": 80, "priceCurrency": "SEK",
                         "seller": {"url": "/member/888"}}}
        html2 = (flight2 + '<script type="application/ld+json">'
                 + json.dumps(ld) + '</script>')
        item2 = v.extract_listings(html2)[0]
        self.assertEqual(item2["seller"], "flat_seller")  # inte 999:s
        # Tvetydigt: två olika login för samma id -> inget namn.
        stream3 = ('{"user":{"id":777,"login":"forsta"}}'
                   '{"user":{"id":777,"login":"andra"}}')
        flight3 = ('<script>self.__next_f.push([1,'
                   + json.dumps(stream3) + '])</script>')
        self.assertNotIn("777", v.seller_name_registry(flight3))
        self.assertIsNone(v.dom_seller_name("Se profil"))
        self.assertIsNone(v.dom_seller_name("Följ"))
        self.assertEqual(v.dom_seller_name("@poke_robin 12 omdömen"),
                         "poke_robin")
        # build_cards: namn propagerar till samma sellerId.
        cards = v.build_cards([
            {"id": "1", "title": "Mew", "url": "https://www.vinted.se/items/1",
             "price": 10.0, "currency": "SEK", "seller": "mew_seller",
             "sellerId": "777", "sellerUrl": "https://www.vinted.se/member/777"},
            {"id": "2", "title": "Eevee", "url": "https://www.vinted.se/items/2",
             "price": 10.0, "currency": "SEK", "seller": None,
             "sellerId": "777", "sellerUrl": "https://www.vinted.se/member/777"},
            {"id": "3", "title": "Pikachu", "url": "https://www.vinted.se/items/3",
             "price": 10.0, "currency": "SEK", "seller": None,
             "sellerId": "888", "sellerUrl": "https://www.vinted.se/member/888"}],
            None, 11, fetch.load_setdb())
        self.assertEqual({c["id"]: c["seller"] for c in cards},
                         {"1": "mew_seller", "2": "mew_seller", "3": None})

    def test_detail_seller_name_same_fetch_and_cache(self):
        # Detaljsidan hämtas redan för foton (tak 200, 10 s paus,
        # robots/stopp): namnet läses ur samma HTML, bara för exakt
        # sellerId / den egna annonsens JSON-LD — aldrig relaterades.
        detail = ('<a href="/member/999-relaterad">relaterad</a>'
                  '<a href="/member/777-mew_seller">mew_seller</a>')
        self.assertEqual(v.extract_item_seller(detail, "777", "1"),
                         ("mew_seller", "777",
                          "https://www.vinted.se/member/777"))
        self.assertEqual(v.extract_item_seller(detail, "888", "3"),
                         (None, None, None))
        ld = {"@type": "Product", "name": "Mew",
              "url": "/items/1-mew",
              "offers": {"price": 80, "priceCurrency": "SEK",
                         "seller": {"name": "jsonld_seller"}}}
        html_ld = ('<script type="application/ld+json">'
                   + json.dumps(ld) + '</script>')
        self.assertEqual(v.extract_item_seller(html_ld, "777", "1")[0],
                         "jsonld_seller")
        # Annan annons JSON-LD (relaterad) ger inget namn.
        self.assertEqual(v.extract_item_seller(html_ld, "777", "2"),
                         (None, None, None))
        def card(i, uid):
            return {"id": str(i), "url": f"https://www.vinted.se/items/{i}-mew",
                    "seller": None, "sellerId": uid,
                    "sellerUrl": f"https://www.vinted.se/member/{uid}",
                    "sellerImage": None, "sellerImages": [],
                    "imagesChecked": True}
        cards = [card(1, "777"), card(2, "777"), card(3, "888")]
        def fake_get(url):
            if url.endswith("/robots.txt"):
                return "User-agent: *\nDisallow: /private"
            return detail if "/items/1-" in url else "<html>ingen saljare</html>"
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED": "1"}), \
                patch.object(v, "catalog_text", side_effect=fake_get) as get, \
                patch.object(v.time, "sleep") as sleep:
            # Fotona redan kontrollerade: namnlösa ingår i samma tak.
            # Kort 2 får namnet via samma sellerId och hämtas inte.
            self.assertEqual(v.enrich_detail_photos(cards, 10, 10), 2)
        self.assertEqual(get.call_count, 3)  # robots + 2 detaljsidor
        self.assertTrue(all(c.args[0] == 10 for c in sleep.call_args_list))
        self.assertEqual([c["seller"] for c in cards],
                         ["mew_seller", "mew_seller", None])
        self.assertTrue(cards[2]["sellerChecked"])
        # Nästa körning: namn + sellerChecked bevaras utan anrop.
        listings = [card(1, "777"), card(3, "888"), card(4, "555")]
        old = {"cards": cards}
        self.assertEqual(v.merge_previous_sellers(listings, old), 1)
        self.assertEqual(listings[0]["seller"], "mew_seller")
        self.assertTrue(listings[1]["sellerChecked"])
        self.assertNotIn("sellerChecked", listings[2])

    def test_detail_deadline_stops_before_timeout(self):
        # Regression 2026-12-19: 200 detaljsidor à 10 s + katalog
        # ~38 min > workflowens timeout 25 min, datan skrevs
        # först i slutet så schemalagda fullhämtningar aldrig
        # landade. Deadline ska bryta i tid och returnera hunnna.
        def card(i):
            return {"id": i, "url": f"https://www.vinted.se/items/{i}-x",
                    "sellerImage": None, "sellerImages": []}
        cards = [card(1), card(2), card(3)]
        detail = '<script type="application/ld+json">' + json.dumps(
            {"@type": "Product", "name": "Mew", "image": []}) + '</script>'
        def fake_get(url):
            return "User-agent: *\nDisallow: /private" \
                if url.endswith("/robots.txt") else detail
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED": "1"}), \
                patch.object(v, "catalog_text", side_effect=fake_get), \
                patch.object(v.time, "sleep"), \
                patch.object(v.time, "monotonic",
                             side_effect=[0, 100, 1000]):
            done = v.enrich_detail_photos(cards, 10, 3, deadline=500)
        self.assertEqual(done, 2)
        self.assertNotIn("imagesChecked", cards[0])
        self.assertIn("detailRetryAfter", cards[0])
        self.assertNotIn("imagesChecked", cards[2])

    def test_failure_retains_previous_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"data.json"
            v.write_data(out, {"status":"ok","count":1,"cards":[{"id":"1"}],"generatedAt":"old"})
            with patch.object(v,"fetch_pages",side_effect=RuntimeError("blockerad")), patch.object(v,"load_config",return_value=({"authorized":True},10,10,0)), patch.object(sys,"argv",["fetch", "--output",str(out)]):
                self.assertEqual(v.main(),2)
            result=json.loads(out.read_text())
            self.assertEqual(result["status"],"error")
            self.assertEqual(result["generatedAt"],"old")
            self.assertEqual(result["cards"],[{"id":"1"}])

    def test_catalog_partial_results_with_global_pause(self):
        robots = "User-agent: *\nDisallow: /private"
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"data.json"
            with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                    patch.object(v, "get_text", side_effect=[robots, self.catalog_fixture(1,2), v.PauseScrape("redirect")]) as get, \
                    patch.object(v.time, "sleep"), patch.object(v, "load_config", return_value=({"authorized":True,"detail_photo_limit":5},10,10,0)), \
                    patch.object(v.fetch, "fetch_cardmarket", return_value=None), patch.object(v.fetch, "eur_sek", return_value=(11,"test")), \
                    patch.object(sys, "argv", ["fetch","--output",str(out)]):
                self.assertEqual(v.main(),2)
                self.assertEqual(get.call_count,3)
                data=json.loads(out.read_text())
                self.assertEqual(data["status"],"paused")
                self.assertFalse(data["catalogComplete"])
                self.assertEqual(data["failureStage"],"catalog")
                self.assertEqual({c["id"] for c in data["cards"]},{"1","2"})
                self.assertEqual(data["pagesFetched"],1)
                self.assertEqual(v.main(),0)
                self.assertEqual(get.call_count,3)

    def test_detail_partial_checkpoint_and_count(self):
        robots = "User-agent: *\nDisallow: /private\nCrawl-delay: 20"
        items=v.extract_listings(self.catalog_fixture(1,2))
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"data.json"
            def fake_get(url):
                self.assertTrue(out.exists(), "Katalogen måste sparas först")
                self.assertEqual(json.loads(out.read_text())["count"],2)
                if "/items/1-" in url:
                    return "<html>tom detalj</html>"
                raise v.PauseScrape("redirect")
            def pages(*a, **kw):
                kw["context"].update(robots_text=robots, delay=20)
                return items,1,None
            with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                    patch.object(v, "fetch_pages", side_effect=pages), patch.object(v,"catalog_text",side_effect=fake_get) as get, \
                    patch.object(v.time,"sleep") as sleep, patch.object(v,"load_config",return_value=({"authorized":True,"detail_photo_limit":5},10,10,0)), \
                    patch.object(v.fetch,"fetch_cardmarket",return_value=None), patch.object(v.fetch,"eur_sek",return_value=(11,"test")), \
                    patch.object(sys,"argv",["fetch","--output",str(out)]):
                self.assertEqual(v.main(),2)
                self.assertEqual(get.call_count,2)  # samma robots.txt återanvänds
                self.assertTrue(all(c.args[0]==20 for c in sleep.call_args_list))
            data=json.loads(out.read_text())
            self.assertEqual(data["status"],"paused")
            self.assertEqual(data["failureStage"],"details")
            self.assertTrue(data["catalogComplete"])
            self.assertEqual(data["detailPhotosFetched"],1)
            self.assertEqual(data["detailRequests"],2)
            self.assertEqual(data["count"],2)

    def test_gone_detail_cached_but_access_denial_stops(self):
        robots="User-agent: *\nDisallow: /private"
        cards=v.extract_listings(self.catalog_fixture(1,2,3))
        gone=urllib.error.HTTPError(cards[0]["url"],404,"Gone",{},None)
        blocked=urllib.error.HTTPError(cards[1]["url"],403,"Forbidden",{},None)
        stats={}
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                patch.object(v,"get_text",side_effect=[gone,blocked]) as get, patch.object(v.time,"sleep"):
            with self.assertRaises(v.PauseScrape):
                v.enrich_detail_photos(cards,10,3,robots_text=robots,stats=stats)
            self.assertEqual(get.call_count,2)
        self.assertEqual(stats["gone"],1)
        self.assertEqual(stats["attempted"],2)
        self.assertIn("detailRetryAfter",cards[0])
        fresh=v.extract_listings(self.catalog_fixture(1))
        v.merge_previous_photos(fresh,{"cards":cards})
        with patch.object(v,"get_text") as get:
            self.assertEqual(v.enrich_detail_photos(fresh,10,3),0)
            get.assert_not_called()

    def test_retry_after_cannot_be_overridden_by_token(self):
        now=datetime.now(fetch.TZ)
        old={"status":"paused","pauseToken":0,"pauseUntil":(now+timedelta(days=1)).isoformat()}
        self.assertTrue(v.pause_active(old,1,now))
        self.assertFalse(v.pause_active(old,1,now+timedelta(days=2)))

    def test_strict_same_item_canonical_redirect(self):
        src=v.BASE+"/items/11265586115-karta-pokemon-gengar-ex-104162"
        dst=src+"purpleheart"
        self.assertEqual(v.canonical_item_redirect(src,dst,307),dst)
        for bad in (src, dst+"?token=x", dst+"#fragment", v.BASE+"/login",
                    v.BASE+"/items/123-other", dst.replace("https:", "http:"),
                    dst.replace("www.vinted.se", "vinted.se"),
                    dst.replace("www.vinted.se", "www.vinted.se.evil.test")):
            self.assertIsNone(v.canonical_item_redirect(src,bad,307),bad)
        self.assertIsNone(v.canonical_item_redirect(src,dst,302))
        handler=v.NoRedirect()
        import urllib.request
        with self.assertRaises(v.CanonicalItemRedirect):
            handler.redirect_request(urllib.request.Request(src),None,307,"",{},dst)
        with self.assertRaises(v.PauseScrape) as ctx:
            handler.redirect_request(urllib.request.Request(src),None,307,"",{},v.BASE+"/login")
        self.assertNotIsInstance(ctx.exception,v.CanonicalItemRedirect)

    def test_canonical_redirect_respects_delay_robots_cap_and_no_chain(self):
        src=v.BASE+"/items/11265586115-gengar"
        dst=src+"purpleheart"
        robots="User-agent: *\nDisallow: /private\nCrawl-delay: 20"
        def card():
            return {"id":"11265586115","url":src}
        stats={}
        with patch.dict(os.environ,{"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                patch.object(v,"catalog_text",side_effect=[v.CanonicalItemRedirect(dst),"<html>detail</html>"]) as get, \
                patch.object(v.time,"sleep") as sleep:
            cards=[card()]
            self.assertEqual(v.enrich_detail_photos(cards,10,2,robots_text=robots,stats=stats),1)
            self.assertEqual([c.args[0] for c in get.call_args_list],[src,dst])
            self.assertEqual([c.args[0] for c in sleep.call_args_list],[20,20])
            self.assertEqual(stats["attempted"],2)
            self.assertEqual(stats["canonicalRedirects"],1)
            self.assertEqual(cards[0]["url"],dst)
        with patch.dict(os.environ,{"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                patch.object(v,"catalog_text",side_effect=v.CanonicalItemRedirect(dst)) as get, patch.object(v.time,"sleep"):
            self.assertEqual(v.enrich_detail_photos([card()],10,1,robots_text=robots),0)
            self.assertEqual(get.call_count,1)
        disallow=robots+"\nDisallow: "+dst.removeprefix(v.BASE)
        with patch.dict(os.environ,{"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                patch.object(v,"catalog_text",side_effect=v.CanonicalItemRedirect(dst)) as get, patch.object(v.time,"sleep"):
            with self.assertRaises(v.PauseScrape):
                v.enrich_detail_photos([card()],10,2,robots_text=disallow)
            self.assertEqual(get.call_count,1)
        with patch.dict(os.environ,{"VINTED_SCRAPING_AUTHORIZED":"1"}), \
                patch.object(v,"catalog_text",side_effect=[v.CanonicalItemRedirect(dst),v.CanonicalItemRedirect(dst+"2")]) as get, patch.object(v.time,"sleep"):
            with self.assertRaises(v.PauseScrape):
                v.enrich_detail_photos([card()],10,3,robots_text=robots)
            self.assertEqual(get.call_count,2)


class SellerFeedbackTests(unittest.TestCase):
    def test_feedback_from_user_object(self):
        self.assertEqual(
            v.seller_feedback({"feedback_count": 42,
                               "feedback_reputation": 0.98}),
            {"count": 42, "reputation": 0.98})
        self.assertEqual(
            v.seller_feedback({"positive_feedback_count": 9,
                               "negative_feedback_count": 1}),
            {"pos": 9, "neg": 1, "count": 10})
        self.assertIsNone(v.seller_feedback({"login": "x"}))
        self.assertIsNone(v.seller_feedback(None))

    def test_feedback_registry_exact_seller(self):
        html = ('<script>self.__next_f.push([1,"'
                + json.dumps(json.dumps(
                    {"user": {"id": 777, "login": "mew_seller",
                              "feedback_count": 42,
                              "feedback_reputation": 0.98}}))[1:-1]
                + '"])</script>')
        self.assertEqual(v.flight_seller_feedback(html),
                         {"777": {"count": 42, "reputation": 0.98}})

    def test_no_seller_photo_recovery(self):
        # Robin 2026-12-20: Gyarados 8/110 (och Nidorino) på Vinted
        # visade bara platshållaren — katalogen gav inget huvudfoto.
        def u(tok, size, sig):
            return f"https://images1.vinted.net/t/{tok}/{size}/x.webp?s={sig}"
        # Detaljsida utan katalogfoto: bara exakt annons-id gäller.
        ld = {"@type": "Product", "name": "Gyarados 8/110",
              "url": "https://www.vinted.se/items/11249483651-gyarados",
              "image": [u("05_gya", "f800", 1), u("05_bak", "f800", 2)]}
        related = {"@type": "Product", "name": "Annan",
                   "url": "https://www.vinted.se/items/999-annan",
                   "image": [u("05_rel", "f800", 3)]}
        html = ('<meta property="og:image" content="'
                + u("05_gya", "310x430", 4) + '">'
                '<script type="application/ld+json">'
                + json.dumps([ld, related]) + '</script>')
        self.assertEqual(
            v.extract_item_photos(html, None, "11249483651"),
            [u("05_gya", "f800", 1), u("05_bak", "f800", 2)])
        # Utan id och utan huvudfoto gissas aldrig relaterade foton.
        self.assertEqual(v.extract_item_photos(html, None), [])
        self.assertEqual(v.extract_item_photos(html, None, "999"),
                         [u("05_rel", "f800", 3)])
        # Katalogen tappade bilden en körning: förra fotot behålls.
        listings = [{"id": "7", "sellerImage": None,
                     "sellerImageLarge": None, "sellerImages": []}]
        old = {"cards": [{"id": "7", "sellerImage": u("05_aaa", "310x430", 1),
                          "sellerImageLarge": u("05_aaa", "f800", 2),
                          "sellerImages": [u("05_aaa", "f800", 2)],
                          "imagesChecked": True}]}
        self.assertEqual(v.merge_previous_photos(listings, old), 1)
        self.assertEqual(listings[0]["sellerImage"],
                         u("05_aaa", "310x430", 1))
        self.assertTrue(listings[0]["imagesChecked"])
        # Bildlösa detaljhämtas först och får sellerImage satt.
        cards = [
            {"id": "1", "url": "https://www.vinted.se/items/1-mew",
             "sellerImage": u("05_aaa", "310x430", 1),
             "sellerImages": [u("05_aaa", "f800", 2)]},
            {"id": "2", "url": "https://www.vinted.se/items/2-gyarados",
             "sellerImage": None, "sellerImages": []}]
        detail = ('<script type="application/ld+json">' + json.dumps(
            {"@type": "Product", "name": "Gyarados",
             "url": "https://www.vinted.se/items/2-gyarados",
             "image": [u("05_gya", "f800", 5)]}) + '</script>')
        def fake_get(url):
            return ("User-agent: *\nDisallow: /private"
                    if url.endswith("/robots.txt") else detail)
        with patch.dict(os.environ, {"VINTED_SCRAPING_AUTHORIZED": "1"}), \
                patch.object(v, "catalog_text", side_effect=fake_get), \
                patch.object(v.time, "sleep"):
            self.assertEqual(v.enrich_detail_photos(cards, 10, 1), 1)
        self.assertEqual(cards[1]["sellerImage"], u("05_gya", "f800", 5))
        self.assertNotIn("imagesChecked", cards[0])


if __name__ == "__main__":
    unittest.main()
