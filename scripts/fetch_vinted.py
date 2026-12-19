#!/usr/bin/env python3
"""Vinted-katalogens publika HTML (inte privata API:er).

Kör endast mot Vinted med deras tillstånd. Inga inloggningar, cookies,
proxyrotationer, CAPTCHA-lösare eller återförsök vid blockering. --html kan
analysera lokalt sparad HTML som du har rätt att använda; inga Vinted-anrop.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

import fetch

BASE = "https://www.vinted.se"
USER_AGENT = "PokemonPriceComparison/1.0"
SEARCH = BASE + "/catalog?search_text=Pok%C3%A9mon&order=newest_first"
MAX_BYTES = 8_000_000
LIMIT = 60  # maximalt antal verifierade annonser per katalogsida
MAX_PAGES = 20  # huvudflödet: 20 sidor à 60 = upp till 1 200 annonser
MAX_LISTINGS = 1200  # tak för unika annonser per körning (riktade sökningar räknas in)
MAX_SEARCHES = 8  # riktade sökord (Charizard/PSA/sealed ...) utöver huvudflödet
MAX_DETAIL_PHOTOS = 200  # annonsdetaljsidor per körning för alla säljarfoton
MIN_DELAY = 10  # sekunder mellan katalogförfrågningar
CONFIG = fetch.ROOT / "config/vinted.json"
OUT = fetch.ROOT / "data/vinted.json"


def vinted_url(value):
    if not isinstance(value, str) or not value:
        return None
    u = urllib.parse.urlsplit(urllib.parse.urljoin(BASE, value))
    if u.scheme != "https" or u.netloc not in {"www.vinted.se", "vinted.se"}:
        return None
    if not re.fullmatch(r"/items/\d+(?:-[^/]+)?/?", u.path):
        return None
    return BASE + u.path.rstrip("/")


def listing_id(url):
    return re.match(r".*/items/(\d+)", url).group(1)


def member_url(value):
    """Säljarens profilsida på vinted.se (/member/<id>[-login]).

    Bara https på vinted.se med numeriskt id; annars None så sidan
    aldrig länkar till en främmande URL ur HTML:en.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    u = urllib.parse.urlsplit(urllib.parse.urljoin(BASE, value.strip()))
    if u.scheme != "https" or u.netloc not in {"www.vinted.se", "vinted.se"}:
        return None
    if not re.fullmatch(r"/member/\d+(?:-[^/]+)?/?", u.path):
        return None
    return BASE + u.path.rstrip("/")


def seller_info(user):
    """(namn, id, profil-URL) ur ett user/seller-objekt, annars Nones.

    Katalogens user-objekt har id + login (+ ibland profile_url);
    JSON-LD-säljare har name + url. Saknas id men URL finns plockas
    id:t ur URL:en. Inget gissas: utan id/URL blir det ingen länk.
    """
    if not isinstance(user, dict):
        return None, None, None
    url = member_url(user.get("profile_url") or user.get("profileUrl")
                     or user.get("url"))
    uid = user.get("id")
    uid = str(uid) if isinstance(uid, (int, str)) and str(uid).isdigit() else None
    if url and not uid:
        uid = re.match(r".*/member/(\d+)", url).group(1)
    if uid and not url:
        url = f"{BASE}/member/{uid}"
    name = user.get("login") or user.get("name") or user.get("username")
    name = " ".join(name.split()).lstrip("@") if isinstance(name, str) else None
    if name and (len(name) > 60 or " " in name and user.get("login")):
        name = name.split()[0]
    if not name and url:
        m = re.fullmatch(r".*/member/\d+-(.+)", url)
        name = urllib.parse.unquote(m.group(1)) if m else None
    return (name or None), uid, url


def flight_stream(html):
    """Next.js flight-datan som en sammanhängande JSON-ström."""
    parts, start = [], 'self.__next_f.push([1,"'
    i = html.find(start)
    while i >= 0:
        j = html.find('"]) </script>', i)
        if j < 0:
            j = html.find('"])</script>', i)
        if j < 0:
            break
        try:
            parts.append(json.loads('"' + html[i + len(start):j] + '"'))
        except ValueError:
            pass
        i = html.find(start, j)
    return "".join(parts)


def photo_token(url):
    m = re.search(r"/t/([^/]+)/", url or "")
    return m.group(1) if m else None

def flight_sellers(html):
    """Säljare per annons-id ur Next.js flight-datan i katalogsidan.

    Katalogkorten bär ett user-objekt (id + login) i den inbäddade
    JSON-strömmen även när grid-DOM:en saknar säljarlänk. Bara
    berikning av redan extraherade annonser — inga nya annonser
    skapas härifrån.
    """
    stream = flight_stream(html)
    sellers = {}
    mark = '"items":'
    at = stream.find(mark)
    while at >= 0:
        try:
            pos = at + len(mark)
            while pos < len(stream) and stream[pos] in " \t\r\n":
                pos += 1
            catalogue, _ = json.JSONDecoder().raw_decode(stream, pos)
        except ValueError:
            at = stream.find(mark, at + len(mark))
            continue
        for entry in catalogue.get("items", []) if isinstance(catalogue, dict) else []:
            if not isinstance(entry, dict):
                continue
            item = entry.get("productItem") or entry
            if not isinstance(item, dict) or item.get("id") is None:
                continue
            info = seller_info(entry.get("user") or item.get("user"))
            if info[2]:
                sellers[str(item["id"])] = info
        at = stream.find(mark, at + len(mark))
    return sellers


def seller_image(value):
    """Säljarens annonsbild från katalogen (JSON-LD eller grid-img).

    Bara https på Vinteds bildvärdar (*.vinted.net); annars None så
    sidan faller tillbaka på kortbild/platshållare i stället för en
    främmande URL ur HTML:en.
    """
    if isinstance(value, list):
        for v in value:
            img = seller_image(v)
            if img:
                return img
        return None
    if isinstance(value, dict):
        value = value.get("url") or value.get("contentUrl")
    if not isinstance(value, str) or not value.strip():
        return None
    u = urllib.parse.urlsplit(urllib.parse.urljoin(BASE, value.strip()))
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not (host == "vinted.net" or host.endswith(".vinted.net")):
        return None
    return urllib.parse.urlunsplit((u.scheme, u.netloc, u.path, u.query, ""))


def image_size_score(url):
    """Storlekspoäng ur Vinted-bildens sökväg (f800, 310x430 ...)."""
    m = re.search(r"/f(\d+)/", url or "")
    if m:
        return int(m.group(1))
    m = re.search(r"/(\d+)x(\d+)/", url or "")
    return max(int(m.group(1)), int(m.group(2))) if m else 0


def largest_image(value):
    """Största signerade Vinted-bilden ur sträng/lista/objekt.

    Vinted signerar bild-URL:er (?s= täcker sökvägen), så storleken
    kan inte ändras i efterhand — den större varianten (f800) måste
    fångas där den redan finns i katalogdatan. Bara samma foto
    (samma t/<token>/) som den minsta varianten väljs, aldrig ett
    annat foto ur annonsen.
    """
    urls = []

    def collect(v):
        if isinstance(v, str):
            img = seller_image(v)
            if img:
                urls.append(img)
        elif isinstance(v, list):
            for x in v:
                collect(x)
        elif isinstance(v, dict):
            for k in ("url", "contentUrl", "src"):
                if isinstance(v.get(k), str):
                    collect(v[k])
            for k in ("thumbnails", "photos", "photo", "images", "image"):
                if k in v:
                    collect(v[k])

    collect(value)
    if not urls:
        return None
    def token(u):
        m = re.search(r"/t/([^/]+)/", u)
        return m.group(1) if m else u
    first = token(urls[0])
    same = [u for u in urls if token(u) == first] or urls
    return max(same, key=image_size_score)


def all_seller_images(value):
    """Alla säljarbilder, största signerade varianten per foto.

    Katalogens flight-data/JSON-LD kan bära annonsens alla foton
    (photos-lista med thumbnails i flera storlekar per foto).
    Gruppera på foto-token (t/<token>/) och välj största varianten
    per foto, i den ordning fotona först syns — popupen bläddrar
    dem alla. Bara https på *.vinted.net (seller_image-validering).
    """
    urls = []
    def collect(v):
        if isinstance(v, str):
            img = seller_image(v)
            if img:
                urls.append(img)
        elif isinstance(v, list):
            for x in v:
                collect(x)
        elif isinstance(v, dict):
            for k in ("url", "contentUrl", "src"):
                if isinstance(v.get(k), str):
                    collect(v[k])
            for k in ("thumbnails", "photos", "photo", "images", "image"):
                if k in v:
                    collect(v[k])
    collect(value)
    best, order = {}, []
    for u in urls:
        m = re.search(r"/t/([^/]+)/", u)
        key = m.group(1) if m else u
        if key not in best:
            order.append(key)
            best[key] = u
        elif image_size_score(u) > image_size_score(best[key]):
            best[key] = u
    return [best[k] for k in order][:20]


def merge_seller_images(*lists):
    """Slå ihop bildlistor utan dubbletter (största varianten vinner)."""
    return all_seller_images([u for lst in lists for u in (lst or [])])


def flight_photos(html):
    """Alla signerade foton per annons-id ur flight-datan.

    Katalogkorten bär fotoobjekt med flera signerade storlekar
    (310x430 i griden, f800 för galleriet) och ibland annonsens alla
    foton (photos). Returnerar {id: [största varianten per foto]}.
    Bara berikning av redan extraherade annonser — inga nya
    annonser skapas härifrån.
    """
    stream = flight_stream(html)
    photos = {}
    mark = '"items":'
    at = stream.find(mark)
    while at >= 0:
        try:
            pos = at + len(mark)
            while pos < len(stream) and stream[pos] in " \t\r\n":
                pos += 1
            catalogue, _ = json.JSONDecoder().raw_decode(stream, pos)
        except ValueError:
            at = stream.find(mark, at + len(mark))
            continue
        for entry in catalogue.get("items", []) if isinstance(catalogue, dict) else []:
            if not isinstance(entry, dict):
                continue
            item = entry.get("productItem") or entry
            if not isinstance(item, dict) or item.get("id") is None:
                continue
            imgs = all_seller_images([item.get(k) for k in
                                      ("photos", "photo", "images", "image")
                                      if item.get(k)])
            if imgs:
                photos[str(item["id"])] = imgs
        at = stream.find(mark, at + len(mark))
    return photos


def extract_item_photos(html, main_url=None):
    """Alla säljarfoton ur annonsens detaljsida, största varianten per foto.

    Katalogen bär bara huvudfotot (verifierat i live-data 2026-12-19:
    sellerImages hade 1 bild per annons), så bläddringen visade aldrig
    annonsens övriga bilder. Detaljsidans flight-data bär galleriet som
    en photos-lista — men även relaterade annonsers foton. Därför väljs
    bara den photos-lista som innehåller katalogens huvudfoto (samma
    t/<token>/), aldrig en främmande annons bilder. JSON-LD-produktens
    bildlista och galleriets img-taggar är reservkällor med samma krav.
    """
    main = photo_token(main_url)
    candidates = []
    stream = flight_stream(html)
    for mark in ('"photos":', '"images":'):
        at = stream.find(mark)
        while at >= 0:
            try:
                pos = at + len(mark)
                while pos < len(stream) and stream[pos] in " \t\r\n":
                    pos += 1
                value, _ = json.JSONDecoder().raw_decode(stream, pos)
            except ValueError:
                value = None
            if isinstance(value, list):
                imgs = all_seller_images(value)
                if imgs:
                    candidates.append(imgs)
            at = stream.find(mark, at + len(mark))
    doc = Document()
    doc.feed(html)
    for node in doc.root.walk():
        if node.tag == "script" and str(node.attrs.get("type")).lower() == "application/ld+json":
            try:
                raw = json.loads(node.text())
            except (ValueError, RecursionError):
                continue
            for product in json_nodes(raw):
                typ = product.get("@type", [])
                if "Product" == typ or isinstance(typ, list) and "Product" in typ:
                    imgs = all_seller_images(product.get("image"))
                    if imgs:
                        candidates.append(imgs)
    gallery = []
    for node in doc.root.walk():
        if node.tag != "img":
            continue
        marker = " ".join(str(node.attrs.get(k) or "") for k in
                          ("data-testid", "class", "id")).lower()
        if re.search(r"avatar|profile|user|seller", marker):
            continue
        if re.search(r"photo|gallery|item-image|main-image", marker):
            img = img_src(node.attrs)
            if img:
                gallery.append(img)
    if gallery:
        candidates.append(all_seller_images(gallery))
    if main:
        candidates = [c for c in candidates
                      if any(photo_token(u) == main for u in c)]
    if not candidates:
        return []
    # Galleriet är den längsta listan som innehåller huvudfotot;
    # övriga källor fyller bara på foton galleriet saknar.
    candidates.sort(key=len, reverse=True)
    return merge_seller_images(*candidates)

def img_src(attrs):
    """Bästa bild-URL ur en img-tagg: srcset (störst), src, data-src."""
    srcset = attrs.get("srcset") or attrs.get("data-srcset") or ""
    best, best_w = None, -1
    for part in srcset.split(","):
        bits = part.strip().split()
        if not bits:
            continue
        w = 0
        if len(bits) > 1 and bits[1].endswith("w"):
            try:
                w = int(bits[1][:-1])
            except ValueError:
                w = 0
        if w >= best_w:
            best, best_w = bits[0], w
    return seller_image(best) or seller_image(attrs.get("src")) or seller_image(attrs.get("data-src"))


def money(value, currency=None):
    """Enbart belopp med tydlig valuta; aldrig anta kronor eller gissa avgifter."""
    if isinstance(value, str):
        value = value.strip().replace("\u00a0", " ").replace("\u202f", " ")
        m = re.fullmatch(r"(?:([€])\s*)?([\d .]+(?:,\d{1,2})?|\d+\.\d{1,2})\s*(kr|SEK|EUR|€)?", value, re.I)
        if not m:
            return None
        sign, amount, suffix = m.groups()
        declared = {"KR": "SEK", "€": "EUR"}.get((suffix or sign or "").upper(), (suffix or sign or "").upper())
        if declared and currency and declared != str(currency).upper():
            return None
        currency = currency or declared
        amount = amount.replace(" ", "")
        if "," in amount:
            amount = amount.replace(".", "").replace(",", ".")
        elif re.fullmatch(r"\d{1,3}(?:\.\d{3})+", amount):
            amount = amount.replace(".", "")
        try:
            value = float(amount)
        except ValueError:
            return None
    if isinstance(value, bool) or not isinstance(value, (float, int)) or not math.isfinite(value) or value <= 0:
        return None
    currency = str(currency or "").upper()
    return (round(float(value), 2), currency) if currency in {"SEK", "EUR"} else None


@dataclass
class Node:
    tag: str
    attrs: dict = field(default_factory=dict)
    children: list = field(default_factory=list)

    def walk(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.walk()

    def text(self):
        return "".join(x.text() if isinstance(x, Node) else x for x in self.children).strip()


class Document(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root")
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs))
        self.stack[-1].children.append(node)
        if tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Node(tag, dict(attrs)))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def json_nodes(value):
    if isinstance(value, dict):
        yield value
        for v in value.values():
            yield from json_nodes(v)
    elif isinstance(value, list):
        for v in value:
            yield from json_nodes(v)


def slug_title(url):
    """Annonslänkens ord som reserv – aldrig gissa förlorad interpunktion."""
    path = urllib.parse.urlsplit(url).path
    m = re.fullmatch(r"/items/\d+-(.+)", path)
    return " ".join(urllib.parse.unquote(m.group(1)).replace("-", " ").split()) if m else ""


def descriptive_title(title, url):
    """Katalogens rubrik kan vara varumärket Pokémon i stället för titeln."""
    if not isinstance(title, str):
        return False
    t = fetch.norm(title)
    if not t or t in {"pokemon", "pokemonkort", "pokemon kort", "pokemon cards", "vinted", "kort"}:
        return False
    # Bild-alt/aria-label kan vara en navigationssträng. Behåll bara text
    # med ett faktiskt ord från annonsens URL, om URL:en har en rubrik.
    parts = set(fetch.norm(slug_title(url)).split()) - {"pokemon", "kort", "tcg", "card", "cards"}
    words = set(t.split())
    return not parts or bool(words & parts)


def choose_title(url, candidates):
    valid = [t for t in candidates if descriptive_title(t, url)]
    if not valid:
        return "", "url"
    # Föredra text med explicit kortnummer/promokod och flest ord som
    # återfinns i länken (bild-alt kan annars vara bara varumärket).
    words = set(fetch.norm(slug_title(url)).split())
    return max(valid, key=lambda t: (bool(fetch.NUM_RE.search(t) or fetch.PROMO_CODE_RE.search(t)),
                                   len(set(fetch.norm(t).split()) & words))), "html"


# Vinteds svenska tillgänglighetstext slutar med säljarpris och visat
# totalpris, efter strukturerad varumärkes-/skicktext. Matcha båda beloppen
# mot det separat lästa annonspriset; använd aldrig en schablonavgift.
_LABEL_MONEY = r"((?:€\s*)?[\d .\u00a0\u202f]+(?:,\d{1,2})?\s*(?:kr|SEK|EUR|€))"
_LABEL_TOTAL = re.compile(r",\s*" + _LABEL_MONEY + r"\s*,\s*" + _LABEL_MONEY + r"\s*$", re.I)


def total_from_label(title, base):
    if not isinstance(title, str) or not re.search(r",\s*(?:varumärke|skick)\s*:", title, re.I):
        return None
    pair = _LABEL_TOTAL.search(title)
    if not pair:
        return None
    first, total = (money(pair.group(i)) for i in (1, 2))
    if first != base or total is None or total[1] != base[1] or total[0] < base[0]:
        return None
    return total


def observed_total(item):
    base = (item["price"], item["currency"])
    if item.get("buyerTotalSource") == "conflict":
        return None, "conflict"
    explicit = money(item.get("catalogTotal"), item.get("catalogTotalCurrency"))
    if explicit and (explicit[1] != base[1] or explicit[0] < base[0]):
        explicit = None
    label = total_from_label(item["title"], base)
    if explicit and label and explicit != label:
        return None, "conflict"
    return (explicit, item.get("buyerTotalSource") or "catalog") if explicit else (label, "catalog-label" if label else None)


def extract_listings(html):
    """Läs schema.org Product/Offer eller synliga produktkort i HTML.
    Ta inte priser för köparskydd som om de vore annonsens pris.
    """
    doc = Document()
    doc.feed(html)
    results = {}

    def add(url, title, amount, explicit_total=None, image=None, seller=None, image_large=None, images=None):
        url = vinted_url(url)
        if not url or not amount:
            return
        title = " ".join(title.split()) if isinstance(title, str) else ""
        from_url = not descriptive_title(title, url)
        if from_url:
            title = slug_title(url) or title
        if title and len(title) <= 250:
            key = listing_id(url)
            name, uid, profile = seller or (None, None, None)
            item = {"id": key, "title": title, "url": url,
                    "price": amount[0], "currency": amount[1],
                    "seller": name, "sellerId": uid, "sellerUrl": profile,
                    "sellerImage": seller_image(image),
                    "sellerImageLarge": largest_image(image_large)
                    if image_large and image_size_score(
                        largest_image(image_large) or "") > image_size_score(
                        seller_image(image) or "") else None,
                    "sellerImages": merge_seller_images(
                        all_seller_images(images),
                        all_seller_images(image_large),
                        all_seller_images(image))}
            if from_url:
                item["titleSource"] = "url"
            label_total = total_from_label(title, amount)
            if explicit_total and label_total and explicit_total != label_total:
                item["buyerTotalSource"] = "conflict"
            else:
                total = explicit_total or label_total
                if total and total[1] == amount[1] and total[0] >= amount[0]:
                    item.update({"catalogTotal": total[0], "catalogTotalCurrency": total[1],
                                 "buyerTotalSource": "catalog" if explicit_total else "catalog-label"})
            previous = results.get(key)
            if previous is None or (previous.get("titleSource") == "url" and not from_url):
                if previous is not None and not item.get("sellerImage"):
                    item["sellerImage"] = previous.get("sellerImage")
                if previous is not None and not item.get("sellerImageLarge"):
                    item["sellerImageLarge"] = previous.get("sellerImageLarge")
                if previous is not None:
                    item["sellerImages"] = merge_seller_images(
                        item.get("sellerImages"), previous.get("sellerImages"))
                if previous is not None and not item.get("sellerUrl"):
                    for k in ("seller", "sellerId", "sellerUrl"):
                        item[k] = previous.get(k)
                results[key] = item
            elif (previous["price"], previous["currency"]) == amount:
                if not previous.get("sellerImage") and item.get("sellerImage"):
                    previous["sellerImage"] = item["sellerImage"]
                if not previous.get("sellerImageLarge") and item.get("sellerImageLarge"):
                    previous["sellerImageLarge"] = item["sellerImageLarge"]
                previous["sellerImages"] = merge_seller_images(
                    previous.get("sellerImages"), item.get("sellerImages"))
                if not previous.get("sellerUrl") and item.get("sellerUrl"):
                    for k in ("seller", "sellerId", "sellerUrl"):
                        previous[k] = item.get(k)
                if item.get("buyerTotalSource") == "conflict":
                    previous["buyerTotalSource"] = "conflict"
                elif previous.get("buyerTotalSource") != "conflict" and item.get("catalogTotal") is not None:
                    if previous.get("catalogTotal") not in (None, item["catalogTotal"]):
                        previous["buyerTotalSource"] = "conflict"
                    else:
                        previous.update({k: item[k] for k in ("catalogTotal", "catalogTotalCurrency", "buyerTotalSource")})

    for node in doc.root.walk():
        if node.tag == "script" and str(node.attrs.get("type")).lower() == "application/ld+json":
            try:
                raw = json.loads(node.text())
            except (ValueError, RecursionError):
                continue
            for product in json_nodes(raw):
                typ = product.get("@type", [])
                if not ("Product" == typ or isinstance(typ, list) and "Product" in typ):
                    continue
                offers = product.get("offers", [])
                if isinstance(offers, dict):
                    offers = [offers]
                if not isinstance(offers, list):
                    continue
                for offer in offers:
                    if not isinstance(offer, dict):
                        continue
                    availability = str(offer.get("availability") or "").lower()
                    if any(s in availability for s in ("outofstock", "soldout", "discontinued")):
                        continue
                    add(product.get("url") or offer.get("url"), product.get("name"),
                        money(offer.get("price"), offer.get("priceCurrency")),
                        image=product.get("image"), image_large=product.get("image"),
                        images=product.get("image"),
                        seller=seller_info(offer.get("seller")
                                           or product.get("seller")))
                    break

    for node in doc.root.walk():
        testid = str(node.attrs.get("data-testid") or "")
        if not re.search(r"(?:^|[-_])grid[-_]item(?:$|[-_])", testid):
            continue
        descendants = list(node.walk())
        links = [n for n in descendants if n.tag == "a" and vinted_url(n.attrs.get("href"))]
        if not links:
            continue
        urls = {vinted_url(n.attrs.get("href")) for n in links}
        if len(urls) != 1:
            continue  # en wrapper runt flera annonser är inte ett enskilt kort
        url = urls.pop()
        title_nodes = [n for n in descendants if re.search(r"(?:--|[-_])(?:item-title|title|title-text)$", str(n.attrs.get("data-testid") or ""))]
        candidates = [n.text() for n in title_nodes if n.text()]
        candidates += [n.attrs.get(k) for n in links for k in ("title", "aria-label")]
        candidates += [n.attrs.get("alt") for n in descendants if n.tag == "img"]
        title, _ = choose_title(url, candidates)
        prices, totals = [], []
        for n in descendants:
            t = str(n.attrs.get("data-testid") or "").lower()
            if re.search(r"(?:^|[-_])price(?:-text)?$", t) and not re.search(r"total|protection|fee|buyer|shipping|original|old", t):
                amount = money(n.text())
                if amount:
                    prices.append(amount)
            elif re.search(r"(?:^|[-_])(?:total-price|price-with-buyer-protection|price-including-buyer-protection|price-with-fee)(?:-text)?$", t) and not re.search(r"old|original|shipping", t):
                total = money(n.text())
                if total:
                    totals.append(total)
        if len(set(prices)) == 1:
            total = totals[0] if len(set(totals)) == 1 else None
            grid_images = [img_src(n.attrs) for n in descendants
                           if n.tag == "img" and img_src(n.attrs)]
            image = grid_images[0] if grid_images else None
            # Säljarlänk i kortet (/member/<id>-<login>); flera olika
            # säljare i samma wrapper = inget enskilt kort, ingen gissning.
            members = {}
            for n in descendants:
                if n.tag != "a":
                    continue
                profile = member_url(n.attrs.get("href"))
                if profile:
                    text = " ".join(n.text().split()).lstrip("@")
                    members[profile] = text.split()[0] if text else None
            seller = None
            if len(members) == 1:
                profile, name = next(iter(members.items()))
                seller = seller_info({"url": profile, "login": name})
            add(url, title, prices[0], total, image=image, seller=seller, images=grid_images)
    # Flight-datan berikar annonser där DOM:en saknade säljarlänk.
    for key, info in flight_sellers(html).items():
        item = results.get(key)
        if item is not None and not item.get("sellerUrl"):
            item["seller"], item["sellerId"], item["sellerUrl"] = info
    # Alla signerade foton (största varianten, f800) ur flight-datan
    # till foto-popupen; gridens 310x430 blir suddig förstorad.
    for key, imgs in flight_photos(html).items():
        item = results.get(key)
        if item is None:
            continue
        item["sellerImages"] = merge_seller_images(
            imgs, item.get("sellerImages"))
        cur = item.get("sellerImage") or ""
        tok = lambda u: (re.search(r"/t/([^/]+)/", u or "") or [None, None])[1]
        same = [u for u in item["sellerImages"] if tok(u) == tok(cur)]
        big = same[0] if same else (item["sellerImages"][0]
                                    if item["sellerImages"] else None)
        if big and image_size_score(big) > image_size_score(cur):
            item["sellerImageLarge"] = big
    return list(results.values())[:LIMIT]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PauseScrape("Omdirigering från Vinted — hämtningen pausas tills åtkomsten kontrollerats.")


def get_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,text/plain"})
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(req, timeout=25) as resp:
        data = resp.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise RuntimeError("Vinted-svaret är för stort.")
        return data.decode(resp.headers.get_content_charset() or "utf-8", errors="replace")


def allowed_by_robots(text, url):
    if not re.search(r"(?im)^\s*user-agent\s*:", text):
        return False
    robots = urllib.robotparser.RobotFileParser()
    robots.parse(text.splitlines())
    if not robots.can_fetch(USER_AGENT, url):
        return False
    # Konservativ extra kontroll för wildcard-regler, som robotparser inte
    # stöder fullt ut. Hellre avstå än hämta en spärrad URL.
    target = urllib.parse.urlsplit(url)
    target = target.path + ("?" + target.query if target.query else "")
    for rule in re.findall(r"(?im)^\s*disallow:\s*([^#\r\n]+)", text):
        rule = rule.strip()
        if rule and ("*" in rule or "$" in rule):
            pattern = re.escape(rule.rstrip("$")).replace(r"\*", ".*") + ("$" if rule.endswith("$") else "")
            if re.match(pattern, target):
                return False
    return True


class PauseScrape(RuntimeError):
    """Stoppa alla återstående anrop, även framtida schemakörningar."""
    def __init__(self, message, until=None):
        super().__init__(message)
        self.until = until


def load_config(path=CONFIG):
    config = json.loads(path.read_text(encoding="utf-8"))
    pages = config.get("max_pages", 1)
    delay = config.get("delay_seconds", MIN_DELAY)
    token = config.get("resume_token", 0)
    if type(pages) is not int or not 1 <= pages <= MAX_PAGES:
        raise ValueError(f"max_pages måste vara ett heltal mellan 1 och {MAX_PAGES}.")
    if type(delay) is not int or not MIN_DELAY <= delay <= 300:
        raise ValueError(f"delay_seconds måste vara mellan {MIN_DELAY} och 300.")
    if type(token) is not int or token < 0:
        raise ValueError("resume_token måste vara ett icke-negativt heltal.")
    searches = config.get("searches", [])
    if (not isinstance(searches, list) or len(searches) > MAX_SEARCHES
            or any(not isinstance(s, str) or not 2 <= len(s.strip()) <= 40
                   or not re.fullmatch(r"[\w éÉ+\-]+", s.strip()) for s in searches)):
        raise ValueError(f"searches måste vara högst {MAX_SEARCHES} söktexter "
                         "(2–40 tecken, bokstäver/siffror/mellanslag).")
    search_pages = config.get("search_pages", 1)
    if type(search_pages) is not int or not 1 <= search_pages <= 3:
        raise ValueError("search_pages måste vara ett heltal mellan 1 och 3.")
    detail_limit = config.get("detail_photo_limit", 0)
    if type(detail_limit) is not int or not 0 <= detail_limit <= MAX_DETAIL_PHOTOS:
        raise ValueError(f"detail_photo_limit måste vara ett heltal mellan 0 och {MAX_DETAIL_PHOTOS}.")
    return config, pages, delay, token


def retry_after(headers):
    """429: vänta minst 24 h, eller längre om servern begär det."""
    now = datetime.now(fetch.TZ)
    fallback = now + timedelta(hours=24)
    raw = str(headers.get("Retry-After") or "").strip()
    try:
        until = now + timedelta(seconds=int(raw)) if raw.isdigit() else parsedate_to_datetime(raw)
        if until.tzinfo is None:
            return fallback
        return max(fallback, until.astimezone(fetch.TZ))
    except (ValueError, TypeError, OverflowError):
        return fallback


def catalog_text(url):
    try:
        return get_text(url)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise PauseScrape("Vinted svarade HTTP 429; hämtningen pausas.", retry_after(e.headers or {})) from e
        if e.code in {401, 403, 451}:
            raise PauseScrape(f"Vinted svarade HTTP {e.code}; hämtningen stoppas tills tillståndet kontrollerats.") from e
        raise


def catalog_url(page, search_text="Pokémon"):
    # Samma publika katalogsökning, endast söktext och sidnummer varierar.
    url = BASE + "/catalog?search_text=" + urllib.parse.quote(search_text) + "&order=newest_first"
    if page == 1:
        return url
    return url + "&page=" + str(page)


def fetch_pages(pages, delay, searches=(), search_pages=1):
    """Hämta riktade sökningar först, sedan huvudflödet, tak MAX_LISTINGS.

    Riktade sökord (Charizard/PSA/sealed ...) hämtas före huvudflödet så
    fynden inte trängs ut av taket. Samma respektfulla takt som förut:
    minst MIN_DELAY sekunder mellan varje kataloganrop, robots.txt och
    stopp vid 401/403/429/451 gäller alla sökningar.
    """
    if os.environ.get("VINTED_SCRAPING_AUTHORIZED") != "1":
        raise RuntimeError("Automatisk hämtning är inte aktiverad. Vinted-tillstånd krävs.")
    if not 1 <= pages <= MAX_PAGES or delay < MIN_DELAY:
        raise ValueError("Ogiltig sidgräns eller hastighet.")
    if len(searches) > MAX_SEARCHES or not 1 <= search_pages <= 3:
        raise ValueError("Ogiltiga riktade sökningar.")
    robots_text = catalog_text(BASE + "/robots.txt")
    robots = urllib.robotparser.RobotFileParser()
    robots.parse(robots_text.splitlines())
    delay = max(delay, robots.crawl_delay(USER_AGENT) or 0)
    rate = robots.request_rate(USER_AGENT)
    if rate and rate.requests > 0:
        delay = max(delay, rate.seconds / rate.requests)
    # Vid orimligt lång väntetid ska vi hellre avstå än överskrida gränsen.
    if delay > 300:
        raise PauseScrape("robots.txt kräver längre pauser än workflowen stöder.")
    found = {}
    fetched = 0
    notes = []
    # (söktext, antal sidor): riktade först, huvudflödet sist.
    plan = [(s, search_pages) for s in searches] + [("Pokémon", pages)]
    for search_text, page_count in plan:
        for page in range(1, page_count + 1):
            if len(found) >= MAX_LISTINGS:
                break
            url = catalog_url(page, search_text)
            if not allowed_by_robots(robots_text, url):
                raise PauseScrape("robots.txt tillåter inte kataloghämtning för den begärda sidan.")
            time.sleep(delay)  # respektera också pausen efter robots.txt
            html = catalog_text(url)
            items = extract_listings(html)
            fetched += 1
            if not items:
                if re.search(r"verify (?:that )?you are human|access denied|request blocked|captcha challenge", html, re.I):
                    raise PauseScrape("Vinted visade ett åtkomst- eller verifieringshinder; inga fler anrop.")
                if not found and search_text == "Pokémon":
                    raise RuntimeError("Inga verifierbara annonser i HTML. Sidan kan vara tom eller ha ändrad layout.")
                notes.append(f"Inga verifierbara annonser för sökningen {search_text!r} sida {page}; den sökningen avslutades.")
                break
            new_ids = 0
            for item in items:
                key = item["id"]
                if key not in found:
                    if len(found) >= MAX_LISTINGS:
                        break
                    found[key] = item
                    new_ids += 1
                elif found[key].get("titleSource") == "url" and not item.get("titleSource"):
                    if not item.get("sellerUrl") and found[key].get("sellerUrl"):
                        for k in ("seller", "sellerId", "sellerUrl"):
                            item[k] = found[key].get(k)
                    item["sellerImages"] = merge_seller_images(
                        item.get("sellerImages"), found[key].get("sellerImages"))
                    if not item.get("sellerImageLarge"):
                        item["sellerImageLarge"] = found[key].get("sellerImageLarge")
                    found[key] = item
                elif not found[key].get("sellerUrl") and item.get("sellerUrl"):
                    for k in ("seller", "sellerId", "sellerUrl"):
                        found[key][k] = item.get(k)
                if key in found:
                    found[key]["sellerImages"] = merge_seller_images(
                        found[key].get("sellerImages"), item.get("sellerImages"))
                    if not found[key].get("sellerImageLarge"):
                        found[key]["sellerImageLarge"] = item.get("sellerImageLarge")
            if not new_ids:
                notes.append(f"Sökningen {search_text!r} gav en sida utan nya annons-id:n; inga fler sidor för den sökningen.")
                break
    return list(found.values())[:MAX_LISTINGS], fetched, (" ".join(notes) or None)


def merge_previous_photos(listings, old):
    """Bevara detaljhämtade foton/cache från förra körningen per annons-id.

    Bara när katalogens huvudfoto är samma foto som förut — har säljaren
    bytt bilder ska annonsen kontrolleras om i stället för att visa
    gamla foton. Returnerar antal annonser med bevarad cache.
    """
    previous = {str(c.get("id")): c for c in old.get("cards", [])
                if isinstance(c, dict) and c.get("id") is not None}
    kept = 0
    for item in listings:
        prev = previous.get(str(item.get("id")))
        if not prev or not prev.get("imagesChecked"):
            continue
        main = photo_token(item.get("sellerImage"))
        prev_main = photo_token(prev.get("sellerImage"))
        if main and prev_main and main != prev_main:
            continue
        item["sellerImages"] = merge_seller_images(
            prev.get("sellerImages"), item.get("sellerImages"))
        if not item.get("sellerImageLarge"):
            item["sellerImageLarge"] = prev.get("sellerImageLarge")
        item["imagesChecked"] = True
        kept += 1
    return kept


def enrich_detail_photos(cards, delay, limit):
    """Hämta alla säljarfoton från detaljsidan för okontrollerade annonser.

    Katalogen bär bara huvudfotot. Detaljsidor hämtas i visningsordning
    (build_cards sortering, bästa fynd först) med tak per körning och
    samma paus/robots/stopp-regler som katalogen; imagesChecked cachas
    i datan så täckningen växer körning för körning utan omhämtning.
    Returnerar antal detaljhämtade annonser. PauseScrape bubblar upp
    så pausen även gäller framtida körningar.
    """
    if limit <= 0:
        return 0
    todo = [c for c in cards if not c.get("imagesChecked")][:limit]
    if not todo:
        return 0
    if os.environ.get("VINTED_SCRAPING_AUTHORIZED") != "1":
        raise RuntimeError("Automatisk hämtning är inte aktiverad. Vinted-tillstånd krävs.")
    robots_text = catalog_text(BASE + "/robots.txt")
    done = 0
    for card in todo:
        url = vinted_url(card.get("url"))
        if not url:
            continue
        if not allowed_by_robots(robots_text, url):
            raise PauseScrape("robots.txt tillåter inte hämtning av annonsdetaljsidan.")
        time.sleep(delay)
        html = catalog_text(url)
        if re.search(r"verify (?:that )?you are human|access denied|request blocked|captcha challenge", html, re.I):
            raise PauseScrape("Vinted visade ett åtkomst- eller verifieringshinder; inga fler anrop.")
        imgs = extract_item_photos(html, card.get("sellerImage"))
        if imgs:
            card["sellerImages"] = merge_seller_images(
                imgs, card.get("sellerImages"))
            main = photo_token(card.get("sellerImage"))
            same = [u for u in card["sellerImages"]
                    if photo_token(u) == main]
            if same and image_size_score(same[0]) > image_size_score(
                    card.get("sellerImageLarge") or ""):
                card["sellerImageLarge"] = same[0]
        card["imagesChecked"] = True
        done += 1
    return done

def pause_active(old, token, now):
    if old.get("status") != "paused" or old.get("pauseToken") != token:
        return False
    until = old.get("pauseUntil")
    if not until:
        return True
    try:
        return now < datetime.fromisoformat(until)
    except (ValueError, TypeError):
        return True


def build_cards(listings, cm, rate, db):
    cards = []
    for item in listings:
        title = item["title"]
        kind, grade = fetch.classify({"title": title})
        factor = rate if item["currency"] == "EUR" else 1
        current = round(item["price"] * factor, 2)
        total, total_source = observed_total(item)
        buyer_total = round(total[0] * factor, 2) if total else None
        buyer_fee = round(buyer_total - current, 2) if buyer_total is not None else None
        match = fetch.match_by_number(title, cm, db) if cm and kind != "lot" else None
        normal = diff = max_price = suspect = None
        if match and item.get("titleSource") == "url":
            # En slug kan tappa snedstreck, språk och variantsuffix. Ingen
            # exakt prisuppgift utan en verifierbar annonsrubrik.
            match = {**match, "confidence": "uncertain"}
        if kind == "ungraded" and match and match["confidence"] == "exact":
            eur, price_uncertain = fetch.price_basis_eur(
                match.get("trendEur"), match.get("avg30Eur"))
            if price_uncertain:
                match["priceUncertain"] = True
            if eur:
                normal = round(eur * rate, 2)  # Ören spelar roll för billiga kort.
                suspect = fetch.sanity_check(current, normal, None, None)
                if suspect:
                    suspect = suspect.replace("budet", "priset")
                    normal = None
                if normal:
                    # Jämför faktisk visad köparkostnad (inkl. avgift),
                    # före okänd frakt. Okänd avgift får inte skapa fynd.
                    if buyer_total is not None:
                        diff = round((buyer_total - normal) / normal * 100)
                    max_price = fetch.max_bid(normal, None, float(os.environ.get("SELL_FEE_PCT") or 0))
        image, fallback, standard = fetch.card_images(title, db) if db and kind != "lot" else (None, None, False)
        cards.append({**item, "kind": kind, "grade": grade, "currentPriceSek": current,
                      "cardmarket": match, "normalPriceSek": normal, "diffPct": diff,
                      "maxPriceExclCostsSek": None, "maxTotalPriceExclShippingSek": max_price,
                      "buyerTotalPriceSek": buyer_total, "buyerTotalSource": total_source,
                      "catalogTotal": total[0] if total else None,
                      "catalogTotalCurrency": total[1] if total else None,
                      "suspect": suspect,
                      "cardImage": image, "cardImageFallback": fallback, "cardImageStandard": standard,
                      "variantNote": fetch.variant_note(title),
                      "shippingSek": None, "buyerProtectionSek": buyer_fee,
                      "priceChartingUrl": fetch.pricecharting_url(title, db)})
    counts = {}
    for c in cards:
        key = c.get("sellerId") or (c.get("seller") or "").strip().lower()
        if key:
            counts[key] = counts.get(key, 0) + 1
    for c in cards:
        key = c.get("sellerId") or (c.get("seller") or "").strip().lower()
        c["sellerCount"] = counts.get(key) if key else None
    return sorted(cards, key=lambda c: (c["diffPct"] is None, c["diffPct"] or 0))


def write_data(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    tmp.replace(path)


def previous_data(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"cards": [], "count": 0, "generatedAt": None}


def reprice_existing(path):
    """Prisomräkning utan Vinted-anrop; bevara originalets hämtningstid/status."""
    old = previous_data(path)
    items = [{k: c[k] for k in ("id", "title", "url", "price", "currency", "titleSource", "catalogTotal", "catalogTotalCurrency", "buyerTotalSource", "sellerImage", "sellerImageLarge", "sellerImages", "imagesChecked", "seller", "sellerId", "sellerUrl") if k in c}
             for c in old.get("cards", []) if all(k in c for k in ("id", "title", "url", "price", "currency"))]
    if not items:
        print("Ingen Vinted-snapshot att prisomräkna.")
        return 0
    cm = None
    try:
        cm = fetch.fetch_cardmarket()
    except Exception as e:
        print(f"VARNING: Cardmarket: {e}", file=sys.stderr)
    rate = old.get("eurSek")
    if not isinstance(rate, (int, float)) or not math.isfinite(rate) or rate <= 0:
        rate, old["eurSekSource"] = fetch.eur_sek()
    cards = build_cards(items, cm, rate, fetch.load_setdb())
    old.update({"cards": cards, "count": len(cards), "eurSek": rate,
                "cardmarketAvailable": bool(cm),
                "repricedAt": datetime.now(fetch.TZ).isoformat(timespec="seconds")})
    write_data(path, old)
    print(f"Prisomräknat {len(cards)} sparade Vinted-annonser utan Vinted-anrop.")
    return 0 if cm else 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path, help="Lokalt sparad HTML med rätt att analysera")
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--reprice-existing", action="store_true", help="Prisomräkna sparade annonser utan Vinted-anrop")
    args = parser.parse_args()
    if args.reprice_existing:
        return reprice_existing(args.output)
    now = datetime.now(fetch.TZ)
    stamp = now.isoformat(timespec="seconds")
    old = previous_data(args.output)
    token = 0
    fetched = 1
    page_limit = 1
    note = None
    searches = []
    delay = MIN_DELAY
    detail_limit = 0
    try:
        if args.html:
            listings = extract_listings(args.html.read_text(encoding="utf-8"))
            if not listings:
                raise RuntimeError("Inga verifierbara annonser i HTML.")
        else:
            config, page_limit, delay, token = load_config()
            if config.get("authorized") is not True:
                print("Vinted-hämtning avstängd i config.")
                return 0
            if pause_active(old, token, now):
                print("Vinted-hämtning pausad. Gör inga nätverksanrop.")
                return 0
            searches = config.get("searches", [])
            detail_limit = config.get("detail_photo_limit", 0)
            listings, fetched, note = fetch_pages(
                page_limit, delay, searches=searches,
                search_pages=config.get("search_pages", 1))
    except PauseScrape as e:
        print(f"VARNING: Vinted: {e}", file=sys.stderr)
        old.update({"status": "paused", "lastAttemptAt": stamp, "message": str(e),
                    "pauseToken": token, "pauseUntil": e.until.isoformat(timespec="seconds") if e.until else None})
        write_data(args.output, old)
        return 2
    except (OSError, RuntimeError, ValueError, RecursionError) as e:
        print(f"VARNING: Vinted: {e}", file=sys.stderr)
        old.update({"status": "error", "lastAttemptAt": stamp, "message": str(e)})
        write_data(args.output, old)
        return 2
    cm = None
    try:
        cm = fetch.fetch_cardmarket()
    except Exception as e:
        print(f"VARNING: Cardmarket: {e}", file=sys.stderr)
    rate, rate_source = fetch.eur_sek()
    if not args.html:
        merge_previous_photos(listings, old)
    cards = build_cards(listings, cm, rate, fetch.load_setdb())
    detail_done = 0
    pause = None
    if not args.html and detail_limit:
        try:
            detail_done = enrich_detail_photos(cards, delay, detail_limit)
        except PauseScrape as e:
            # Katalogen hann landas: spara färsk data men pausa framtida
            # körningar som vid katalogblockering.
            pause = e
            print(f"VARNING: Vinted: {e}", file=sys.stderr)
    data = {"status": "paused" if pause else "partial" if note else "ok",
            "generatedAt": stamp, "lastAttemptAt": stamp,
            "pagesFetched": fetched, "pageLimit": page_limit, "searches": searches,
            "listingLimit": MAX_LISTINGS,
            "message": str(pause) if pause else note,
            "source": "lokal HTML" if args.html else "Vinted publik HTML",
            "eurSek": rate, "eurSekSource": rate_source, "cardmarketAvailable": bool(cm),
            "detailPhotosFetched": detail_done,
            "detailPhotosChecked": sum(1 for c in cards if c.get("imagesChecked")),
            "count": len(cards), "cards": cards}
    if pause:
        data.update({"pauseToken": token,
                     "pauseUntil": pause.until.isoformat(timespec="seconds") if pause.until else None})
    write_data(args.output, data)
    print(f"Vinted: {len(cards)} unika annonser från {fetched} sida/sidor, "
          f"{detail_done} detaljhämtade för alla säljarfoton."
          + (f" {note}" if note else ""))
    return 2 if pause else 0


if __name__ == "__main__":
    sys.exit(main())
