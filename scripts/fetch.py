#!/usr/bin/env python3
"""Hämtar Pokémon-auktioner som slutar idag från Tradera och jämför med Cardmarket.

Miljövariabler:
  TRADERA_APP_ID, TRADERA_APP_KEY  (GitHub Secrets, aldrig i kod)
  EUR_SEK                          (valfri fast kurs, annars hämtas dagskurs)
  MOCK=1                           (använd tests/mock_tradera.json, ingen nyckel behövs)
  SKIP_CARDMARKET=1                (hoppa över Cardmarket, för snabba tester)
  SHIPPING_MAX_PER_RUN             (tak för detaljhämtningar/körning, std 1200)
  SELL_FEE_PCT                     (försäljningsavgift % i maxbud, std 0)

Skriver data/today.json. Utan nycklar (och utan MOCK) lämnas befintlig
data/today.json orörd och skriptet avslutar med kod 0 + varning, så att
sidan kan publiceras innan secrets är satta.
"""
import collections, concurrent.futures, json, math, os, re, subprocess, sys, time as time_module, unicodedata, urllib.error, urllib.parse, urllib.request
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
TZ = ZoneInfo("Europe/Stockholm")
TRADERA = "https://api.tradera.com/v4"
CM_BASE = "https://downloads.s3.cardmarket.com/productCatalog"

GRADED_COMPANIES = ["PSA", "CGC", "BGS", "BECKETT", "SGC", "TAG", "ACE", "ARS", "PCA", "MNT", "GMA", "RAUK"]
# Bolagsnamn ensamt i rubriken = graderat även utan siffra
# ("PSA Charizard 4/102" fick förut exakt ograderat pris+maxbud).
GRADE_COMPANY_RE = re.compile(r"\b(" + "|".join(GRADED_COMPANIES) + r")\b", re.I)
LOT_RE = re.compile(r"\b(lot|samling|bulk|pärm|parm|binder|box|booster|display|etb|"
                    r"\d+\s*(st|kort|cards)|kortpaket|mystery|mix|set\s+komplett|"
                    r"komplett\s+set|alla\s+kort)\b", re.I)
# Graderingsnummer: PSA/Beckett/Rauk m.fl. + betyg, även svenskt
# decimalkomma (Beckett 9,5). Normaliseras till punkt i etiketten.
GRADE_RE = re.compile(r"\b(" + "|".join(GRADED_COMPANIES) + r")\s*(gem\s*mint\s*)?"
                      r"(10|9[.,]5|9|8[.,]5|8|7[.,]5|7|6|5|4|3|2|1)\b", re.I)
SLAB_RE = re.compile(r"\b(slab|graderad|graderat|graded|gem\s*mint|pristine)\b", re.I)
SEALED_RE = re.compile(r"\b(förseglat|förseglad|sealed|oöppnad\w*|unopened|"
                       r"inplastad\w*)\b", re.I)

# Kategorier för icke-singel (Robin 2026-12-19): bulk, boxar,
# booster/paket och tillbehör är inte singelkort och får inget
# uppskattat värde/maxbud. Klientkopian finns i assets/category.js
# (kategoriserar även äldre data) — håll regexarna i synk.
NON_SINGLE_CATEGORIES = ("bulk", "box", "booster", "accessory")
ACCESSORY_RE = re.compile(
    r"\b(sleeves?|toploaders?|top loaders?|deck ?box|playmat|spelmatt\w*|"
    r"kortfickor|penny sleeves?|binder pages?|pärmblad|förvaringslåda|"
    r"storage box|card case|akrylcase|display case|"
    # Kläder/merch är inte singelkort (Robin 2026-12-25: polsk
    # "Koszulka Pikachu ... Japan style" = t-shirt prissatt som
    # japansk promo). Vinted-suffixet "storlek:" = klädstorlek.
    r"koszulk\w*|bluza|spodnie|sukienka|kurtka|czapka|"
    r"t[ -]?shirt|shirt|hoodie|sweatshirt|tröja|byxor|jeans|"
    r"jacka|keps|mössa|kläder|plush|gosedjur|funko|figur)\b"
    r"|,\s*storlek\s*:", re.I)
BOX_RE = re.compile(
    r"\b(elite trainer box|etb|booster box|display box|booster display|"
    r"booster bundle|display|collection box|premium collection|"
    r"special collection|trainer box|gift box|box set|tin box|"
    r"collector'?s? (box|tin)|mystery box|surprise box)\b", re.I)
TIN_RE = re.compile(r"\btin\b", re.I)
BOOSTER_RE = re.compile(
    r"\b(booster ?packs?|booster|blister( pack)?|sleeved booster|"
    r"checklane|packs? (med|of) \d+|kortpaket)\b", re.I)
BULK_RE = re.compile(
    r"\b(bulk|lot|samling|collection lot|mystery (?:pack|lot|bag)|grab bag|"
    r"mix(?:ed)? (?:lot|pack|kort|cards)|pärm|parm|binder|komplett set|"
    r"complete set|master set|set komplett|alla kort|paket med kort|"
    r"(\d+)\s*(st|kort|cards|pcs))\b", re.I)


def classify_category(title):
    """bulk/box/booster/accessory/sealed/single ur rubriken."""
    t = title or ""
    # Tillbehör först: "deck box" är en kortlåda, inte boosterbox.
    if ACCESSORY_RE.search(t):
        return "accessory"
    if BOX_RE.search(t):
        return "box"
    # "tin" ensamt är en box, men "tin promo"-kort är singelkort.
    if TIN_RE.search(t) and not re.search(r"\bpromo\b", t, re.I):
        return "box"
    if BOOSTER_RE.search(t) and not re.search(r"\bbooster (pack )?art\b", t, re.I):
        return "booster"
    m = BULK_RE.search(t)
    if m:
        # "1 kort"/"1 st" är ett singelkort, inte bulk.
        if not m.group(2) or int(m.group(2)) >= 2:
            return "bulk"
    # Flera olika kortnummer i rubriken = flera kort = bulk.
    if len(set(re.findall(r"\b\d{1,3}/\d{1,3}\b", t))) >= 2:  # par = bulk
        return "bulk"
    if SEALED_RE.search(t):
        return "sealed"
    return "single"


def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def compact(s):
    """Namn för jämförelse mot setdb/Cardmarket (se build_setdb.py)."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("δ", "delta").replace("♂", "m").replace("♀", "f")
    s = re.sub(r"\blv\.?\s*(x|\d+)?\b", "", s)
    s = re.sub(r"\b(delta species|gold star)\b", "", s)
    return re.sub(r"[^a-z0-9]+", "", s)


# Cardmarket-namn: "Zapdos [G] Lv.60 [Charge Beam | ...]" — första
# hakparentesen är identitet (SP/GL/FB/C/E4, Unown-bokstav, Nidoran
# M/F), sista är attacker. Att klippa vid första "[" tappade G/GL/FB/
# C-korten helt (Zapdos G 12/99 saknades i manual_index).
_CM_IDENTITY = {"G", "GL", "FB", "C", "M", "F"}


def cm_base_name(raw):
    """Produktnamn utan attackparentes, identitetsparentes behållen."""
    def repl(m):
        tok = m.group(1).strip()
        if tok in _CM_IDENTITY or re.fullmatch(r"[A-Z]", tok):
            return " " + tok + " "
        if tok == "4":  # Elite Four: setdb skriver "Bronzong E4"
            return " E4 "
        return " "
    return re.sub(r"\[([^\]]+)\]", repl, raw or "").strip()


def lid_key(lid):
    """Kortnummer normaliserat: '064'->'64', 'TG05'->'tg5', 'SWSH039'->'swsh39'."""
    l = compact(lid)
    m = re.match(r"^([a-z]*)0*(\d+)$", l)
    return m.group(1) + m.group(2) if m else l


# --- Setdatabas: nummer/setstorlek -> exakt kort (data/setdb.json) ---------
# T.ex. 4/102: 102 = Base Sets officiella storlek, kort 4 = Charizard.
# Byggs av scripts/build_setdb.py från TCGdex + Cardmarkets produktlista.

NUM_RE = re.compile(r"\b([A-Za-z]{0,4}\d{1,3})\s*/\s*(\d{2,3})\b")
PROMO_RE = re.compile(r"\b([A-Za-z]{2,4}\d{2,3})\b")
HNUM_RE = re.compile(r"\b(H\d{1,2})\s*/\s*H(\d{1,2})\b", re.I)
REVERSE_RE = re.compile(r"\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo)\b", re.I)
NON_HOLO_RE = re.compile(r"\b(non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo)\b", re.I)

# Individuellt verifierade produkt-ID:n. Aquapolis har V1=H28 och V2=40,
# inte samma ordning som TCGdex. Se Cardmarkets två AQ-produktsidor samt
# https://github.com/tcgdex/cards-database/issues/2325 (omvända ID:n).
CM_VERIFIED = {
    ("ecard2", "40"): (275112, "https://www.cardmarket.com/en/Pokemon/Products/Singles/Aquapolis/Tyranitar-V2-AQ40"),
    ("ecard2", "h28"): (275071, "https://www.cardmarket.com/en/Pokemon/Products/Singles/Aquapolis/Tyranitar-V1-AQH28"),
    # 30th Celebration: individuellt verifierat nummer, inte sorteringsordning.
    # https://pokepricelab.com/catalog/30th-celebration-pikachu-ex-053
    # https://pokepricelab.com/catalog/30th-celebration-pikachu-ex-054
    # https://checkpokemoncard.com/card/30th-149-pikachu-ex/
    # https://checkpokemoncard.com/card/30th-150-pikachu-ex/
    ("30th", "53"): (907660, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=907660"),
    ("30th", "54"): (907661, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=907661"),
    ("30th", "149"): (907756, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=907756"),
    ("30th", "150"): (907757, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=907757"),
    # 30th huvudset secret rares 143/151/152/154 (Robin 2026-12-18:
    # Kommo-o 143/128 hittades men saknade Cardmarket-pris): de fyra
    # saknas i expansionens huvudsekvens (129-142, 144-150, 153,
    # 155-158) och lades till efteråt som eget block 908352-908355
    # i samma expansion 6601 som ankarkorten ovan, i ordningen
    # Kommo-o/Mewtwo ex/Mew ex/Gengar ex = de saknade numren
    # 143/151/152/154. Sekvensjusteringen ser dem därför inte
    # (blocket ligger efter classic-nytrycken) och namnen är inte
    # unika i setet. Verifierat mot Cardmarkets produktlista +
    # prisguide 2026-12-18 (attacknamn + rimliga secret-priser:
    # Kommo-o avg30 1,09 €, Mewtwo ex 37,24 €, Mew ex 74,10 €,
    # Gengar ex 58,30 €).
    ("30th", "143"): (908352, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908352"),
    ("30th", "151"): (908353, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908353"),
    ("30th", "152"): (908354, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908354"),
    ("30th", "154"): (908355, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908355"),
    # 30th Classic Collection (Pikachu-30-ikonen, tryckt nummer =
    # originalets, t.ex. Lugia 149/147): korten vars namn också
    # finns i huvudsetet (samma Cardmarket-expansion 6604) tappades
    # ur manual_index/matchningen för att namnet inte var unikt.
    # ID:n verifierade mot Cardmarkets produktlista 2026-12-18:
    # classic-blocket 908141-908170 (30 produkter) med originalets
    # attacknamn i parentesen (Lugia [Crystal Type | Psychic |
    # Steam Blast] = Aquapolis-kortet, huvudsetets Lugia är
    # [Elemental Blast | 30]).
    ("30th-c", "3"): (908151, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908151"),
    ("30th-c", "4"): (908160, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908160"),
    ("30th-c", "14"): (908141, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908141"),
    ("30th-c", "17"): (908162, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908162"),
    ("30th-c", "19"): (908156, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908156"),
    ("30th-c", "20"): (908157, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908157"),
    ("30th-c", "22"): (908152, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908152"),
    ("30th-c", "25"): (908150, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908150"),
    ("30th-c", "29"): (908147, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=908147"),
    # Syskon: Celebrations Classic Collection Gardevoir ex δ
    # tappades för att δ i produktnamnet inte matchar setdb-namnet.
    ("cel25cc", "cc14"): (576784, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=576784"),
    # XY Black Star Promos Rayquaza EX XY66 (vanlig grön) och XY69
    # (shiny svart/guld) har samma namn, HP, illustratör och attacker
    # (Mega Ascension/Aeroscream), så attackmappningen i
    # build_promo_map.py kan inte skilja dem — båda tappades ur
    # matchningen/manual_index (Robin 2026-12-20: "Den har inget set
    # matchning"). Fyra produkter med samma namn+attacker finns i
    # expansion 1612 (289723/289780 + 2018-dubbletterna
    # 363674/363675). XY66=289723 verifierat mot Cardmarkets
    # prisguide 2026-12-20 (trend 63,18 €, avg30 40,57 €, low 10 € =
    # XY66 hos getmint/eyevotcg/cardlogs) och XY69=289780 (trend
    # 63,37 €, avg30 75,08 €, low 20 € = XY69 hos tcggraph/
    # dexoverse). TCGdex thirdParty pekar fel för båda (XY66 ->
    # XY64:s produkt, XY69 -> 289723), använd den inte här.
    ("xyp", "xy66"): (289723, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=289723"),
    ("xyp", "xy69"): (289780, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=289780"),
    # Lost Origin + Trainer Gallery delar Cardmarket-expansion 5093
    # (Robin 2026-12-21: "Gengar TG06/TG30 lost origon finns den
    # ens?" — kortet finns, men samma namn i huvudsetet (Gengar
    # 066/196) och TG (TG06) gjorde produkten tvetydig, så 14 TG-
    # kort + 12 huvudsetkort tappades ur matchningen/manual_index
    # och visades osäkra utan pris). ID:n verifierade mot
    # Cardmarkets produktlista + prisguide 2026-12-21: TG-blocket
    # 674224-674245 ligger i TG-ordning med redan matchade ankare
    # (TG11 Castform 674230 ... TG30 Mew VMAX 674245), så
    # TG06 Gengar = 674226 (avg30 33,70 €, full art) mot
    # huvudsetets 066 = 674075 (avg30 3,31 €). Resten ligger i
    # blocket 670810-670833 med ankarna TG03 Charizard 670827,
    # TG14 Centiskorch V 670830, TG25 Cook 670832, TG27 Nessa
    # 670833; Enamorus V 178 = 674187 mellan Gallade V 674186
    # (181) och Drapion V 674188 (182) i fullart-blocket.
    ("swsh11tg", "tg1"): (670826, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670826"),
    ("swsh11tg", "tg2"): (674224, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674224"),
    ("swsh11tg", "tg4"): (670828, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670828"),
    ("swsh11tg", "tg5"): (674225, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674225"),
    ("swsh11tg", "tg6"): (674226, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674226"),
    ("swsh11tg", "tg7"): (674227, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674227"),
    ("swsh11tg", "tg8"): (674228, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674228"),
    ("swsh11tg", "tg9"): (674229, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674229"),
    ("swsh11tg", "tg10"): (670829, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670829"),
    ("swsh11tg", "tg17"): (674235, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674235"),
    ("swsh11tg", "tg18"): (674236, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674236"),
    ("swsh11tg", "tg19"): (670831, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670831"),
    ("swsh11tg", "tg24"): (674241, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674241"),
    ("swsh11tg", "tg29"): (674244, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674244"),
    ("swsh11", "5"): (670810, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670810"),
    ("swsh11", "37"): (670811, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670811"),
    ("swsh11", "66"): (674075, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674075"),
    ("swsh11", "58"): (670812, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670812"),
    ("swsh11", "76"): (670814, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670814"),
    ("swsh11", "93"): (670815, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670815"),
    ("swsh11", "130"): (670816, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670816"),
    ("swsh11", "136"): (670818, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670818"),
    ("swsh11", "147"): (670819, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670819"),
    ("swsh11", "155"): (670820, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670820"),
    ("swsh11", "178"): (674187, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=674187"),
    ("swsh11", "187"): (670824, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670824"),
    ("swsh11", "196"): (670825, "https://www.cardmarket.com/en/Pokemon/Products?idProduct=670825"),
}

# Dessa fyra 30th Celebration Pikachu ex är holo i sitt standardtryck.
CM_STANDARD_HOLO = {("30th", n) for n in ("53", "54", "149", "150")}

VARIANT_RE = re.compile(r"\b(1st edition|first edition|1:a upplagan|"
                        r"första upplagan|shadowless|stamped|staff|prerelease|"
                        r"pre-release|pokeball|masterball|cosmos|galaxy|"
                        r"cracked ice|confetti|mirror holo|winner|prize pack|"
                        r"signed|autograph|error card|miscut)\b", re.I)
# Uttalat dåligt skick: standardpriset/maxbudet gäller inte rakt av.
CONDITION_RISK_RE = re.compile(
    r"\b(damaged|damage|poor condition|skadat|skadad|dåligt skick|"
    r"daligt skick|played condition|heavy play|hp condition)\b", re.I)
REPRINT_RE = re.compile(r"\b(classic collection|celebrations|30th)\b", re.I)
FOREIGN_RE = re.compile(r"\b(japanese|japansk\w*|chinese|kinesisk\w*|"
                        r"korean|koreansk\w*|german|tysk\w*|deutsch|"
                        r"french|fransk\w*|fran[cç]ais|spanish|spansk\w*|"
                        r"italian|italiensk\w*|portuguese|portugisisk\w*|"
                        r"dutch|nederl[äa]ndsk\w*)\b"
                        r"|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+(?:JP|KR|KO|CN)\b"
                        r"|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]", re.I)
# Japanska tryck har egna priser (Robin 2026-12-20): Cardmarkets
# japanska produkter (language=7) och PriceChartings japanska
# konsoler. Engelskt pris används aldrig för japanskt kort, men
# identiteten är exakt när namn+nummer/promokod är det — värdet
# kommer då från japanska källor i klienten (pricecharting.js).
JAPANESE_RE = re.compile(
    r"\b(japanese|japansk\w*|japan)\b"
    r"|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+JP\b|[\u3040-\u30ff]", re.I)
OTHER_FOREIGN_RE = re.compile(
    r"\b(chinese|kinesisk\w*|korean|koreansk\w*|german|tysk\w*|"
    r"deutsch|french|fransk\w*|fran[cç]ais|spanish|spansk\w*|"
    r"italian|italiensk\w*|portuguese|portugisisk\w*|"
    r"dutch|nederl[äa]ndsk\w*)\b"
    r"|\b[A-Za-z]{1,3}\d[A-Za-z]?\s+(?:KR|KO|CN)\b"
    r"|[\uac00-\ud7af]", re.I)
# Japanska promokoder är egen identitet (123/XY-P är inte XY66):
# numret + -P-suffixet identifierar kortet exakt.
JP_PROMO_RE = re.compile(
    r"\b0*(\d{1,3})\s*/\s*(XY-P|SM-P|BW-P|S-P|SV-P|M-P|DP-P|"
    r"HGSS-P|L-P)\b|\b(XY-P|SM-P|BW-P|S-P|SV-P|M-P|DP-P|HGSS-P)"
    r"\s*-?\s*0*(\d{1,3})\b", re.I)


def japanese_promo_code(title):
    m = JP_PROMO_RE.search(title or "")
    if not m:
        return None
    num = m.group(1) or m.group(4)
    code = (m.group(2) or m.group(3)).upper()
    return f"{int(num)}/{code}"


def is_japanese_title(title):
    return bool(JAPANESE_RE.search(title or "")
                or japanese_promo_code(title)) \
        and not OTHER_FOREIGN_RE.search(title or "")


def load_setdb():
    path = ROOT / "data/setdb.json"
    if not path.exists():
        return None
    sets = json.loads(path.read_text(encoding="utf-8"))["sets"]
    by_official, by_lid = collections.defaultdict(list), collections.defaultdict(list)
    for s in sets:
        s["_name_norm"] = norm(s["name"])
        for lid, name in s["cards"]:
            by_lid[lid_key(lid)].append((s, lid, name))
            if s.get("official"):
                by_official[(s["official"], lid_key(lid))].append((s, lid, name))
    return {"sets": sets, "by_official": by_official, "by_lid": by_lid,
            "by_id": {s["id"]: s for s in sets},
            "by_name_len": sorted(sets, key=lambda s: -len(s["_name_norm"]))}


# Promokoder i titeln -> (set-id i setdb, prefix i localId eller None).
# SVP/MEP har numeriska localId (085), äldre promos har kod i localId (SM110).
PROMO_CODES = {"SVP": ("svp", None), "MEP": ("mep", None),
               "SWSH": ("swshp", "SWSH"), "SM": ("smp", "SM"),
               "XY": ("xyp", "XY"), "BW": ("bwp", "BW"),
               "DP": ("dpp", "DP"), "HGSS": ("hgssp", "HGSS")}
PROMO_CODE_RE = re.compile(
    r"\b(SVP|MEP|SWSH|HGSS|SM|XY|BW|DP)\s?-?\s?0*(\d{1,3})\b"
    r"|\b0*(\d{1,3})\s?(SVP|MEP)\b", re.I)


def _promo_candidate(title, db):
    """Exakt kort via promokod, t.ex. 'SVP 85', '85 SVP', 'SWSH039', 'SM110'.

    Kod+nummer identifierar kortet även när titeln är på svenska
    ('Pikachu med grå filthatt 85 SVP' = Pikachu with Grey Felt Hat).
    Sanitetskontroll: något längre ord ur kortnamnet ska stå i titeln.
    """
    t_tokens = set(norm(title).split())
    for m in PROMO_CODE_RE.finditer(title):
        code = (m.group(1) or m.group(4)).upper()
        num = m.group(2) or m.group(3)
        set_id, prefix = PROMO_CODES[code]
        s = db["by_id"].get(set_id)
        if not s:
            continue
        want = lid_key(f"{prefix}{num}") if prefix else lid_key(num)
        for lid, name in s["cards"]:
            if lid_key(lid) != want:
                continue
            if any(len(w) >= 4 and w in t_tokens for w in norm(name).split()):
                return (s, lid, name), f"{code} {int(num)}"
    return None, None


def _star_norm(s):
    """Gold Star/Prism Star i ord = ☆/◇ i setdb-namnet ("Pikachu
    Star" i Holon Phantoms, rubriken säger "Pikachu Gold Star")."""
    s = re.sub(r"\b(gold|prism) star\b", "star", s)
    return re.sub(r"\s+", " ", s).strip()


def _name_in_title(card_name, title_norm, title_compact):
    return (_star_norm(norm(card_name)) in _star_norm(title_norm)
            or compact(card_name) in title_compact)


# Suffix/prefix som gör kortet till ett annat kort än basnamnet:
# "Mega Absol EX" är inte Absol, "Ice Rider Calyrex VMAX" är inte
# Ice Rider Calyrex V, "Cynthia's Gabite" är inte Gabite.
_NAME_AFFIX = {"mega", "m", "ex", "gx", "v", "vmax", "vstar", "break",
               "lv", "prime", "tag", "team"}
_NON_CARD_RE = re.compile(r"\b(topps|funko|figur|plush|gosedjur|"
                          r"pyjamas|t[ -]?shirt|koszulk\w*|hoodie|"
                          r"sweatshirt|tröja)\b", re.I)


def _stated_sets(db, t):
    """Set vars namn står i rubriken — bara det längsta namnet.

    Robin 2026-12-20: utan angivet set är originalsetet standard
    (Charizard 4/102 = Base Set), men står remake-setet i rubriken
    gäller det (Charizard 4/102 Base Set 2 = Base Set 2, 4/130).
    Längsta namnet måste vinna, annars kapas "Base Set 2" och
    "Expedition Base Set" av delsträngen "Base Set"."""
    present = [s for s in db["sets"]
               if len(s["_name_norm"]) >= 5
               and f" {s['_name_norm']} " in f" {t} "]
    if not present:
        return []
    longest = max(len(s["_name_norm"]) for s in present)
    return [s for s in present if len(s["_name_norm"]) == longest]


def _setnamed(cand, db, t):
    ids = {s["id"] for s in _stated_sets(db, t)}
    return [c for c in cand if c[0]["id"] in ids]


def _stated_set_card(title, db, t, tc):
    """Angivet set + täljare + kortnamn vinner över fraktionens
    nämnare: säljaren skriver ofta originalets nummer (4/102)
    även för remake-trycket (Base Set 2:s Charizard är tryckt
    4/130). Kräver att kortet med den täljaren i det angivna
    setet heter det rubriken säger — annars ingen gissning."""
    m = NUM_RE.search(title)
    if not m:
        return None
    hits = [(s, lid, name) for s in _stated_sets(db, t)
            for lid, name in s["cards"]
            if lid_key(lid) == lid_key(m.group(1))
            and _name_in_title(name, t, tc)
            and not _affix_conflict(name, t)]
    if len(hits) > 1:
        # Flera namnträffar (t.ex. "Mew VMAX 114/264 Pikachu 30th
        # Anniversary" — Pikachu är ikonen i rubriken): fraktionens
        # täljare är originalets tryckta nummer och väljer rätt.
        m0 = NUM_RE.search(title)
        if m0:
            hits = [h for h in hits
                    if (PC_CLASSIC.get((h[0]["id"], lid_key(h[1])))
                        or (None,))[0] == int(m0.group(1))]
    if len(hits) != 1:
        return None
    s, lid, name = hits[0]
    return {"set": s, "localId": lid, "name": name,
            "label": f"{lid}/{s['official']}" if s.get("official") else lid,
            "method": "stated-set", "setname_matched": True}


def _strict_name_lid(title, db, t):
    """Auto-dubbelkontroll namn+nummer (Robin 2026-12-18): rubrikens
    nummer (fraktion eller #nummer) + exakt ett kort i hela setdb
    med det numret vars namn står ordagrant i rubriken, utan
    Mega/EX/VMAX-affix som gör det till ett annat kort. Täcker
    felaktig nämnare (Oricorio ex 018/080, Alolan Dugtrio 208/181)
    och #nummer+promo (Eevee #173 Promo). Flera alternativ eller
    affix = fortfarande osäkert, aldrig gissat."""
    if _NON_CARD_RE.search(title):
        return None
    m = NUM_RE.search(title)
    hm = re.findall(r"#\s?([A-Za-z]{0,4}\d{1,3})\b", title)
    if m:
        lid = m.group(1)
    elif len(hm) == 1:
        lid = hm[0]
    else:
        return None
    tokens = t.split()
    hits = []
    for s, card_lid, name in db["by_lid"].get(lid_key(lid), []):
        name_tokens = _star_norm(norm(name)).split()
        if len(" ".join(name_tokens)) < 4 or not name_tokens:
            continue
        for i in range(len(tokens) - len(name_tokens) + 1):
            if tokens[i:i + len(name_tokens)] != name_tokens:
                continue
            before = tokens[i - 1] if i else ""
            after = (tokens[i + len(name_tokens)]
                     if i + len(name_tokens) < len(tokens) else "")
            if before in _NAME_AFFIX or before == "s":
                # Mega/EX-affix eller possessiv ägare (Cynthia's
                # Gabite, normerat "cynthia s gabite") = annat kort.
                continue
            if after in _NAME_AFFIX:
                continue
            if not m:
                # #nummer-formen: namnet ska stå intill numret
                # ("Eevee #173", "#150 Mewtwo"), annars är det ofta
                # Pokédex-nummer eller annan produkt (Birthday
                # Pikachu Promo #24 är inte Pikachu 024).
                name_pat = re.escape(name)
                if not re.search(name_pat + r"\s*#\s?" + re.escape(lid)
                                 + r"\b|#\s?" + re.escape(lid)
                                 + r"\s+" + name_pat + r"\b",
                                 title, re.I):
                    continue
            hits.append((s, card_lid, name))
            break
    # Samma kort kan finnas i flera set (nytryck): setnamn i rubriken
    # avgör, annars osäkert.
    setnamed = _setnamed(hits, db, t)
    chosen = setnamed or hits
    if len(chosen) != 1:
        return None
    s, card_lid, name = chosen[0]
    label = (f"{card_lid}/{s['official']}" if s.get("official")
             else str(card_lid))
    return {"set": s, "localId": card_lid, "name": name, "label": label,
            "method": "name+number", "setname_matched": bool(setnamed)}


_ANNIV30_RE = re.compile(
    r"\b(30th|30\s*(arsjubileum|ars|ar|anniversary))\b")


def _pikachu_subset(title, db, t):
    """30th huvudsetets Pikachu-delset: Pikachu 023-052/128 bär
    också Pikachu-ikonens nummer 1/30-30/30 (036/128 = 14/30,
    Robin 2026-12-21). Det är INTE Classic Collection, vars
    Pikachu är 014/30 med originalets tryckta 58/102. Utan
    orden classic collection är Pikachu x/30 delsetet
    (x != 14), Pikachu 14/30 tvetydigt mellan delset och
    nytryck, och huvudsetets fraktion (036/128) avgör till
    delsetet även när 14/30 också står i rubriken."""
    if "classic collection" in t:
        return None
    if not re.search(r"\bpikachu\b", t) or re.search(
            r"\bpikachu\s+(ex|gx|v|vmax|&)\b", t):
        return None
    fracs = [(int(a), int(b)) for a, b in
             re.findall(r"\b(\d{1,3})\s*/\s*(\d{1,3})\b", title)]
    main = [a for a, b in fracs if b == 128 and 23 <= a <= 52]
    sub = [a for a, b in fracs if b == 30 and 1 <= a <= 30]
    s = db["by_id"].get("30th")
    if not s:
        return None
    if main:
        lid = f"{main[0]:03d}"
        return {"set": s, "localId": lid, "name": "Pikachu",
                "label": f"{main[0]}/128", "method": "pikachu-subset",
                "setname_matched": True}
    if not sub or not _ANNIV30_RE.search(t):
        return None
    if sub[0] == 14:
        c = db["by_id"].get("30th-c")
        if not c:
            return None
        return {"set": c, "localId": "014", "name": "Pikachu",
                "label": "014/30", "method": "pikachu-14-30-ambiguous",
                "setname_matched": False}
    lid_num = 22 + sub[0]
    return {"set": s, "localId": f"{lid_num:03d}", "name": "Pikachu",
            "label": f"{lid_num}/128", "method": "pikachu-subset",
            "setname_matched": True}


def _classic_reprint(title, db, t, tc):
    """Classic Collection-nytryck: tryckt nummer = originalets och
    Pikachu-30-ikonen (30th) resp. Celebrations-stämpeln är det som
    skiljer nytrycket från originalet (Robin 2026-12-18: "Lugia
    149/147 Holo 30th Classic Collection" matchades mot Aquapolis-
    originalet med fel pris). Säger rubriken classic collection
    (med 30th/celebrations, eller ensamt när namnet bara finns i
    ett av classic-seten) eller bara 30th med en fraktion som inte
    är huvudsetets (149/147, inte 138/128) är kortet nytrycket
    med det unika namnet i classic-setet — fraktionen är
    originalets nummer, inte nytryckets (029/30). Flera träffar
    (Charizard finns i båda classic-seten, Darkrai & Cresselia
    LEGEND har två halvor) = ingen gissning."""
    subset = _pikachu_subset(title, db, t)
    if subset:
        return subset
    # Huvudsetets fraktion /128 är aldrig ett classic-nytryck,
    # även om säljaren skriver classic collection (Pikachu
    # 33/128 "30th Classic Collection" är huvudsetets Pikachu).
    _fracs = [(int(a), int(b)) for a, b in
              re.findall(r"\b(\d{1,3})\s*/\s*(\d{1,3})\b", title)]
    if _fracs and all(b == 128 for a, b in _fracs):
        return None
    classic = "classic collection" in t
    anniv = bool(_ANNIV30_RE.search(t))
    celebr = "celebrations" in t
    if classic and anniv:
        targets = ["30th-c"]
    elif classic and celebr:
        targets = ["cel25cc"]
    elif classic:
        targets = ["30th-c", "cel25cc"]
    elif celebr:
        # "Charizard 4/102 Celebrations" utan classic collection:
        # stämpeln är nytrycket, fraktionen originalets.
        targets = ["cel25cc"]
    elif anniv:
        m = NUM_RE.search(title)
        if not m or int(m.group(2)) == 128:
            return None  # huvudsetets nummer (Lycanroc 138/128, 30th)
        targets = ["30th-c"]
    else:
        return None
    hits = []
    for set_id in targets:
        s = db["by_id"].get(set_id)
        if not s:
            continue
        # Ordgräns, inte delsträng: enbokstavskortet "N" i 30th-c
        # matchar annars varje rubrik och blockerar upplösningen.
        hits += [(s, lid, name) for lid, name in s["cards"]
                 if f" {_star_norm(norm(name))} " in f" {_star_norm(t)} "]
    if len(hits) > 1:
        # Flera namnträffar (t.ex. "Mew VMAX 114/264 Pikachu 30th
        # Anniversary" — Pikachu är ikonen i rubriken): fraktionens
        # täljare är originalets tryckta nummer och väljer rätt.
        m0 = NUM_RE.search(title)
        if m0:
            hits = [h for h in hits
                    if (PC_CLASSIC.get((h[0]["id"], lid_key(h[1])))
                        or (None,))[0] == int(m0.group(1))]
    if len(hits) != 1:
        return None
    s, lid, name = hits[0]
    # Fraktion med classic-setets egen nämnare (Pikachu 10/30 på
    # Vinted) anger nytryckets nummer: täljaren måste vara kortets
    # eget nummer (Pikachu 014/30), annars är det ett annat kort
    # och namnet ensamt får inte ge exakt pris (Robin 2026-12-20).
    m = NUM_RE.search(title)
    if (m and s.get("official") and int(m.group(2)) == s["official"]
            and lid.isdigit() and int(m.group(1)) != int(lid)):
        return None
    return {"set": s, "localId": lid, "name": name,
            "label": f"{lid}/{s['official']}" if s.get("official") else lid,
            "method": "classic-reprint", "setname_matched": True}


def _affix_conflict(card_name, title_norm):
    """True om rubriken säger Mega/EX/VMAX... intill namnet men
    kortet inte heter så ("Mega Charizard 4/102" är inte Base
    Charizard — fick förut exakt pris). Samma kontroll som
    _strict_name_lid, tillämpad på fraktionsvägen."""
    name_tokens = _star_norm(norm(card_name)).split()
    tokens = title_norm.split()
    if not name_tokens:
        return False
    for i in range(len(tokens) - len(name_tokens) + 1):
        if tokens[i:i + len(name_tokens)] != name_tokens:
            continue
        before = tokens[i - 1] if i else ""
        after = (tokens[i + len(name_tokens)]
                 if i + len(name_tokens) < len(tokens) else "")
        if before in _NAME_AFFIX or after in _NAME_AFFIX:
            return True
    return False


def resolve_card(title, db):
    """Identifierar exakt kort ur titeln. Returnerar dict eller None.

    Ordning: 1) nummer/setstorlek (4/102), 2) promokod (SWSH039),
    3) setnamn + nummer, 4) setnamn + kortnamn (enda kortet med namnet).
    Kräver alltid att kortnamnet står i titeln.
    """
    t, tc = norm(title), compact(title)
    promo, promo_label = _promo_candidate(title, db)
    if promo:
        s, lid, name = promo
        return {"set": s, "localId": lid, "name": name, "label": promo_label,
                "method": "promo-code", "setname_matched": True}
    classic = _classic_reprint(title, db, t, tc)
    if classic:
        return classic
    stated = _stated_set_card(title, db, t, tc)
    if stated:
        return stated
    cand, method, label = [], None, None
    hm = HNUM_RE.search(title)
    m = NUM_RE.search(title)
    if hm and int(hm.group(2)) == 32:
        cand = [c for c in db["by_lid"].get(lid_key(hm.group(1)), [])
                if c[0]["id"] in {"ecard2", "ecard3"}]
        method, label = "number", hm.group(0).upper()
    elif m:
        cand = db["by_official"].get((int(m.group(2)), lid_key(m.group(1))), [])
        method, label = "number", f"{m.group(1)}/{m.group(2)}"
    if not cand:
        for pm in PROMO_RE.finditer(title):
            hits = db["by_lid"].get(lid_key(pm.group(1)), [])
            hits = [h for h in hits if any(ch.isalpha() for ch in h[1])]
            if hits:
                cand, method, label = hits, "promo", pm.group(1).upper()
                break
    cand = [c for c in cand if _name_in_title(c[2], t, tc)
            and not _affix_conflict(c[2], t)]
    if not cand:
        # Setnamn i titeln (längsta först) + ev. fristående nummer.
        for s in db["by_name_len"]:
            # Ordgräns: setnamnet "Dragon" får inte matcha inuti "Dragonite".
            if len(s["_name_norm"]) < 5 or f" {s['_name_norm']} " not in f" {t} ":
                continue
            named = [(s, lid, n) for lid, n in s["cards"]
                     if _name_in_title(n, t, tc)
                     and not _affix_conflict(n, t)]
            if not named:
                continue
            nums = {lid_key(x) for x in re.findall(r"#?\b(H?\d{1,3})\b", title, re.I)}
            numbered = [c for c in named if lid_key(c[1]) in nums]
            if len(numbered) == 1:
                cand, method = numbered, "set+number"
                label = (f"{numbered[0][1]}/H32" if s["id"] in {"ecard2", "ecard3"} and numbered[0][1].upper().startswith("H")
                         else f"{numbered[0][1]}/{s['official']}" if s.get("official") else numbered[0][1])
            elif len(named) == 1:
                cand, method, label = named, "set+name", named[0][1]
            break
    if not cand:
        # Namn+nummer-dubbelkontroll: exakt ett alternativ i hela
        # setdb matchar både namn och nummer -> auto (Robin).
        return _strict_name_lid(title, db, t)
    setnamed = _setnamed(cand, db, t)
    chosen = setnamed or cand
    if len(chosen) != 1:
        return None
    s, lid, name = chosen[0]
    return {"set": s, "localId": lid, "name": name, "label": label,
            "method": method, "setname_matched": bool(setnamed)}


VARIANT_LABELS = [
    (re.compile(r"\bshadowless\b", re.I), "shadowless"),
    (re.compile(r"\b(1st edition|first edition|1:a upplagan|"
                r"första upplagan)\b", re.I), "1st edition"),
]


def variant_note(title):
    """Variant enligt annonsen (shadowless/1st edition) eller None.

    Bilden visar alltid standardtrycket; varianten markeras i text så
    att pris/bild inte läses som variantens.
    """
    notes = [label for rx, label in VARIANT_LABELS if rx.search(title or "")]
    return " + ".join(notes) or None


_VINTAGE = None


def vintage_image(set_id, local_id):
    """Unlimited-standardbild (CardCorpus) för WotC-set, annars None.

    pokemontcg.io/TCGdex-skanningar av dessa set är 1st edition
    (Base även shadowless) — fel för ett vanligt unlimited-kort.
    Kartan byggs av scripts/build_vintage_images.py.
    """
    global _VINTAGE
    if _VINTAGE is None:
        path = ROOT / "data/vintage_images.json"
        _VINTAGE = (json.loads(path.read_text(encoding="utf-8"))["sets"]
                    if path.exists() else {})
    img = (_VINTAGE.get(set_id) or {}).get(str(local_id))
    return f"https://img.cardcorpus.com/s1/480/{img}.avif" if img else None


def card_images(title, db):
    """(primär bild, reservbild, är_standardtryck) för identifierat kort."""
    if not db:
        return None, None, False
    r = resolve_card(title, db)
    if not r:
        return None, None, False
    tcgdex = None
    if r["set"].get("serie"):
        lid = urllib.parse.quote(str(r["localId"]), safe="%")
        tcgdex = (f"https://assets.tcgdex.net/en/{r['set']['serie']}/"
                  f"{r['set']['id']}/{lid}/high.webp")
    standard = vintage_image(r["set"]["id"], r["localId"])
    if standard:
        # Standardtryck (AVIF; Safari 16+/Chrome 85+). Ingen TCGdex-/
        # pokemontcg.io-reserv för dessa set — deras skanningar är
        # 1st edition/shadowless. Fallerar bilden används säljarens
        # foto (thumbnail), som är ärligt.
        return standard, None, True
    return tcgdex, None, False


def card_image(title, db):
    """Riktig kortbild (TCGdex, hög upplösning) för identifierat kort.

    Tradera-thumbnailen är liten/suddig; för kort som identifierats exakt
    via nummer/set (resolve_card) visas i stället TCGdex skanning av kortet.
    Returnerar None för oidentifierade kort/lot — då används thumbnailen.
    Bilden kan saknas hos TCGdex för enstaka promos; sidan faller då
    tillbaka på thumbnailen via onerror.
    """
    if not db:
        return None
    r = resolve_card(title, db)
    if not r or not r["set"].get("serie"):
        return None
    lid = urllib.parse.quote(str(r["localId"]), safe="%")
    return (f"https://assets.tcgdex.net/en/{r['set']['serie']}/"
            f"{r['set']['id']}/{lid}/high.webp")


def cm_expansion(s, cm):
    """Kontrollera 30th Celebration mot fyra verifierade ankarkort.

    Namnordningen i setdb kan välja en utländsk parallellutgåva.
    Kräv att samtliga verifierade Pikachu ex-ID:n finns i samma
    expansion i den aktuella Cardmarket-produktlistan.
    """
    if s["id"] != "30th":
        return s.get("cmExpansion")
    ids = {CM_VERIFIED[("30th", n)][0] for n in ("53", "54", "149", "150")}
    anchors = [p for p in cm[0].get(norm("Pikachu ex"), [])
               if p.get("idProduct") in ids]
    expansions = {p.get("idExpansion") for p in anchors}
    if {p["idProduct"] for p in anchors} != ids or len(expansions) != 1:
        return None
    exp = next(iter(expansions))
    if not exp:
        return None
    found = {p["idProduct"] for p in cm[3].get(exp, [])
             if compact(cm_base_name(p.get("name", ""))) == compact("Pikachu ex")}
    return exp if ids <= found else None


_ALIGN_CACHE = {}


def _aligned_product(s, local_id, cm):
    """Produkt via sekvensjustering setordning <-> expansionsordning.

    Bara när justeringen är stark (>=90 % av setet i samma ordning,
    t.ex. Team Rocket/Wizards): då är Dark Charizard 21/82 den andra
    Dark Charizard-produkten, inte en gissning på ID-ordning.
    Verifierade undantag (CM_VERIFIED) går alltid före.
    """
    exp = cm_expansion(s, cm)
    if not exp:
        return None
    key = (s["id"], exp)
    if key not in _ALIGN_CACHE:
        import difflib
        prods = cm[3].get(exp, [])
        seq = [compact(n) for _, n in s["cards"]]
        names = [compact(cm_base_name(p["name"])) for p in prods]
        sm = difflib.SequenceMatcher(a=seq, b=names, autojunk=False)
        amap, matched = {}, 0
        for a, b, size in sm.get_matching_blocks():
            matched += size
            for i in range(size):
                amap[s["cards"][a + i][0]] = prods[b + i]
        # Stark justering: >=90 % av setet, eller >=80 % med kortet
        # i ett långt sammanhängande block (>=10) — Aquapolis/
        # Skyridge har H-kort + Crystal-dubbletter som sänker
        # totalen till ~80-85 % fast blocket runt kortet (t.ex.
        # Ampharos 1/147, block 154) pekar entydigt på produkten.
        # Validerat mot verifierade/promo-mappade/unika produkter:
        # block>=10 + ratio>=0,8 gav inga felträffar utanför
        # promo-set (ratio<0,8, uteslutna). Namn+nummer-dubbel-
        # kontrollen Robin bad om, på produktnivå.
        ratio = matched / len(seq) if seq else 0
        if ratio < 0.9:
            strong = {}
            for a, b, size in sm.get_matching_blocks():
                if ratio >= 0.8 and size >= 10:
                    for i in range(size):
                        strong[s["cards"][a + i][0]] = prods[b + i]
            amap = strong
        _ALIGN_CACHE[key] = amap
    return _ALIGN_CACHE[key].get(local_id)


def product_for_card(s, local_id, name, cm):
    """Cardmarket-produkt för ett kortnummer utan att gissa ID-ordning.

    Exakt bara via: verifierat ID (CM_VERIFIED), promo-mappning per
    kortnummer via attacker (cmProducts, build_promo_map.py), stark
    sekvensjustering, eller unikt namn i expansionen.
    """
    prods = [p for p in cm[3].get(cm_expansion(s, cm), [])
             if compact(cm_base_name(p["name"])) == compact(name)]
    same = [lid for lid, n in s["cards"] if compact(n) == compact(name)]
    override = CM_VERIFIED.get((s["id"], lid_key(local_id)))
    if override:
        # Sök i hela expansionen, inte bara namnfiltrerade: produkt-
        # namnet kan bära δ/LV.X som setdb-namnet saknar (Metagross δ).
        prod = next((p for p in cm[3].get(cm_expansion(s, cm), [])
                     if p["idProduct"] == override[0]), None)
        return prod, prod is not None, len(prods)
    mapped = (s.get("cmProducts") or {}).get(local_id)
    if mapped:
        prod = next((p for p in cm[3].get(cm_expansion(s, cm), [])
                     if p["idProduct"] == mapped), None)
        if prod:
            return prod, True, len(prods) or 1
    aligned = _aligned_product(s, local_id, cm)
    if aligned and compact(cm_base_name(aligned["name"])) == compact(name):
        return aligned, True, len(prods) or 1
    if len(prods) == 1 and len(same) == 1:
        return prods[0], True, 1
    if len(prods) == 1 and s.get("cmProducts") is not None:
        # Promo-set: enda produkten med namnet i rätt expansion.
        return prods[0], True, 1
    return None, False, len(prods)


def build_manual_index(cm, db):
    """Index för manuell ommatchning i webbläsaren (data/manual_index.json).

    Nyckel "setId|kortnummer" -> [namn, setnamn, etikett, idProduct,
    trendEur, avg30Eur, trendHoloEur, avg30HoloEur, kortbild,
    standardtryck]. Kort med Cardmarket-produkt och pris tas med, plus
    individuellt verifierade produkter (CM_VERIFIED) även utan pris än
    (30th Classic 4/17/22/25 har bara low i prisguiden 2026-12-18):
    identiteten är exakt, priset visas ärligt som saknat tills
    trend/avg30 dyker upp, i stället för "saknas i indexet".
    Webbläsaren kan inte hämta Cardmarkets prisguide direkt (CORS),
    så indexet byggs här vid varje hämtning.
    """
    price = cm[1]
    out = {}
    for s in db["sets"]:
        if not cm_expansion(s, cm):
            continue
        for lid, name in s["cards"]:
            prod, _exact, _n = product_for_card(s, lid, name, cm)
            if not prod:
                continue
            g = price.get(prod["idProduct"]) or {}
            if not (g.get("avg30") or g.get("trend")
                    or g.get("avg30-holo") or g.get("trend-holo")):
                if (s["id"], lid_key(lid)) not in CM_VERIFIED:
                    continue
            label = f"{lid}/{s['official']}" if s.get("official") else lid
            standard = vintage_image(s["id"], lid)
            img = standard
            if not img and s.get("serie"):
                img = (f"https://assets.tcgdex.net/en/{s['serie']}/"
                       f"{s['id']}/{urllib.parse.quote(str(lid), safe='%')}"
                       f"/high.webp")
            out[f"{s['id']}|{lid_key(lid)}"] = [
                name, s["name"], label, prod["idProduct"],
                g.get("trend"), g.get("avg30"),
                g.get("trend-holo"), g.get("avg30-holo"),
                img, bool(standard)]
    return {"generatedAt": datetime.now(TZ).isoformat(timespec="seconds"),
            "cards": out}


def japanese_cm_product(prod, name, cm, db):
    """Cardmarkets japanska produkt för samma kort, eller None.

    Samma idMetacard som den engelska produkten, i en expansion
    som inte är något engelskt setdb-set. Bara när exakt en sådan
    produkt finns — flera japanska tryck med samma metacard
    (t.ex. 122/123 XY-P) gissas aldrig isär; då bär
    PriceChartings japanska pris värdet och Cardmarket-länken
    söker med language=7 (japanska erbjudanden)."""
    metacard = (prod or {}).get("idMetacard")
    if not metacard or not db:
        return None
    en_expansions = {st.get("cmExpansion") for st in db["sets"]}
    cands = [q for q in cm[0].get(norm(name), [])
             if q.get("idMetacard") == metacard
             and q.get("idExpansion") not in en_expansions]
    return cands[0] if len(cands) == 1 else None


# Originalkort som också finns som Classic Collection-nytryck
# (30th-c/cel25cc, alla 55). Nytrycket bär originalets tryckta
# nummer — bara Pikachu-30-ikonen/Celebrations-stämpeln skiljer —
# och säljare skriver ofta inte 30th/Celebrations i rubriken
# (Robin 2026-12-20: "Misty 18/132" på Vinted blev Gym Heroes
# med värde 598 kr mot pris 67 kr; fotot visade 30th-nytrycket).
# Allmänt rubrikproblem, inte bara Misty: utan setangivelse i
# rubriken går original och nytryck inte att skilja åt, så
# matchningen är osäker utan pris i stället för exakt fel.
# Angivet originalset gäller (säljarens påstående), men ett
# fast pris långt under originalets värde flaggas ändå som
# misstänkt nytryck (classic_suspect). Nyckeln är originalets
# (set-id, lid_key); värdet nytryckets setnamn.
CLASSIC_ORIGINALS = {
    ("base1", "4"): "30th/Celebrations Classic Collection",
    ("ex1", "5"): "30th Classic Collection",
    ("ex5", "11"): "30th Classic Collection",
    ("bw10", "11"): "30th Classic Collection",
    ("gym1", "18"): "30th Classic Collection",
    ("ex7", "19"): "30th Classic Collection",
    ("neo1", "25"): "30th Classic Collection",
    ("sm9", "33"): "30th Classic Collection",
    ("xy9", "41"): "30th Classic Collection",
    ("dp6", "43"): "30th Classic Collection",
    ("pl1", "47"): "30th Classic Collection",
    ("swsh4", "50"): "30th Classic Collection",
    ("sm4", "57"): "30th Classic Collection",
    ("base1", "58"): "30th Classic Collection",
    ("gym2", "69"): "30th Classic Collection",
    ("bw6", "85"): "30th Classic Collection",
    ("sm1", "89"): "30th Classic Collection",
    ("hgss4", "94"): "30th Classic Collection",
    ("hgss4", "99"): "30th Classic Collection",
    ("hgss4", "100"): "30th Classic Collection",
    ("bw3", "101"): "30th Classic Collection",
    ("dp4", "106"): "30th Classic Collection",
    ("xy5", "106"): "30th Classic Collection",
    ("neo4", "106"): "30th Classic Collection",
    ("ex10", "108"): "30th Classic Collection",
    ("swsh8", "114"): "30th Classic Collection",
    ("swsh9", "123"): "30th Classic Collection",
    ("swsh1", "138"): "30th Classic Collection",
    ("ecard2", "149"): "30th Classic Collection",
    ("sv02", "203"): "30th Classic Collection",
    ("base1", "2"): "Celebrations Classic Collection",
    ("base1", "15"): "Celebrations Classic Collection",
    ("base1", "73"): "Celebrations Classic Collection",
    ("base5", "8"): "Celebrations Classic Collection",
    ("base5", "15"): "Celebrations Classic Collection",
    ("gym2", "15"): "Celebrations Classic Collection",
    ("basep", "24"): "Celebrations Classic Collection",
    ("neo1", "20"): "Celebrations Classic Collection",
    ("neo3", "66"): "Celebrations Classic Collection",
    ("ex4", "9"): "Celebrations Classic Collection",
    ("ex7", "86"): "Celebrations Classic Collection",
    ("ex12", "88"): "Celebrations Classic Collection",
    ("ex15", "93"): "Celebrations Classic Collection",
    ("pop5", "17"): "Celebrations Classic Collection",
    ("dp4", "15"): "Celebrations Classic Collection",
    ("pl2", "109"): "Celebrations Classic Collection",
    ("pl3", "145"): "Celebrations Classic Collection",
    ("hgss1", "107"): "Celebrations Classic Collection",
    ("bw1", "113"): "Celebrations Classic Collection",
    ("bw1", "114"): "Celebrations Classic Collection",
    ("bw4", "54"): "Celebrations Classic Collection",
    ("xy1", "97"): "Celebrations Classic Collection",
    ("xy6", "76"): "Celebrations Classic Collection",
    ("sm2", "60"): "Celebrations Classic Collection",
}
# Finish/variant som bara originalet har (nytrycket är holo
# standardtryck): rubriken bevisar då originalet.
_ORIGINAL_ONLY_RE = re.compile(
    r"\b(reverse[\s-]*holo|non[\s-]*holo|1st edition|"
    r"first edition|1:a upplagan|första upplagan|shadowless|"
    r"stamped|staff|prerelease|pre-release)\b", re.I)


def classic_counterpart(match):
    """Nytryckets setnamn om matchningen är ett classic-original."""
    if not match:
        return None
    return CLASSIC_ORIGINALS.get(
        (match.get("setId"), lid_key(match.get("localId") or "")))


def classic_suspect(title, match, current, normal_sek):
    """Misstänkt nytryck: fast pris långt under originalets värde.

    Bara för pris som är säljarens påstående (Vinted fast pris,
    eller auktion som redan flaggats av sanity_check) — ett lågt
    tidigt bud är normalt och flaggas aldrig här."""
    alt = classic_counterpart(match)
    if not alt or not current or not normal_sek or normal_sek < 100:
        return None
    if _ORIGINAL_ONLY_RE.search(title or ""):
        return None
    ratio = current / normal_sek
    if ratio >= 1 / 3:
        return None
    return (f"priset är {ratio:.2f}x originalets värde — kan vara "
            f"{alt}-nytryck utan att rubriken säger det")


def match_by_number(title, cm, db):
    """Exakt Cardmarket-produkt via kortnummer/set. None om oidentifierat."""
    if not db:
        return None
    jp_code = japanese_promo_code(title)
    if jp_code and is_japanese_title(title):
        # Japansk promo: koden ÄR identiteten. Cardmarkets japanska
        # produkt kan inte väljas säkert ur produktlistan (samma
        # namn/metacard för flera promos), så priset kommer från
        # PriceChartings japanska promo-konsol i klienten.
        before = JP_PROMO_RE.split(title)[0]
        words = [w for w in re.split(r"[^\w'.-]+", before)
                 if w and not re.fullmatch(
                     r"(?i)pokemon|pokémon|card|kort|tcg|promo|"
                     r"japanese|japansk\w*|psa|cgc|bgs|sgc|tag|ace|"
                     r"graded|graderad|holo|rare|full|art|"
                     r"\d{4}|\d{1,3}", w)]
        name = " ".join(words[-3:]).strip(" -") or "Japansk promo"
        return {"name": name, "setName": "Japanese Promo",
                "setId": "jp-promo", "cardNumber": jp_code,
                "method": "japanese-promo", "candidates": 1,
                "confidence": "exact", "language": "ja",
                "trendEur": None, "avg30Eur": None,
                "trendRangeEur": None, "idProduct": None,
                "reason": "Japansk promo — japanskt pris från "
                          "PriceCharting/Cardmarket (language=7)"}
    r = resolve_card(title, db)
    if not r:
        return None
    s, price, by_exp = r["set"], cm[1], cm[3]
    match = {"name": r["name"], "setName": s["name"], "setId": s["id"],
             "localId": r["localId"],
             "cardNumber": r["label"], "method": r["method"],
             "candidates": 1, "confidence": "uncertain",
             "trendEur": None, "avg30Eur": None, "trendRangeEur": None,
             "idProduct": None}
    # Classic-tvetydighet avgörs av rubriken ensam och ska synas
    # som skäl även om produkten/priset ändå inte kan verifieras.
    classic_alt = CLASSIC_ORIGINALS.get((s["id"], lid_key(r["localId"])))
    classic_reason = None
    if r["method"] == "pikachu-14-30-ambiguous":
        classic_reason = ("Pikachu 14/30 kan vara huvudsetets "
                          "Pikachu-delset (036/128) eller Classic "
                          "Collection-nytrycket (014/30, original "
                          "58/102) — rubriken anger inte classic "
                          "collection, så inget pris gissas")
    if classic_alt and not _ORIGINAL_ONLY_RE.search(title):
        if REPRINT_RE.search(title) and s["id"] not in {
                "cel25", "30th", "30th-c", "cel25cc"}:
            classic_reason = (
                f"Rubriken säger nytryck — kan vara {classic_alt} "
                f"i stället för {s['name']}; samma tryckta nummer")
        elif not r["setname_matched"]:
            classic_reason = (
                f"Kan vara {classic_alt}-nytryck — rubriken anger "
                f"varken set ({s['name']}) eller nytryck; samma "
                f"tryckta nummer")
    if classic_reason:
        match["reason"] = classic_reason
    expansion = cm_expansion(s, cm)
    if not expansion:
        if s["id"] == "30th":
            match["reason"] = "30th Celebration: verifierade ankarkort saknas i samma expansion"
        return match
    match["idExpansion"] = expansion
    prods = [p for p in by_exp.get(expansion, [])
             if compact(cm_base_name(p["name"])) == compact(r["name"])]
    if not prods and (s["id"], lid_key(r["localId"])) not in CM_VERIFIED:
        return match
    same = [lid for lid, n in s["cards"] if compact(n) == compact(r["name"])]
    match["candidates"] = len(prods)
    key = (s["id"], lid_key(r["localId"]))
    override = CM_VERIFIED.get(key)
    exact = True
    if override:
        # Kontrollera också namn och expansion mot Cardmarkets aktuella
        # produktlista; ett saknat ID får aldrig ersättas med en gissning.
        prod = next((p for p in by_exp.get(expansion, [])
                     if p["idProduct"] == override[0]), None)
        if not prod:
            match["reason"] = "Verifierat produkt-ID saknas i prisguiden"
            match["verifiedProductId"] = override[0]
            match["candidateProductIds"] = [p["idProduct"] for p in prods]
            match["verifiedPriceAvailable"] = bool(price.get(override[0]))
            return match
        match.update({"productMatch": "verified-id", "cardmarketUrl": cardmarket_english_url(override[1])})
    elif len(prods) == 1 and len(same) == 1:
        prod = prods[0]
        match["productMatch"] = "unique"
    elif (pfc := product_for_card(s, r["localId"], r["name"], cm))[0] \
            and pfc[1]:
        # Promo-mappning per kortnummer (attacker) eller stark
        # sekvensjustering: Pikachu Wizards 4/53, Dark Charizard 21/82.
        prod = pfc[0]
        match["productMatch"] = "verified-id"
    else:
        # ID-sortering är inte kortnummerordning (Aquapolis, Skyridge m.fl.).
        # Flera tryck med samma namn kräver en verifierad explicit koppling.
        match["reason"] = classic_reason or \
            "Flera tryck med samma namn – produkt-ID ej verifierat"
        return match
    if VARIANT_RE.search(title):
        exact = False  # shadowless/1st edition/stamped har eget pris
        match["reason"] = "Variant med eget pris — kontrollera"
    if CONDITION_RISK_RE.search(title):
        exact = False
        match["reason"] = "Uttalat dåligt skick — standardpris gäller ej"
    _frac = NUM_RE.search(title)
    if r["method"] == "set+name" and not (
            (REVERSE_RE.search(title) or NON_HOLO_RE.search(title)
             or re.search(r"\bholo(?:foil)?\b", title, re.I))
            and not (_frac and lid_key(_frac.group(1))
                     != lid_key(r["localId"]))):
        # Enda kortet med namnet i setet + finish angiven i rubriken
        # (reverse/holo) = namn+set+finish dubbelkollat, auto.
        # Utan finish är prisfältet okänt -> osäkert.
        exact = False
    # Nytrycksord som bekräftar det identifierade setet är ingen
    # osäkerhet: "Lycanroc 138/128, 30th" ÄR 30th Celebration.
    # Bara när ordet pekar på ett annat set än det identifierade
    # (Gengar 94/102 "30th Classic Collection" -> Triumphant)
    # förblir det osäkert.
    reprint_confirmed = (
        (s["id"] == "30th" and re.search(r"\b30th\b", title, re.I))
        or (s["id"] == "cel25" and re.search(r"\bcelebrations\b", title, re.I))
        or (s["id"] in {"30th-c", "cel25cc"}
            and re.search(r"\bclassic collection\b", title, re.I)))
    if not r["setname_matched"] and not reprint_confirmed \
            and REPRINT_RE.search(title):
        exact = False  # t.ex. Classic Collection-nytryck av originalkort
    if classic_reason:
        exact = False
        match["reason"] = classic_reason
    japanese = is_japanese_title(title)
    if FOREIGN_RE.search(title) and not japanese:
        exact = False  # Cardmarket-priset gäller västerländskt tryck
    g = price.get(prod["idProduct"]) or {}
    reverse = bool(REVERSE_RE.search(title))
    non_holo = bool(NON_HOLO_RE.search(title))
    native_holo = key in CM_STANDARD_HOLO or (s["id"] in {"ecard2", "ecard3"} and lid_key(r["localId"]).startswith("h"))
    if reverse and non_holo or (native_holo and (reverse or non_holo)):
        exact = False
        match["reason"] = "Motsägande eller ej verifierad finish i annonsen"
    elif s["id"] in {"ecard2", "ecard3"} and not native_holo and not reverse and not non_holo and re.search(r"\bholo(?:foil)?\b", title, re.I) and any(lid_key(lid).startswith("h") for lid in same):
        exact = False
        match["reason"] = "Holo och numrerat standardkort – kontrollera reverse-variant"
    trend, avg30 = (g.get("trend-holo"), g.get("avg30-holo")) if reverse else (g.get("trend"), g.get("avg30"))
    if japanese:
        # Japanskt tryck: engelska priset ovan får aldrig användas.
        # Entydig japansk Cardmarket-produkt (samma metacard) ger
        # japanskt Cardmarket-pris; annars exakt identitet utan
        # Cardmarket-pris och värdet bärs av PriceChartings
        # japanska konsol i klienten.
        jp_prod = japanese_cm_product(prod, r["name"], cm, db)
        match["language"] = "ja"
        if jp_prod:
            prod = jp_prod
            g = price.get(prod["idProduct"]) or {}
            trend, avg30 = (g.get("trend-holo"), g.get("avg30-holo")) \
                if reverse else (g.get("trend"), g.get("avg30"))
            match["productMatch"] = "verified-id"
            match["cardmarketUrl"] = cardmarket_japanese_url(
                "https://www.cardmarket.com/en/Pokemon/Products"
                f"?idProduct={prod['idProduct']}")
            if not (trend or avg30):
                match["reason"] = ("Japansk Cardmarket-produkt saknar "
                                   "pris ännu — japanskt PriceCharting-"
                                   "pris används")
        else:
            match.update({
                "idProduct": None, "candidates": 1,
                "confidence": "exact" if exact else "uncertain",
                "finish": "reverse holo" if reverse else
                "holo" if native_holo else "standardtryck",
                "trendEur": None, "avg30Eur": None,
                "reason": "Japanskt kort — japanskt pris från "
                          "PriceCharting/Cardmarket (language=7), "
                          "aldrig engelska priset"})
            match.pop("cardmarketUrl", None)
            return match
    elif not (trend or avg30):
        exact = False
        match["reason"] = "Inget verifierat pris för aktuell finish"
    match.update({
        "idProduct": prod["idProduct"], "candidates": len(prods),
        # Direktlänk till matchade produkten (verifierad URL vinner);
        # klienten bygger annars samma länk ur idProduct/sökning.
        "cardmarketUrl": (match.get("cardmarketUrl")
                          if match.get("language") == "ja"
                          else cardmarket_english_url(
                              match.get("cardmarketUrl"))
                          or cardmarket_product_url(prod["idProduct"])),
        "confidence": "exact" if exact else "uncertain",
        "finish": "reverse holo" if reverse else "holo" if native_holo else "standardtryck",
        "trendEur": trend if exact else None, "avg30Eur": avg30 if exact else None,
    })

    return match


def cardmarket_english_url(url):
    """Prioritera engelska kort: language=1 är Cardmarkets
    språkfilter för engelska erbjudanden."""
    if not url or "language=" in url:
        return url
    return url + ("&" if "?" in url else "?") + "language=1"


def cardmarket_japanese_url(url):
    """language=7 är Cardmarkets språkfilter för japanska kort."""
    if not url or "language=" in url:
        return url
    return url + ("&" if "?" in url else "?") + "language=7"


def cardmarket_product_url(id_product):
    """Cardmarkets produkt-redirect för ett idProduct."""
    return cardmarket_english_url(
        "https://www.cardmarket.com/en/Pokemon/Products"
        f"?idProduct={int(id_product)}")


def https_url(url):
    """Tradera-API:t ger http://-länkar. Normalisera till https så
    annonsen öppnas direkt på https-domänen där inloggningscookien
    ligger, utan http->https-redirect i PWA:ns in-app-vy."""
    if not url:
        return None
    u = urllib.parse.urlparse(str(url))
    if u.scheme == "http" and u.hostname and u.hostname.endswith("tradera.com"):
        return urllib.parse.urlunparse(u._replace(scheme="https"))
    return str(url)


def pc_name(name):
    """Kortnamn i PriceChartings format: symboler översätts, skickas
    aldrig råa. Robins exempel: Cardmarket/setdb heter "Mew ☆ δ"
    (Δ i Cardmarket) men PriceChartings produkt är
    "Mew [Gold Star] #101", så ☆/★ -> "Gold Star". Delta-tecknet
    (δ/Δ, Delta Species) utelämnas: PriceChartings produktnamn har
    det inte (t.ex. "Nidoran M #57" Dragon Frontiers), set/nummer
    identifierar kortet ändå. Syskon ur setdb: ◇/♢ (Prism Star)
    -> "Prism Star" ("Arceus Prism Star #96"), ♂/♀ -> M/F
    ("Nidoran M"), α/β/γ/Ω skrivs ut, é -> e (Flabébé, Poké Ball),
    ’ -> ', — -> mellanslag, hak-/rundparenteser och kolon bort
    (Unown [A] -> "Unown A", Type: Null -> "Type Null"). & ' . -
    ! ? # + behålls (TAG TEAM, Farfetch'd, Unown !, Poke Blower +).
    Övriga icke-ASCII (t.ex. katakana i ナッシー[Exeggutor]) tas
    bort så det latinska namnet blir kvar. Speglar pcName i
    assets/pricecharting.js."""
    s = name or ""
    # Står varianten redan i ord ("Mew Gold Star ☆") ska symbolen
    # inte ge en dubblett.
    gold = " " if re.search(r"\bgold\s*star\b", s, re.I) else " Gold Star "
    prism = " " if re.search(r"\bprism\s*star\b", s, re.I) else " Prism Star "
    s = re.sub(r"[☆★✦✧⭐]", gold, s)
    s = re.sub(r"[◇♢◆♦]", prism, s)
    s = s.replace("♂", " M ").replace("♀", " F ")
    s = re.sub(r"[δΔ]", " ", s)
    for sym, word in (("α", " Alpha "), ("β", " Beta "),
                      ("γ", " Gamma "), ("Ω", " Omega "),
                      ("ω", " Omega "), ("λ", " Lambda ")):
        s = s.replace(sym, word)
    s = s.replace("’", "'").replace("—", " ").replace("–", " ")
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^\x00-\x7f]", " ", s)
    s = re.sub(r"[\[\](){}:;\"“”]", " ", s)
    s = re.sub(r"\b(Gold Star|Prism Star)(?:\s+\1\b)+", r"\1", s,
               flags=re.I)
    return re.sub(r"\s+", " ", s).strip()


# Variant som rubriken/namnet självt påstår. PriceChartings
# sökfilter exclude-variants=true döljer ALLA variantprodukter
# ([1st Edition], [Reverse Holo], [Gold Star] m.fl.), så det får
# bara sättas när annonsen INTE är en variant: Robin vill slippa
# 1st edition/reverse-alternativen när rubriken inte säger det,
# men en Gold Star/shadowless/stamped-annons ska hitta sin
# variantprodukt. Vanlig "holo" blockerar inte (holo är oftast
# basprodukten, Robins Beautifly/Shining Charizard), och
# "unlimited" betyder uttryckligen inte 1st edition.
PC_VARIANT_RE = re.compile(
    r"\b(reverse[\s-]*(?:holo(?:foil)?|foil)|reversed?|omvänd[\s-]*holo|"
    r"non[\s-]*holo(?:foil)?|icke[\s-]*holo|no[\s-]*holo|utan[\s-]*holo|"
    r"1st edition|first edition|1:a upplagan|första upplagan|"
    r"shadowless|stamped|staff|prerelease|pre-release|"
    r"gold\s*star|prism\s*star|poke\s*ball|pokeball|"
    r"master\s*ball|masterball|cosmos|galaxy|cracked\s*ice|"
    r"confetti|crosshatch|mirror\s*holo|winner|championship|"
    r"classic\s*collection|30th)\b"
    r"|[☆★✦✧⭐◇♢◆♦]", re.I)


def pc_exclude_variants(title, query):
    """True om PriceCharting-sökningen ska dölja varianter: varken
    rubriken eller sökfrågan (identifierat namn, t.ex. Gold Star
    ur ☆) påstår någon variant."""
    return not PC_VARIANT_RE.search(f"{title or ''} {query or ''}")


def pc_title(title):
    """Rubrik utan Vinteds katalogsuffix (", varumärke: Pokémon,
    skick: ..., 28.31 kr"), som Tradera-rubriker saknar. Utan
    klippningen läckte suffixet in i PriceCharting-sökningen för
    Vinted-kort utan nummerfraktion/matchning (279 av 600 live)
    och variantord i suffixet kunde styra exclude-filtret.
    Speglar klippningen i assets/pricecharting.js."""
    return re.split(r",\s*(?:varumärke|skick|storlek):", title or "",
                    flags=re.I)[0]


# Direktlänk till produkten när kortet är säkert identifierat och
# setet känt (Robins Gengar 11/110 Legendary Collection ska gå
# direkt till produkten, inte till en sökning med 3 träffar):
# /game/pokemon-<set>/<namn>[-variant]-<nummer>, t.ex.
# pokemon-legendary-collection/gengar-11, gengar-reverse-holo-11,
# pokemon-base-set/charizard-1st-edition-4, blaine's-charizard-2,
# reshiram-&-charizard-gx-20, mew-gold-star-101. PriceCharting
# redirectar slug-varianter (& bort/utskrivet, versaler), så
# generisk slug ur setnamnet räcker med undantagen nedan.
# Speglar pcDirectUrl i assets/pricecharting.js (klienten räknar
# om så befintlig data + manuella matchningar rättas direkt).
PC_SET_SLUG = {
    "sv03.5": "scarlet-&-violet-151",  # setdb heter bara "151"
    "ecard1": "expedition",  # inte expedition-base-set
    "ex6": "fire-red-&-leaf-green",  # setdb: FireRed & LeafGreen
    "hgss1": "heartgold-soulsilver",  # setdb saknar &
    # Delset bor under huvudsetets konsol (TG01/GG/SV-nummer):
    "sma": "hidden-fates", "swsh4.5sv": "shining-fates",
    "swsh12.5gg": "crown-zenith", "swsh9tg": "brilliant-stars",
    "swsh10tg": "astral-radiance", "swsh11tg": "lost-origin",
    "swsh12tg": "silver-tempest",
    # Classic-nytryck bor under huvudsetets konsol hos
    # PriceCharting, numrerade med originalets tryckta nummer
    # (Lugia #149 Pokemon 30th Celebration, Charizard #4 Pokemon
    # Celebrations) — verifierat mot konsolsidorna 2026-12-18.
    "30th-c": "30th-celebration", "cel25cc": "celebrations",
}
# Set där direktlänk inte gissas: promos (SVP 085 heter
# pikachu-with-grey-felt-hat-85, SWSH-promot bor ibland under
# Celebrations), McDonald's, trainer kits, jumbo/sample/energi
# m.m. -> sökning. Classic Collection direktlänkas via
# PC_CLASSIC nedan (tryckt nummer = originalets).
PC_NO_DIRECT = {
    "basep", "bwp", "dpp", "hgssp", "mep", "np", "smp", "svp",
    "swshp", "xyp", "wp", "bog", "rc",
    "jumbo", "sp", "fut2020", "ru1", "xya", "mfb", "ex5.5", "exu",
    "mee", "sve", "2011bw", "2012bw", "2014xy", "2015xy", "2016xy",
    "2017sm", "2018sm", "2019sm", "2021swsh", "2022swsh", "2023sv",
    "2024sv"}

# Classic-nytryck (30th-c/cel25cc): PriceCharting numrerar
# produkten med originalets tryckta nummer under huvudsetets
# konsol, inte indexlabeln (Lugia 029/30 = Lugia #149 Pokemon
# 30th Celebration). Kartan är (set-id, lid_key) -> (tryckt
# nummer, PriceCharting-namn eller None för setdb-namnet),
# verifierad mot konsolsidorna pokemon-30th-celebration och
# pokemon-celebrations 2026-12-18 (alla 30 + 25 kort; Claydol
# är [Holo]-produkten claydol-holo-15). Speglar PC_CLASSIC i
# assets/pricecharting.js; prishämtningen
# (scripts/fetch_pricecharting.py) matchar konsolraderna med
# samma karta så classic-priserna hämtas med huvudsetets sida.
PC_CLASSIC = {
    ("30th-c", "1"): (4, None), ("30th-c", "2"): (5, None),
    ("30th-c", "3"): (11, None), ("30th-c", "4"): (11, None),
    ("30th-c", "5"): (18, None), ("30th-c", "6"): (19, None),
    ("30th-c", "7"): (25, None), ("30th-c", "8"): (33, None),
    ("30th-c", "9"): (41, None), ("30th-c", "10"): (43, None),
    ("30th-c", "11"): (47, None), ("30th-c", "12"): (50, None),
    ("30th-c", "13"): (57, None), ("30th-c", "14"): (58, None),
    ("30th-c", "15"): (69, None), ("30th-c", "16"): (85, None),
    ("30th-c", "17"): (89, None), ("30th-c", "18"): (94, None),
    ("30th-c", "19"): (99, None), ("30th-c", "20"): (100, None),
    ("30th-c", "21"): (101, None),
    ("30th-c", "22"): (106, "Palkia LV.X"),
    ("30th-c", "23"): (106, None), ("30th-c", "24"): (106, None),
    ("30th-c", "25"): (108, None), ("30th-c", "26"): (114, None),
    ("30th-c", "27"): (123, None), ("30th-c", "28"): (138, None),
    ("30th-c", "29"): (149, None), ("30th-c", "30"): (203, None),
    ("cel25cc", "cc1"): (2, None), ("cel25cc", "cc2"): (4, None),
    ("cel25cc", "cc3"): (15, None), ("cel25cc", "cc4"): (73, None),
    ("cel25cc", "cc5"): (8, None),
    ("cel25cc", "cc6"): (15, "Here Comes Team Rocket"),
    ("cel25cc", "cc7"): (15, None),
    ("cel25cc", "cc8"): (24, "Pikachu Birthday"),
    ("cel25cc", "cc9"): (20, None), ("cel25cc", "cc10"): (66, None),
    ("cel25cc", "cc11"): (9, None), ("cel25cc", "cc12"): (86, None),
    ("cel25cc", "cc13"): (88, None), ("cel25cc", "cc14"): (93, None),
    ("cel25cc", "cc15"): (17, "Umbreon"),
    ("cel25cc", "cc16"): (15, "Claydol Holo"),
    ("cel25cc", "cc17"): (109, None),
    ("cel25cc", "cc18"): (145, None),
    ("cel25cc", "cc19"): (107, None),
    ("cel25cc", "cc20"): (113, None),
    ("cel25cc", "cc21"): (114, None),
    ("cel25cc", "cc22"): (54, None), ("cel25cc", "cc23"): (97, None),
    ("cel25cc", "cc24"): (76, None), ("cel25cc", "cc25"): (60, None),
}
# Variantord utan verifierad slugform -> sökning i stället.
PC_UNMAPPED_VARIANT_RE = re.compile(
    r"\b(stamped|staff|prerelease|pre-release|poke\s*ball|pokeball|"
    r"master\s*ball|masterball|cosmos|galaxy|cracked\s*ice|confetti|"
    r"crosshatch|mirror\s*holo|winner|championship|prize\s*pack|"
    r"jumbo)\b", re.I)


def pc_slug(s):
    s = pc_name(s).lower().replace(".", "")
    return re.sub(r"-+", "-", re.sub(r"\s+", "-", s)).strip("-")


def pc_direct_url(title, r):
    """Direktlänk ur identifierat kort (resolve_card) eller None.

    None = osäker identitet/variant/set -> sökfallback. Pris-
    osäkerhet (1st edition m.m.) hindrar inte: varianten sätts i
    sluggen. Utländska tryck har egna konsoler hos PriceCharting
    och nytrycksord som pekar på annat set ger sökning."""
    if not r:
        return None
    s, set_id = r["set"], r["set"]["id"]
    if set_id in PC_NO_DIRECT or set_id.startswith("tk-"):
        return None
    if FOREIGN_RE.search(title) or PC_UNMAPPED_VARIANT_RE.search(title):
        return None
    classic = PC_CLASSIC.get((set_id, lid_key(r["localId"])))
    if REPRINT_RE.search(title) and set_id not in {
            "cel25", "30th", "30th-c", "cel25cc"}:
        return None
    # Jubileumsord för fel classic-set = identiteten stämmer inte.
    if set_id == "30th-c" and re.search(r"\bcelebrations\b", title, re.I):
        return None
    if set_id == "cel25cc" and re.search(r"\b30th\b", title, re.I):
        return None
    # PriceCharting-namnet ur kartan vinner (Palkia LV.X,
    # Pikachu Birthday, Umbreon utan Gold Star m.fl.).
    name_pc = pc_name(classic[1] if classic and classic[1]
                      else r["name"])
    if not name_pc or re.search(r"[!?#+]", name_pc):
        return None
    # Delta Species utan Gold/Prism Star är egen produkt hos
    # PriceCharting ([Delta Species]) — slugformen overifierad.
    if re.search(r"[δΔ]", r["name"]) and not re.search(
            r"(gold|prism) star", name_pc, re.I):
        return None
    # Rubriken påstår Gold/Prism Star men namnet saknar det.
    if not (classic and classic[1]):
        if re.search(r"\bgold\s*star\b|[☆★✦✧⭐]", title, re.I) \
                and "gold star" not in name_pc.lower():
            return None
        if re.search(r"\bprism\s*star\b|[◇♢◆♦]", title, re.I) \
                and "prism star" not in name_pc.lower():
            return None
    nm = re.match(r"^([A-Za-z]{1,3})?(\d{1,3})([a-z])?$",
                  str(r["localId"]).strip())
    if not nm:
        return None
    # Kodade nummer behåller nollor (TG01, SV49), rena nummer inte
    # (018 -> 18, 053 -> 53).
    num = (nm.group(1) + nm.group(2)).lower() if nm.group(1) \
        else str(int(nm.group(2))) + (nm.group(3) or "")
    label_num = str(int(nm.group(2)))
    if classic:
        num = str(classic[0])  # tryckta originalnumret
    frac = re.search(r"\b(\d{1,3})/\d{1,3}\b", title)
    if frac and str(int(frac.group(1))) not in {num, label_num}:
        return None  # rubrikens nummer är ett annat kort
    variants = []
    if classic and (REVERSE_RE.search(title) or NON_HOLO_RE.search(title)
                    or re.search(r"\b(shadowless|1st edition|"
                                 r"first edition)\b", title, re.I)):
        return None  # classic-nytryck är holo; variant = originalet
    if REVERSE_RE.search(title):
        variants.append("reverse-holo")
    if NON_HOLO_RE.search(title):
        # [Non-Holo] som egen produkt finns i moderna set; vintage
        # non-holo rare ÄR basprodukten (Muk #28 Fossil) -> sökning.
        if not re.match(r"(bw|xy|sm|swsh|sv|me)\d", set_id) \
                and set_id not in {"det1", "cel25", "g1"}:
            return None
        variants.append("non-holo")
    if re.search(r"\bshadowless\b", title, re.I):
        variants.append("shadowless")
    if re.search(r"\b(1st edition|first edition|1:a upplagan|"
                 r"första upplagan)\b", title, re.I):
        variants.append("1st-edition")
    if len(variants) > 1:
        return None
    set_slug = PC_SET_SLUG.get(set_id) or pc_slug(s["name"])
    if not set_slug:
        return None
    return ("https://www.pricecharting.com/game/pokemon-" + set_slug
            + "/" + pc_slug(name_pc)
            + ("-" + variants[0] if variants else "") + "-" + num)


def pricecharting_url(title, db=None):
    title = pc_title(title)
    r = resolve_card(title, db) if db else None
    direct = pc_direct_url(title, r)
    if direct:
        return direct
    q = pricecharting_query(title, db, r)
    params = {"q": q, "type": "prices"}
    if pc_exclude_variants(title, q):
        params["exclude-variants"] = "true"
    return ("https://www.pricecharting.com/search-products?"
            + urllib.parse.urlencode(params))


def pricecharting_query(title, db=None, r=None):
    """Sökfråga till PriceCharting: kortnamn + nummer (Robins exempel
    "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices" ska söka
    "Beautifly 219/217", inte hela rubriken).

    Finish: PriceCharting har reverse holo och non-holo som egna
    produkter ([Reverse Holo]/[Non-Holo]), så de orden tas med.
    Vanlig "holo" tas INTE med: holo är standardprodukten för
    holo-kort (secret rares/illustration rares är alltid holo), och
    ordet drar in reverse-annonser i träffarna. Shadowless/1st
    edition och graderingsbolag+betyg är egna produkter/priser och
    tas med. Symboler i kortnamnet översätts via pc_name
    ("Mew ☆ δ" -> "Mew Gold Star"), och säger rubriken Gold
    Star/Prism Star (ord eller ☆/◇) fast namnet saknar det tas
    det med som variantord."""
    title = pc_title(title)
    if r is None and db:
        r = resolve_card(title, db)
    extra = []
    if is_japanese_title(title):
        extra.append("Japanese")
        jp_code = japanese_promo_code(title)
        if jp_code and not r:
            words = pc_name(re.sub(
                r"\b(pokemon|pokémon|card|kort|tcg|promo|japanese|"
                r"japansk\w*)\b", " ",
                JP_PROMO_RE.split(title)[0], flags=re.I)).split()
            base = " ".join(words[-3:] + [jp_code])
            return " ".join([base] + extra)
    name_pc = pc_name(r["name"]) if r else ""
    if (re.search(r"\bgold\s*star\b|[☆★✦✧⭐]", title, re.I)
            and "gold star" not in name_pc.lower()):
        extra.append("Gold Star")
    if (re.search(r"\bprism\s*star\b|[◇♢◆♦]", title, re.I)
            and "prism star" not in name_pc.lower()):
        extra.append("Prism Star")
    if REVERSE_RE.search(title):
        extra.append("reverse holo")
    elif NON_HOLO_RE.search(title):
        extra.append("non-holo")
    if re.search(r"\bshadowless\b", title, re.I):
        extra.append("shadowless")
    if re.search(r"\b(1st edition|first edition)\b", title, re.I):
        extra.append("1st edition")
    # Classic-nytryck bär originalets nummer: utan jubileumsordet
    # hittar sökningen originalet (Lugia 149/147 = Aquapolis).
    if r and r["set"]["id"] == "30th-c":
        extra.append("30th")
    elif r and r["set"]["id"] == "cel25cc":
        extra.append("Celebrations")
    g = GRADE_RE.search(title)
    if g:
        extra.append(f"{g.group(1).upper()} "
                     f"{g.group(3).replace(',', '.')}")
    if r:
        classic = PC_CLASSIC.get((r["set"]["id"],
                                  lid_key(r["localId"])))
        if classic:
            # Tryckta numret + jubileumsordet (extra ovan), aldrig
            # indexlabeln 029/30 som PriceCharting inte känner.
            base = f"{pc_name(classic[1] or r['name'])} {classic[0]}"
        else:
            # Numret ur rubriken vinner över label: vid
            # set+name-matchning är label ett annat tryck av samma
            # namn, inte annonsens kort.
            frac = re.search(r"\b\d{1,3}/\d{1,3}\b", title)
            base = f"{name_pc} {frac.group(0) if frac else r['label']}"
    else:
        m = re.search(r"(.+?)\s+\(?(\d{1,3}/\d{1,3})\)?\b", title)
        if m:
            name = re.sub(r"\b(pokemon|pokémon|card|kort|tcg)\b", " ",
                          m.group(1), flags=re.I)
            words = pc_name(name).split()[-4:]
            base = " ".join(words + [m.group(2)])
        else:
            base = re.sub(r"\b(pokemon|pokémon)\s+(prices|card|kort|tcg)\b",
                          " ", title, flags=re.I)
            base = re.sub(r"\bholo(?:foil)?\b", " ", base, flags=re.I)
            base = pc_name(base)[:80].strip(" ,")
            # Variantorden står redan kvar i rubriken här. Rubrik
            # som bara är "Pokémon kort" ger tom fråga — sök
            # generiskt i stället för att skicka tomt/suffix.
            return base or "Pokemon"
    extra = [e for e in extra if e.lower() not in base.lower()]
    return " ".join([base] + extra)


def flatten_attrs(item):
    """Plattar ut attributeValues (term/number) + ev. attributes-dict till text."""
    parts = []
    av = item.get("attributeValues") or {}
    for key in ("termAttributeValues", "numberAttributeValues"):
        for a in av.get(key) or []:
            parts += [str(a.get(k, "")) for k in ("key", "name", "value")]
            parts += [str(v) for v in (a.get("values") or [])]
    attrs = item.get("attributes") or {}
    if isinstance(attrs, dict):
        for k, v in attrs.items():
            parts.append(str(k))
            parts += [str(x) for x in (v if isinstance(v, list) else [v])]
    return " ".join(parts)


def classify(item):
    """Returnerar (kind, grade_label): graded / ungraded / uncertain / lot."""
    title = item.get("shortDescription") or item.get("title") or ""
    attrs = flatten_attrs(item)
    text = f"{title} {attrs}"
    m = GRADE_RE.search(text)
    attr_grade = re.search(r"pokemon[_ ]?grade\D{0,4}(10|9[.,]5|9|8[.,]5|8|7[.,]5|7|6|5|4|3|2|1)\b",
                           attrs, re.I)
    if m:
        return "graded", (f"{m.group(1).upper()} "
                          f"{m.group(3).replace(',', '.')}")
    if attr_grade:
        return "graded", f"Grade {attr_grade.group(1).replace(',', '.')}"
    if SLAB_RE.search(text):
        return "graded", "Graderad"
    cm_company = GRADE_COMPANY_RE.search(title)
    if cm_company:
        return "graded", cm_company.group(1).upper()
    # Icke-singel (bulk/box/booster/tillbehör): kind=lot för bakåt-
    # kompatibilitet, category skiljer dem åt. Inget värde/maxbud.
    if classify_category(title) in NON_SINGLE_CATEGORIES:
        return "lot", None
    # Förseglat (sealed promo): eget slag, jämförs aldrig rakt av
    # mot löst kortpris — förseglat har eget premium.
    if SEALED_RE.search(title):
        return "sealed", None
    # Enskilt kort utan grade-spår: ograderat, men märkt som bedömning.
    return "ungraded", None


def http_json(url, headers=None, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    last, buf = None, b""
    for attempt in range(8):
        hdrs = {
            "User-Agent": "Mozilla/5.0 (pokescalpergang price comparison)",
            "Accept": "application/json",
            **({"Content-Type": "application/json"} if data else {}),
            **(headers or {}),
        }
        if buf and data is None:  # återuppta avbruten stor nedladdning
            hdrs["Range"] = f"bytes={len(buf)}-"
        req = urllib.request.Request(url, data=data, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                chunk = r.read()
                buf = buf + chunk if (buf and r.status == 206) else chunk
                return json.loads(buf.decode("utf-8"))
        except urllib.error.HTTPError as e:
            # Visa API:ts feltext (t.ex. Traderas error.code/message) i loggen
            # och retrya inte 4xx — det är validering/auth, inte nätfel.
            detail = e.read().decode("utf-8", "replace")[:500]
            err = RuntimeError(f"HTTP {e.code} mot {url}: {detail}")
            err.status = e.code
            # 429 = stopp direkt (samma regel som resten av koden);
            # att hamra vidare förvärrar bara blockeringen.
            raise err from None
        except Exception as e:  # tillfälliga nätfel är vanliga mot stora filer
            last = e
            partial = getattr(e, "partial", None)
            if partial and data is None:
                buf = buf + partial if buf else partial
            time_module.sleep(2)
    raise last


def fetch_window_end(now):
    """Slut för hämtfönstret (svensk tid): alltid imorgon 23:59.

    Robin 2026-12-19 02:32: sidan laddade inga nya annonser —
    datan var från 2026-12-18 23:24 och GitHubs schema (7,37 varje
    timme) hade inte landat på över 3 timmar, så listan stod tom
    trots att auktioner går ut idag. "Finns det inga som går ut
    idag? Isåfall ladda för nästkommande dag." Därför hämtas alltid
    idag + nästkommande dag: varje körning som faktiskt landar
    fyller listan för två dagar, så den aldrig står tom bara för
    att schemat tappas över midnatt. Dagens kort sorteras först
    (sluttid), imorgons efter.
    """
    return datetime.combine(now.date() + timedelta(days=1), time.max, TZ)


def fetch_tradera(app_id, app_key):
    """Aktiva Pokémon-auktioner i hämtfönstret (se fetch_window_end)."""
    now = datetime.now(TZ)
    day_end = fetch_window_end(now)
    # Trimma: inklistrade secrets får lätt med sig mellanslag/radbrytning,
    # vilket ger ogiltiga headers och HTTP 400.
    headers = {"X-App-Id": str(app_id).strip(), "X-App-Key": str(app_key).strip()}
    items, page = [], 1
    minimal = False
    while page <= 30:
        body = {
            "searchWords": "pokemon", "categoryId": 0,
            "orderBy": "EndDateAscending",
            "itemsPerPage": 240, "pageNumber": page,
        }
        if not minimal:
            body.update({"itemStatus": "Active", "itemType": "Auction"})
        try:
            res = http_json(f"{TRADERA}/search/advanced", headers, body)
        except RuntimeError as e:
            # Fallback: minimal body enligt OpenAPI-schemat, filtrera
            # auktion/aktiv på klientsidan i stället.
            if getattr(e, "status", None) == 400 and not minimal:
                print(f"VARNING: search/advanced 400 ({e}); provar minimal body.",
                      file=sys.stderr)
                minimal = True
                continue
            raise
        batch = res.get("items") or []
        if not batch:
            break
        stop = False
        for it in batch:
            end = parse_dt(it.get("endDate"))
            if end is None or it.get("isEnded"):
                continue
            if it.get("itemType") in ("PureBuyItNow", "ShopItem", "ContactOnly"):
                continue
            if end > day_end:
                stop = True
                continue
            if end >= now - timedelta(minutes=5):
                items.append(it)
        if stop or page >= (res.get("totalNumberOfPages") or page):
            break
        page += 1
    # Dedupe på id, behåll första.
    seen, out = set(), []
    for it in items:
        if it.get("id") not in seen:
            seen.add(it.get("id")); out.append(it)
    return out


def parse_dt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(TZ)
    except ValueError:
        return None


def fetch_cardmarket():
    """Returnerar (products_by_name, price_by_id, created)."""
    products = http_json(f"{CM_BASE}/productList/products_singles_6.json", timeout=180)
    guide = http_json(f"{CM_BASE}/priceGuide/price_guide_6.json", timeout=180)
    plist = products if isinstance(products, list) else \
        (products.get("products") or []) if isinstance(products, dict) else []
    if isinstance(products, dict) and not plist:
        plist = next((v for v in products.values() if isinstance(v, list)), [])
    glist = guide if isinstance(guide, list) else \
        (guide.get("priceGuides") or []) if isinstance(guide, dict) else []
    if isinstance(guide, dict) and not glist:
        glist = next((v for v in guide.values() if isinstance(v, list)), [])
    if not plist or not glist:
        raise RuntimeError("Cardmarket: tom produkt-/prislista — "
                           "skriver inte över bra data med tom")
    price = {g.get("idProduct"): g for g in glist if isinstance(g, dict)}
    by_name = {}
    for p in plist:
        if not isinstance(p, dict):
            continue
        # Produktnamn ser ut som "Charizard [Energy Burn | Fire Spin]" —
        # indexera på basnamnet före hakparentesen.
        raw = p.get("name") or p.get("enName") or ""
        name = norm(cm_base_name(raw))
        if len(name) >= 3:
            by_name.setdefault(name, []).append(p)
    by_exp = collections.defaultdict(list)
    for p in plist:
        if isinstance(p, dict) and p.get("idExpansion"):
            by_exp[p["idExpansion"]].append(p)
    for ps in by_exp.values():
        ps.sort(key=lambda p: p["idProduct"])
    created = guide.get("createdAt") if isinstance(guide, dict) else None
    return by_name, price, created, by_exp


def match_cardmarket(title, by_name, price):
    """Matchar längsta produktnamn som förekommer i titeln.

    Returnerar dict med trend/avg30 (EUR), matchningssäkerhet och kandidater,
    eller None. Flera produkter med samma namn = osäker matchning: då används
    medianen av kandidaternas trend och det markeras tydligt.
    """
    t = " " + norm(title) + " "
    best = None
    for name, prods in by_name.items():
        if f" {name} " in t and (best is None or len(name) > len(best[0])):
            best = (name, prods)
    if not best:
        return None
    name, prods = best
    # Smalna av med ord ur hakparentesen (attack/set), t.ex. "Evolving Skies"
    # eller "Energy Burn" i titeln. Bara om det ger en tydlig vinnargrupp.
    title_words = set(norm(title).split()) - set(name.split())
    scored = []
    for p in prods:
        bracket = norm((p.get("name") or "").split("[", 1)[1]) if "[" in (p.get("name") or "") else ""
        scored.append((len(title_words & set(bracket.split())), p))
    top = max((s for s, _ in scored), default=0)
    if top >= 2:
        narrowed = [p for s, p in scored if s == top]
        if len(narrowed) < len(prods):
            prods = narrowed
    trends, avg30s = [], []
    for p in prods:
        g = price.get(p.get("idProduct")) or {}
        # Holo/reverse-varianter ligger i egna fält; ta högsta relevanta om
        # titeln säger holo, annars vanliga trend/avg30.
        holo = "holo" in t
        tr = g.get("trend-holo") if holo and g.get("trend-holo") else g.get("trend")
        a30 = g.get("avg30-holo") if holo and g.get("avg30-holo") else g.get("avg30")
        if tr: trends.append(tr)
        if a30: avg30s.append(a30)
    if not trends and not avg30s:
        return {"name": name, "candidates": len(prods), "confidence": "uncertain",
                "method": "name", "trendEur": None, "avg30Eur": None}
    med = lambda xs: sorted(xs)[len(xs) // 2] if xs else None
    return {
        "name": name, "candidates": len(prods), "method": "name",
        "confidence": "uncertain",
        "trendEur": med(trends), "avg30Eur": med(avg30s),
        "trendRangeEur": [min(trends), max(trends)] if len(trends) > 1 else None,
    }


def eur_sek():
    if os.environ.get("EUR_SEK"):
        return float(os.environ["EUR_SEK"]), "fast kurs (EUR_SEK)"
    try:
        d = http_json("https://api.frankfurter.app/latest?from=EUR&to=SEK", timeout=20)
        return float(d["rates"]["SEK"]), f"ECB {d.get('date', '')}"
    except Exception:
        return 11.0, "fallback 11,00 (kurs kunde inte hämtas)"


def price_basis_eur(trend, avg30):
    """Prisbas (EUR) ur Cardmarkets trend/30-dagars + osäker-flagga.

    Nära-noll (<0,10 €) mot ett rimligt andra värde är trasig data
    (Robins Rayquaza EX 60/108: trend 0,02 €, 30d 103,68 €) och
    ignoreras — det rimliga värdet används. Två rimliga värden som
    avviker >10x kan inte båda stämma: osäkert pris, ingen bas
    (diff/maxbud döljs, exakt-eller-ärligt). Annars avg30 före trend.
    """
    vals = [v for v in (trend, avg30) if isinstance(v,(int,float)) and v > 0]
    if not vals:
        return None, False
    if len(vals) == 2:
        lo, hi = min(vals), max(vals)
        if lo < 0.10 <= hi:
            return hi, False
        if hi / lo > 10:
            return None, True
    return (avg30 if isinstance(avg30,(int,float)) and avg30 > 0 else trend), False


def sanity_check(current, normal_sek, bid_count, end_date):
    """Misstänkt felmatchning om budet avviker kraftigt från matchat pris.

    >3x normalpris är stark signal (fel variant/förseglat/graderat).
    <1/3 räknas bara med många bud nära slut — annars är det oftast bara
    ett lågt startbud tidigt i auktionen, vilket är hela poängen med sidan.
    Returnerar skäl eller None.
    """
    if not current or not normal_sek:
        return None
    ratio = current / normal_sek
    # Golv för absolutbelopp: bulk-kort för några kronor bjuds lätt upp
    # till porto-nivå utan att matchningen är fel.
    if ratio > 3 and normal_sek >= 50 and current >= 150:
        return f"budet är {ratio:.1f}x matchat pris"
    if ratio < 1 / 3 and normal_sek >= 100 and (bid_count or 0) >= 5:
        end = parse_dt(end_date)
        if end and end - datetime.now(TZ) < timedelta(hours=2):
            return f"budet är {ratio:.2f}x matchat pris trots många bud nära slut"
    return None


def parse_shipping(obj):
    """(frakt_sek, bara_avhämtning) ur Tradera-item/ItemResponse.

    Sökresultatet (SearchItem) saknar fraktfält; GET /v4/items/{id} har
    shippingOptions med cost = pris köparen betalar. Billigaste
    fraktalternativet väljs; avhämtning (provider 8, kostnad 0) räknas
    inte som gratis frakt. Okänt -> (None, False), aldrig gissat.
    """
    if not isinstance(obj, dict):
        return None, False
    for key in ("shippingCost", "shippingPrice", "freightCost"):
        v = obj.get(key)
        if isinstance(v, (int, float)):
            return int(v), False
    opts = obj.get("shippingOptions")
    if isinstance(opts, list) and opts:
        costs, pickup = [], False
        for o in opts:
            if not isinstance(o, dict) or not isinstance(o.get("cost"), (int, float)):
                continue
            pid = o.get("shippingProviderId", o.get("shippingOptionId"))
            if pid == 8:
                pickup = True
            else:
                costs.append(int(o["cost"]))
        if costs:
            return min(costs), False
        return None, pickup
    if obj.get("acceptsPickup") and "shippingOptions" in obj:
        return None, True
    return None, False


def parse_seller(obj):
    """(säljarnamn, säljar-id) ur Tradera-item.

    Sökresultatet (SearchItem) har sellerAlias/sellerId; ItemResponse
    (GET /v4/items/{id}) har seller={id, alias}. Okänt -> (None, None).
    """
    if not isinstance(obj, dict):
        return None, None
    name = obj.get("sellerAlias")
    sid = obj.get("sellerId")
    seller = obj.get("seller")
    if isinstance(seller, dict):
        name = name or seller.get("alias")
        sid = sid if sid is not None else seller.get("id")
    name = str(name).strip() if name else None
    return name or None, sid


def parse_seller_images(obj):
    """Alla säljarbilder ur Tradera-item, största varianten per bild.

    ItemResponse (GET /v4/items/{id}) har imageLinks (alla bilder) och
    detailedImageLinks [{url, format}] med samma bild i flera format.
    Traderas riktiga format (verifierat mot live-data 2026-12-19,
    Pinsir 9/64): images (störst/skarp), preview, thumbs, minithumb
    — INTE large-fit/medium som antogs först. Utan images/preview/
    minithumb i ranken grupperades varje format som eget foto, så
    samma foto sparades 4 gånger och bläddringen visade suddiga
    preview/thumbs/minithumb efter den skarpa images-bilden.
    Gruppera på bildens identitet
    (sökvägen efter formatsegmentet) och välj största formatet, så
    popupen kan bläddra ALLA bilder skarpt, inte bara thumbnailen.
    Bara https på img.tradera.net; främmande URL:er ur svaret släpps
    aldrig igenom. Sökresultatet saknar oftast fälten -> [] och
    enrich_shipping fyller på från detalj-anropet.
    """
    if not isinstance(obj, dict):
        return []
    rank = {"images": 8, "large-fit": 7, "large": 6, "preview": 5,
            "medium": 4, "250-square": 3, "thumbs": 2, "multithumb": 2,
            "minithumb": 1}
    best, order = {}, []
    def add(url, fmt=None):
        if not isinstance(url, str) or not url.strip():
            return
        u = urllib.parse.urlparse(url.strip())
        if u.hostname != "img.tradera.net" or u.scheme not in ("http", "https"):
            return
        parts = [x for x in u.path.split("/") if x]
        if not parts:
            return
        fmt = (fmt or parts[0]).lower()
        key = "/".join(parts[1:]) if parts[0].lower() in rank and len(parts) > 1 else u.path
        score = rank.get(fmt, 0)
        # Lagra alltid skarpa images-formatet (Robin 2026-12-19:
        # suddig bild i sålda-arkivet). Arkivposter som bara har
        # thumbnailLink (thumbs/minithumb) blev suddiga när de
        # sträcktes över kortbredden; samma foto finns i images/.
        path = u.path
        if parts[0].lower() in rank and len(parts) > 1:
            path = "/images/" + "/".join(parts[1:])
        clean = urllib.parse.urlunparse(
            ("https", u.netloc, path, "", u.query, ""))
        if key not in best:
            order.append(key)
            best[key] = (score, clean)
        elif score > best[key][0]:
            best[key] = (score, clean)
    detailed = obj.get("detailedImageLinks")
    if isinstance(detailed, list):
        for entry in detailed:
            if isinstance(entry, dict):
                add(entry.get("url"), entry.get("format"))
            elif isinstance(entry, str):
                add(entry)
    links = obj.get("imageLinks")
    if isinstance(links, list):
        for url in links:
            add(url)
    if not order:
        add(obj.get("thumbnailLink"))
    return [best[k][1] for k in order][:20]


def parse_feedback_summary(obj, fetched_at=None):
    """Säljaromdöme ur GET /v4/users/{id}/feedback/summary.

    Svaret har lastMonth/lastSixMonth/lastTwelveMonth med
    totalPositive/totalNegative. Vi sparar 12-månaders (och
    senaste månaden) — det är omdömet Robin vill se i annonsen.
    Ogiltigt/okänt -> None, aldrig gissat.
    """
    if not isinstance(obj, dict):
        return None
    def period(key):
        v = obj.get(key)
        if not isinstance(v, dict):
            return None, None
        pos, neg = v.get("totalPositive"), v.get("totalNegative")
        if not (isinstance(pos, int) and isinstance(neg, int)
                and pos >= 0 and neg >= 0):
            return None, None
        return pos, neg
    pos12, neg12 = period("lastTwelveMonth")
    if pos12 is None:
        return None
    pos1, neg1 = period("lastMonth")
    out = {"pos12": pos12, "neg12": neg12}
    if pos1 is not None:
        out["pos1"], out["neg1"] = pos1, neg1
    if fetched_at:
        out["fetchedAt"] = fetched_at
    return out


def previous_seller_feedback():
    """Omdömescache ur förra data/today.json, per sellerId."""
    try:
        prev = json.loads((ROOT / "data/today.json").read_text(encoding="utf-8"))
    except Exception:
        return {}
    out = {}
    for c in prev.get("cards") or []:
        fb = c.get("sellerFeedback")
        if c.get("sellerId") is not None and isinstance(fb, dict) \
                and isinstance(fb.get("pos12"), int):
            out[str(c["sellerId"])] = fb
    return out


def enrich_seller_feedback(cards, app_id, app_key, cap=None, cache=None,
                           fetcher=None, now=None):
    """Säljaromdöme (12 mån) på varje kort, per unik säljare.

    Ett anrop per unik sellerId (GET /v4/users/{id}/feedback/
    summary, 10 000/dygn/metod), tak per körning
    (SELLER_FEEDBACK_MAX_PER_RUN, std 500) prioriterat på flest
    auktioner först. Cache ur förra körningen återanvänds i
    7 dagar så täckningen växer utan omhämtning. 429 avbryter.
    Fel lämnar omdömet okänt (ingen rad i annonsen).
    """
    if cap is None:
        try:
            cap = int(os.environ.get("SELLER_FEEDBACK_MAX_PER_RUN") or 500)
        except ValueError:
            cap = 500
    now = now or datetime.now(TZ)
    cache = dict(previous_seller_feedback() if cache is None else cache)
    by_seller = {}
    for c in cards:
        if c.get("sellerId") is not None:
            by_seller.setdefault(str(c["sellerId"]), []).append(c)
    def fresh(fb):
        try:
            at = datetime.fromisoformat(str(fb.get("fetchedAt")))
        except (ValueError, TypeError):
            return False
        if at.tzinfo is None:
            at = at.replace(tzinfo=TZ)
        return (now - at).days < 7
    todo = []
    for sid, group in by_seller.items():
        fb = cache.get(sid)
        if fb and fresh(fb):
            for c in group:
                c["sellerFeedback"] = fb
        else:
            if fb:  # gammal cache visas tills ny hämtats
                for c in group:
                    c["sellerFeedback"] = fb
            todo.append((sid, group))
    todo.sort(key=lambda kv: (-len(kv[1]),
                              min(c.get("endDate") or "" for c in kv[1])))
    todo = todo[:max(cap, 0)]
    if not todo:
        return 0
    headers = {"X-App-Id": str(app_id).strip(),
               "X-App-Key": str(app_key).strip(),
               "User-Agent": "Mozilla/5.0 (pokescalpergang price comparison)",
               "Accept": "application/json"}
    stamp = now.date().isoformat()
    def fetch_one(sid):
        if fetcher is not None:
            return sid, fetcher(sid)
        req = urllib.request.Request(
            f"{TRADERA}/users/{sid}/feedback/summary", headers=headers)
        with urllib.request.urlopen(req, timeout=20) as r:
            return sid, json.loads(r.read().decode("utf-8"))
    done = errors = 0
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=5)
    try:
        for fut in concurrent.futures.as_completed(
                [pool.submit(fetch_one, sid) for sid, _ in todo]):
            try:
                sid, obj = fut.result()
            except Exception as e:
                errors += 1
                if errors == 1:
                    print(f"VARNING: omdömeshämtning misslyckades: {e}",
                          file=sys.stderr)
                if getattr(e, "code", None) == 429:
                    print("Tradera 429: avbryter omdömeshämtningen, "
                          "resten nästa körning.", file=sys.stderr)
                    pool.shutdown(wait=False, cancel_futures=True)
                    break
                continue
            fb = parse_feedback_summary(obj, stamp)
            if fb:
                for c in by_seller[sid]:
                    c["sellerFeedback"] = fb
                done += 1
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if errors:
        print(f"Omdöme: {errors} hämtningar misslyckades, lämnas okända.",
              file=sys.stderr)
    return done


def seller_key(card):
    """Stabil nyckel för samma säljare: id först, annars namn (case-insens.)."""
    if card.get("sellerId") is not None:
        return f"id:{card['sellerId']}"
    if card.get("seller"):
        return "name:" + card["seller"].strip().lower()
    return None


def apply_seller_counts(cards):
    """Antal auktioner per säljare i dagens lista, på varje kort."""
    counts = collections.Counter(k for k in map(seller_key, cards) if k)
    for c in cards:
        k = seller_key(c)
        c["sellerCount"] = counts[k] if k else None
    return cards


def max_bid(normal_sek, shipping_sek, fee_pct=0.0):
    """Högsta bud för exakt 35 % profit vid försäljning till marknadspris.

    total kostnad = bud + frakt; säljnetto = marknadspris - avgift.
    bud = netto/1,35 - frakt. Okänd frakt (None) räknas som 0 och
    maxbudet märks EXKLUSIVE FRAKT av anroparen. Returnerar heltal
    (kr, avrundat nedåt) eller None om marginalen saknas.
    """
    if not normal_sek:
        return None
    net = normal_sek * (1 - (fee_pct or 0) / 100)
    bid = math.floor(net / 1.35 - (shipping_sek or 0))
    return bid if bid > 0 else None


def apply_max_bid(cards, fee_pct=None):
    """Maxbud bara vid exakt matchning, ograderat, ej flaggat.

    Känd frakt dras av; okänd frakt ger maxbud EXKLUSIVE FRAKT
    (maxBidExclShipping=True). Osäker/förseglat/graderat/lot/
    misstänkt felmatchning får aldrig ett maxbud — jämförelsepriset
    är då inte tillförlitligt nog.
    """
    if fee_pct is None:
        try:
            fee_pct = float(os.environ.get("SELL_FEE_PCT") or 0)
        except ValueError:
            fee_pct = 0.0
    for c in cards:
        cm = c.get("cardmarket") or {}
        eligible = (c.get("kind") == "ungraded" and not c.get("suspect")
                    and cm.get("confidence") == "exact"
                    and not cm.get("priceUncertain")
                    and c.get("normalPriceSek"))
        c["maxBidSek"] = max_bid(c["normalPriceSek"], c.get("shippingSek"),
                                 fee_pct) if eligible else None
        c["maxBidExclShipping"] = bool(
            c["maxBidSek"] and c.get("shippingSek") is None)
    return cards


def build(items, cm=None, rate=11.0, db=None, pricing=None, shipping_map=None):
    by_name, price = (cm[0], cm[1]) if cm else ({}, {})
    cards = []
    for it in items:
        title = it.get("shortDescription") or it.get("title") or ""
        kind, grade = classify(it)
        bid_count = it.get("bidCount")
        if bid_count is None:
            bid_count = it.get("totalBids")
        # Sista/nuvarande bud är högsta lagda bud — aldrig nextBid
        # (nästa budsteg, en increment över sista budet) eller
        # köp-nu-priset när bud finns (Robin 2026-12-19: sista bud
        # stämde ej). Utan bud är nextBid/utropspriset priset att
        # slå, och används bara då för diff/sortering.
        current = None
        for f in ("maxBid", "currentBid", "winningBid", "soldPrice",
                  "finalPrice"):
            if it.get(f) is not None:
                current = it[f]
                break
        if current is None and not bid_count:
            current = it.get("nextBid") or it.get("openingBid") \
                or it.get("buyItNowPrice")
        category = classify_category(title)
        match = None
        if cm and kind != "lot" and category not in NON_SINGLE_CATEGORIES:
            # Promo/nummer/set först (exakt kort). Namn-fallback bara om den
            # är entydig — en median av hundratals varianter är inget pris.
            match = match_by_number(title, cm, db)
            if not match:
                fallback = match_cardmarket(title, by_name, price)
                if fallback:
                    # Namnbaserad identifikation kan inte styrka set/tryck.
                    match = {**fallback, "confidence": "uncertain",
                             "trendEur": None, "avg30Eur": None,
                             "reason": "Kortnummer och tryck ej verifierade"}
        normal_sek = diff_pct = None
        suspect = None
        # Jämförelsepris/% bara vid exakt matchning av ograderat kort.
        # Graderat/förseglat/osäkert: Cardmarket visas som referens utan diff.
        if kind == "ungraded" and match and match.get("confidence") == "exact" \
                and (match.get("avg30Eur") or match.get("trendEur")):
            eur, price_uncertain = price_basis_eur(
                match.get("trendEur"), match.get("avg30Eur"))
            if price_uncertain:
                match["priceUncertain"] = True
            normal_sek = round(eur * rate) if eur else None
            if current and normal_sek:
                diff_pct = round((current - normal_sek) / normal_sek * 100)
            suspect = sanity_check(current, normal_sek, bid_count,
                                   it.get("endDate"))
            if suspect:
                # Omförsök med starkare identifiering (promo/nummer) om
                # matchningen kom från namn; annars flagga och dölj diff.
                rematch = match_by_number(title, cm, db) if cm else None
                if rematch and rematch.get("confidence") == "exact" and \
                        rematch.get("idProduct") != match.get("idProduct") and \
                        (rematch.get("avg30Eur") or rematch.get("trendEur")):
                    match = rematch
                    eur, price_uncertain = price_basis_eur(
                        match.get("trendEur"), match.get("avg30Eur"))
                    if price_uncertain:
                        match["priceUncertain"] = True
                    normal_sek = round(eur * rate) if eur else None
                    diff_pct = round((current - normal_sek) / normal_sek * 100) \
                        if current and normal_sek else None
                    suspect = sanity_check(current, normal_sek,
                                           it.get("bidCount"), it.get("endDate"))
                if suspect:
                    suspect = classic_suspect(
                        title, match, current, normal_sek) or suspect
                    normal_sek = diff_pct = None
        shipping_sek, pickup_only = parse_shipping(it)
        seller, seller_id = parse_seller(it)
        cached = (shipping_map or {}).get(it.get("id")) or {}
        if shipping_sek is None and not pickup_only:
            shipping_sek = cached.get("shippingSek")
            pickup_only = bool(cached.get("pickupOnly"))
        seller = seller or cached.get("seller")
        seller_id = seller_id if seller_id is not None else cached.get("sellerId")
        # Sökresultatet ger oftast bara thumbnailen; detalj-cachens
        # bilder (rensade från formatdubbletter) vinner när de är fler.
        parsed_images = parse_seller_images(it)
        cached_images = parse_seller_images(
            {"imageLinks": cached.get("sellerImages") or []})
        seller_images = (cached_images if len(cached_images) > len(parsed_images)
                         else parsed_images)
        img, img_fallback, img_standard = (
            card_images(title, db)
            if kind != "lot" and category not in NON_SINGLE_CATEGORIES
            else (None, None, False))
        cards.append({
            "id": it.get("id"), "title": title,
            "thumbnail": it.get("thumbnailLink"),
            # Skarp kortbild för identifierade kort; thumbnail = fallback.
            # Vintage: unlimited-standardtryck, aldrig 1st edition-bild.
            "cardImage": img, "cardImageFallback": img_fallback,
            "cardImageStandard": img_standard,
            "variantNote": variant_note(title),
            "url": https_url(it.get("itemUrl")) or f"https://www.tradera.com/item/{it.get('id')}",
            "currentPriceSek": current, "bidCount": bid_count,
            "buyItNowSek": it.get("buyItNowPrice"),
            "endDate": it.get("endDate"), "kind": kind, "grade": grade,
            "category": category,
            "cardmarket": match, "normalPriceSek": normal_sek,
            "diffPct": diff_pct,
            # Frakt synlig per auktion; None = okänd (visas ärligt så).
            "shippingSek": shipping_sek, "pickupOnly": pickup_only,
            "shippingChecked": bool(cached.get("shippingChecked")),
            # Alla säljarbilder till foto-popupen (bläddra fram/bak).
            "sellerImages": seller_images,
            "imagesChecked": bool(cached.get("imagesChecked")),
            # Säljare för filter/gruppering "samma säljare" (samfrakt!).
            "seller": seller, "sellerId": seller_id, "sellerCount": None,
            "sellerFeedback": None,
            "maxBidSek": None, "maxBidExclShipping": False,
            "suspect": suspect,
            "_categoryId": it.get("categoryId"),
            "priceChartingUrl": pricecharting_url(title, db),
        })
    # Korskontroll mot Traderas sålda priser för flaggade kort (cappat:
    # pricing/suggestion har 10 anrop/min och 500/dygn).
    if pricing:
        flagged = [c for c in cards if c["suspect"]]
        for c in flagged[:8]:
            sug = pricing(c["title"], c.get("_categoryId"))
            if sug:
                c["traderaSuggestion"] = sug
                # Stödjer Tradera-medianen Cardmarket-priset är budet bara
                # högt/lågt på riktigt — avflagga och visa diff igen.
                cm = c["cardmarket"] or {}
                eur, _ = price_basis_eur(cm.get("trendEur"), cm.get("avg30Eur"))
                if eur and sug.get("suggested") and \
                        1 / 3 < sug["suggested"] / (eur * rate) < 3:
                    c["normalPriceSek"] = round(eur * rate)
                    if c["currentPriceSek"]:
                        c["diffPct"] = round((c["currentPriceSek"]
                                              - c["normalPriceSek"])
                                             / c["normalPriceSek"] * 100)
                    c["suspect"] = None
    apply_max_bid(cards)
    apply_seller_counts(cards)
    for c in cards:
        c.pop("_categoryId", None)
    # Största underpris först; utan jämförelse sist, då på sluttid.
    cards.sort(key=lambda c: (c["diffPct"] is None, c["diffPct"] or 0, c["endDate"] or ""))
    return cards


def previous_shipping():
    """Fraktcache ur förra data/today.json (workflowen committar den).

    Sökningen saknar frakt; varje annons kräver GET /v4/items/{id}.
    Med cache + tak per körning hålls API-gränsen (10 000/dygn/metod)
    och täckningen växer under dagen i stället för att hämtas om.
    """
    try:
        prev = json.loads((ROOT / "data/today.json").read_text(encoding="utf-8"))
    except Exception:
        return {}
    out = {}
    for c in prev.get("cards") or []:
        if c.get("id") is not None and (c.get("shippingSek") is not None
                                        or c.get("pickupOnly")
                                        or c.get("shippingChecked")
                                        or c.get("seller")
                                        or c.get("sellerImages")
                                        or c.get("imagesChecked")):
            out[c["id"]] = {"shippingSek": c.get("shippingSek"),
                            "pickupOnly": bool(c.get("pickupOnly")),
                            "shippingChecked": bool(c.get("shippingChecked")),
                            "seller": c.get("seller"),
                            "sellerId": c.get("sellerId"),
                            "sellerImages": c.get("sellerImages") or [],
                            "imagesChecked": bool(c.get("imagesChecked"))}
    return out


def shipping_priority(card):
    """Fraktprioritet = ordningen användaren ser på sidan.

    Sidan sorterar som standard på störst underpris (diffPct) bland
    exakt matchade. Tidigare prioriterades bara sluttid, så toppkort
    med sen sluttid (Mightyena 12/107, 3:a i listan, slutar 20:58)
    hamnade på plats ~465 och nåddes aldrig av taket.
    """
    exact = bool(card.get("normalPriceSek")
                 and card.get("kind") == "ungraded"
                 and not card.get("suspect"))
    if exact and card.get("diffPct") is not None:
        return (0, card["diffPct"], card.get("endDate") or "")
    if exact:
        return (1, 0, card.get("endDate") or "")
    return (2, 0, card.get("endDate") or "")


def shipping_todo(cards, cap):
    """Auktioner att hämta frakt för, viktigast först, upp till taket.

    Redan kontrollerade (shippingChecked, även om frakten förblev
    okänd) hämtas inte om — cachen i data/today.json ackumulerar
    täckning mellan körningar i stället för att bränna taket på
    samma annonser.
    """
    # Samma detalj-anrop ger frakt OCH alla säljarbilder: hämta kort
    # som saknar frakt (okontrollerade) eller ännu inte fått bilderna
    # kontrollerade, så popupen kan bläddra alla foton. imagesChecked
    # stoppar omhämtning av annonser med bara en bild.
    todo = [c for c in cards if c.get("id") is not None and (
            (c.get("shippingSek") is None and not c.get("pickupOnly")
             and not c.get("shippingChecked"))
            or not c.get("imagesChecked"))]
    todo.sort(key=shipping_priority)
    return todo[:max(cap, 0)]


def enrich_shipping(cards, app_id, app_key, cap=None):
    """Hämtar frakt för auktioner som saknar den, viktigast först.

    Prioritet: exakt matchade i sidans standardordning (störst
    underpris först, sedan sluttid), därefter övriga på sluttid.
    Tak per körning (SHIPPING_MAX_PER_RUN, std 1200). Robin
    2026-12-19: bläddringen ska visa ALLA bilder, men med tak 180
    och bara några landade körningar per dygn (GitHub-schemat
    tappas/försenas) hade nästan alla av ~7 200 annonser bara
    huvudfotot i datan. 1200/körning i visningsordning + cache
    fyller gallerierna på några körningar; API-gränsen är
    10 000/dygn/metod och vid 429 avbryts hämtningen direkt
    (resten provas nästa körning) i stället för att hamra vidare.
    Fel lämnar frakten
    okänd och markeras inte som kontrollerad, så den provas igen.
    """
    if cap is None:
        try:
            cap = int(os.environ.get("SHIPPING_MAX_PER_RUN") or 1200)
        except ValueError:
            cap = 1200
    todo = shipping_todo(cards, cap)
    if not todo:
        return 0
    headers = {"X-App-Id": str(app_id).strip(),
               "X-App-Key": str(app_key).strip(),
               "User-Agent": "Mozilla/5.0 (pokescalpergang price comparison)",
               "Accept": "application/json"}

    def fetch_one(card):
        req = urllib.request.Request(f"{TRADERA}/items/{card['id']}",
                                     headers=headers)
        with urllib.request.urlopen(req, timeout=20) as r:
            obj = json.loads(r.read().decode("utf-8"))
            return (card, parse_shipping(obj), parse_seller(obj),
                    parse_seller_images(obj))

    done = errors = 0
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=5)
    try:
        for fut in concurrent.futures.as_completed(
                [pool.submit(fetch_one, c) for c in todo]):
            try:
                (card, (shipping_sek, pickup_only), (seller, seller_id),
                 images) = fut.result()
            except Exception as e:
                errors += 1
                if errors == 1:
                    print(f"VARNING: frakthämtning misslyckades: {e}",
                          file=sys.stderr)
                if getattr(e, "code", None) == 429:
                    print("Tradera 429: avbryter detaljhämtningen, "
                          "resten nästa körning.", file=sys.stderr)
                    pool.shutdown(wait=False, cancel_futures=True)
                    break
                continue
            # Saknas frakt i detaljen behålls cachad känd frakt —
            # annars blev maxbudet EXKLUSIVE FRAKT trots känd frakt.
            if shipping_sek is not None or card.get("shippingSek") is None:
                card["shippingSek"] = shipping_sek
            card["pickupOnly"] = pickup_only
            card["shippingChecked"] = True
            if images:
                card["sellerImages"] = images
            card["imagesChecked"] = True
            if seller and not card.get("seller"):
                card["seller"] = seller
            if seller_id is not None and card.get("sellerId") is None:
                card["sellerId"] = seller_id
            done += 1
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if errors:
        print(f"Frakt: {errors} hämtningar misslyckades, lämnas okända.",
              file=sys.stderr)
    apply_max_bid(cards)
    apply_seller_counts(cards)
    return done


def merge_final_prices(prev, sold_items, now=None):
    """Slutpriser per annons-id ur pricing/sold-items, med cache.

    prev: förra körningens {id: {soldPriceSek, bidCount, endDate}}.
    Nya sålda skrivs över, poster äldre än 14 dagar rensas. Klienten
    matchar märkta avslutade kort mot id och visar annars ärligt
    "sista hämtade bud före avslut".
    """
    now = now or datetime.now(TZ)
    out = dict(prev or {})
    for it in sold_items or []:
        if it.get("itemId") is None or it.get("soldPrice") is None:
            continue
        out[str(it["itemId"])] = {
            "soldPriceSek": it["soldPrice"],
            "bidCount": it.get("bidCount"),
            "endDate": it.get("endDate"),
        }
    cutoff = now - timedelta(days=14)
    return {k: v for k, v in out.items()
            if (parse_dt((v or {}).get("endDate")) or now) >= cutoff}


# --- Sålda-arkiv (Robin 2026-12-19: alla sålda sparas med faktiskt
# slutpris, ingen kalender) -------------------------------------------
# Varje avslutad auktion vi sett sparas kompakt i data/sold-YYYY-MM.json
# (månadsfiler, laddas bara i Avslutade-fliken) med all annonsdata vi
# har: titel/länk/bild/säljare/frakt/kind/Cardmarket-matchning/värde/
# maxbud/sista bud. Slutpriset (pricing/sold-items) fylls i och
# uppdateras vid senare körningar tills det finns — posten står som
# väntande (finalPriceSek saknas) tills dess. Sålda med slutpris
# rensas aldrig. Poster utan slutpris efter 14 dagar antas osålda
# och rensas (annars växer arkivet med osålda). Äldre sålda som vi
# bara har slutpris för (finalPrices-cachen) seedas som minimala
# poster märkta finalPriceOnly — titel/matchning går inte att
# återskapa för dem. Workflowen committar bara today/manual_index
# och connectorn saknar workflow-behörighet, så i GitHub Actions
# committar fetch.py själv arkivfilerna (se commit_sold_archive);
# läggs data/sold*.json till i workflowens git add kan det tas bort.
SOLD_PENDING_DAYS = 14
_SOLD_FIELDS = ("id", "title", "url", "thumbnail", "seller", "sellerId",
                "sellerFeedback",
                "endDate", "kind", "grade", "category", "variantNote",
                "shippingSek",
                "pickupOnly", "buyItNowSek", "currentPriceSek", "bidCount",
                "normalPriceSek", "maxBidSek", "maxBidExclShipping",
                "diffPct", "suspect", "finalPriceSek", "finalBidCount",
                "finalPriceOnly", "finalVerified", "finalFlag", "sellerImages",
                "enrichChecked", "enrichFailed", "lastKnownBidSek",
                "lastKnownBidCount")
_SOLD_CM_FIELDS = ("name", "setName", "setId", "cardNumber", "idProduct",
                   "confidence", "method", "trendEur", "avg30Eur",
                   "candidates", "productMatch", "finish")


def _drop_empty(rec):
    return {k: v for k, v in rec.items() if v is not None and v is not False}


def sold_record(card):
    """Kompakt arkivpost ur ett kort (null/false tappas för storlek)."""
    rec = _drop_empty({k: card.get(k) for k in _SOLD_FIELDS})
    # Skarp bild i arkivet: säljarbilden (images-format) vinner över
    # sökresultatets suddiga thumbnail; ensam thumbnail uppgraderas
    # till images-formatet av parse_seller_images.
    imgs = parse_seller_images({"imageLinks": rec.get("sellerImages") or []})
    if imgs:
        rec["sellerImages"] = imgs
        rec["thumbnail"] = imgs[0]
    elif rec.get("thumbnail"):
        sharp = parse_seller_images({"thumbnailLink": rec["thumbnail"]})
        if sharp:
            rec["thumbnail"] = sharp[0]
    cm = card.get("cardmarket") or {}
    if cm:
        rec["cardmarket"] = _drop_empty({k: cm.get(k) for k in _SOLD_CM_FIELDS})
    return rec



def verify_final_price(rec):
    """Verifiera slutpris + kortidentitet innan det räknas i
    per-kort-statistik (Robin: slutpris måste vara rätt, ibland fel).
    Returnerar (verified, flag). Priset i sig kommer från Traderas
    sold-items, men fel uppstår när: slutpriset ligger under sista
    kända budet (omöjligt utan återtaget bud), budantalet krympt,
    matchningen är osäker/misstänkt (fel kort), kortet är
    graderat/förseglat/lot (annan prisnivå) eller priset avviker
    kraftigt mot värdet (variant/skick/felmatchning). Flaggade
    poster sparas och visas med varning men räknas aldrig i snitt."""
    final = rec.get("finalPriceSek")
    if final is None:
        return False, None  # väntande, inte fel
    if not isinstance(final, (int, float)) or final <= 0:
        return False, "slutpris saknas/är 0"
    if rec.get("finalPriceOnly"):
        return False, "bara slutpris sparat — kortet okänt"
    # currentPriceSek synkas till slutpriset i merge (sista bud =
    # slutpris); jämförelsen mot snapshoten före avslut görs mot
    # lastKnownBidSek så flaggan inte försvinner av synken.
    last_bid = rec.get("lastKnownBidSek")
    if last_bid is None and rec.get("currentPriceSek") != final:
        last_bid = rec.get("currentPriceSek")
    if last_bid is not None and final < last_bid:
        return False, "slutpris under sista kända bud — kontrollera"
    known_bids = rec.get("lastKnownBidCount")
    if known_bids is None and rec.get("bidCount") != rec.get("finalBidCount"):
        known_bids = rec.get("bidCount")
    if (rec.get("finalBidCount") is not None and known_bids is not None
            and rec["finalBidCount"] < known_bids):
        return False, "budantalet krympte — kontrollera"
    if rec.get("suspect"):
        return False, "misstänkt felmatchning — kortet osäkert"
    if rec.get("kind") not in (None, "ungraded"):
        return False, f"{rec.get('kind')} — annan prisnivå än löst kort"
    cm = rec.get("cardmarket") or {}
    if cm.get("confidence") != "exact" or not cm.get("idProduct"):
        return False, "osäker matchning — kortet osäkert"
    value = rec.get("normalPriceSek")
    if value and value >= 100 and (final > 5 * value or final < 0.05 * value):
        return False, "avviker kraftigt mot värdet — kontrollera variant/skick"
    return True, None

def merge_sold_archive(prev_records, ended_cards, final_prices, now=None):
    """Slå ihop arkiv + nyss avslutade + slutpriser. Slutpriset vinner
    alltid (faktiskt sålt pris), full annonsdata vinner över minimal
    seed-post, väntande utan slutpris >14 dagar rensas som osålda."""
    now = now or datetime.now(TZ)
    by_id = {}
    for rec in prev_records or []:
        if rec and rec.get("id") is not None:
            by_id[str(rec["id"])] = dict(rec)
    for card in ended_cards or []:
        # Bara sålda med bud i arkivet (Robin 2026-12-19): annonser
        # utan bud (osålda/köp-nu utan budgivning) sparas inte.
        if not card or card.get("id") is None or not (
                card.get("bidCount") or card.get("finalBidCount")):
            continue
        key = str(card["id"])
        old = by_id.get(key) or {}
        rec = sold_record(card)
        # Bevara fält den nya posten saknar (bilder/berikning/
        # lastKnown*) — wholesale-överskrivning tappade dem.
        for f, v in old.items():
            if rec.get(f) is None and v is not None:
                rec[f] = v
        if rec.get("finalPriceSek") == 0:
            rec["finalPriceSek"] = None  # 0 är inget slutpris, väntande
        if rec.get("title"):
            rec.pop("finalPriceOnly", None)
        by_id[key] = rec
    for key, f in (final_prices or {}).items():
        if not f or f.get("soldPriceSek") is None or not f.get("bidCount"):
            continue  # bara sålda med bud
        rec = by_id.get(str(key))
        if rec is None:
            rec = {"id": int(key) if str(key).isdigit() else key,
                   "url": f"https://www.tradera.com/item/{key}",
                   "endDate": f.get("endDate"), "finalPriceOnly": True}
            by_id[str(key)] = rec
        rec["finalPriceSek"] = f["soldPriceSek"]
        if f.get("bidCount") is not None:
            rec["finalBidCount"] = f["bidCount"]
        if not rec.get("endDate") and f.get("endDate"):
            rec["endDate"] = f["endDate"]
    for rec in by_id.values():
        if rec.get("finalPriceSek") == 0:
            rec["finalPriceSek"] = None
        if rec.get("finalPriceSek") is not None:
            # Sista bud ÄR slutpriset (vinnande bud exkl. frakt).
            # Snapshoten före avslut (currentPriceSek/bidCount från
            # sista hämtningen, kan vara timmar gammal) sparas som
            # lastKnown* för verifieringen, men visas aldrig som
            # sista bud — det var felet Robin såg 2026-12-19.
            if rec.get("lastKnownBidSek") is None and \
                    rec.get("currentPriceSek") is not None and \
                    rec["currentPriceSek"] != rec["finalPriceSek"]:
                rec["lastKnownBidSek"] = rec["currentPriceSek"]
            if rec.get("lastKnownBidCount") is None and \
                    rec.get("bidCount") is not None and \
                    rec["bidCount"] != rec.get("finalBidCount"):
                rec["lastKnownBidCount"] = rec["bidCount"]
            rec["currentPriceSek"] = rec["finalPriceSek"]
            if rec.get("finalBidCount") is not None:
                rec["bidCount"] = rec["finalBidCount"]
            if rec.get("normalPriceSek"):
                rec["diffPct"] = round(
                    (rec["finalPriceSek"] - rec["normalPriceSek"])
                    / rec["normalPriceSek"] * 100)
        verified, flag = verify_final_price(rec)
        rec["finalVerified"] = verified or None
        rec["finalFlag"] = flag
    cutoff = now - timedelta(days=SOLD_PENDING_DAYS)
    out = []
    for rec in by_id.values():
        if not (rec.get("finalBidCount") or rec.get("bidCount")):
            continue  # bara sålda med bud — rensa även gamla poster
        if rec.get("finalPriceOnly") and rec.get("enrichFailed"):
            continue  # gick ej att berika (annonsen borta) — rensa minimal
        if rec.get("finalPriceSek") is None:
            end = parse_dt(rec.get("endDate"))
            if end is not None and end < cutoff:
                continue  # aldrig såld (inget slutpris) — rensa
        out.append(_drop_empty(rec))
    out.sort(key=lambda r: r.get("endDate") or "", reverse=True)
    return out


def fill_pending_finals(records, app_id, app_key, cap=None,
                        fetch_item=None, now=None):
    """Fyll slutpris för väntande arkivposter direkt från Traderas
    detalj-API. pricing/sold-items söker bara "pokemon" — titlar
    utan ordet (t.ex. "Pikachu 6/12") får aldrig slutpris där och
    kortet visade då sista hämtade bud före avslut som "Sista bud",
    vilket inte stämde (Robin 2026-12-19). Detaljen för en avslutad
    annons ger vinnande bud (maxBid m.fl.) + budantal; nextBid och
    köp-nu används aldrig som slutpris. Nyast först, tak per
    körning, 429 avbryter direkt."""
    now = now or datetime.now(TZ)
    if cap is None:
        try:
            cap = int(os.environ.get("SOLD_FINAL_MAX_PER_RUN") or 400)
        except ValueError:
            cap = 400
    todo = [r for r in records
            if r.get("finalPriceSek") is None and r.get("title")
            and (r.get("bidCount") or r.get("finalBidCount"))
            and (parse_dt(r.get("endDate")) or now) <= now]
    todo.sort(key=lambda r: r.get("endDate") or "", reverse=True)
    todo = todo[:max(cap, 0)]
    if not todo:
        return 0
    headers = {"X-App-Id": str(app_id).strip(),
               "X-App-Key": str(app_key).strip(),
               "User-Agent": "Mozilla/5.0 (pokescalpergang price comparison)",
               "Accept": "application/json"}
    def default_fetch(rec):
        req = urllib.request.Request(f"{TRADERA}/items/{rec['id']}",
                                     headers=headers)
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    fetch_item = fetch_item or default_fetch
    done = 0
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=5)
    try:
        futs = {pool.submit(fetch_item, r): r for r in todo}
        for fut in concurrent.futures.as_completed(futs):
            rec = futs[fut]
            try:
                obj = fut.result()
            except Exception as e:
                if getattr(e, "code", None) == 429:
                    print("Tradera 429: avbryter slutpris-fyllningen, "
                          "resten nästa körning.", file=sys.stderr)
                    pool.shutdown(wait=False, cancel_futures=True)
                    break
                continue
            if not isinstance(obj, dict):
                continue
            bids = obj.get("totalBids")
            if bids is None:
                bids = obj.get("bidCount")
            price = None
            for f in ("soldPrice", "finalPrice", "winningBid",
                      "maxBid", "currentBid"):
                if obj.get(f) is not None:
                    price = obj[f]
                    break
            end = parse_dt(obj.get("endDate") or rec.get("endDate"))
            ended = obj.get("isEnded") is True or (end and end <= now)
            if not ended or not bids or not price:
                continue
            rec["finalPriceSek"] = price
            rec["finalBidCount"] = bids
            done += 1
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return done


def enrich_sold_records(records, app_id, app_key, cm=None, rate=11.0,
                        db=None, cap=None, fetch_item=None):
    """Berika äldre minimala sålda-poster (bara slutpris, ingen
    titel/bild — Robin 2026-12-19) från Traderas detalj-API:
    GET /v4/items/{id} ger titel/bilder/säljare/frakt även för
    avslutade annonser. Nyast först, tak per körning
    (SOLD_ENRICH_MAX_PER_RUN, std 800) så 3 348 minimala fylls på
    några körningar inom API-gränsen 10 000/dygn. Annons borta
    (404/410) markeras enrichFailed och rensas i merge; 429 avbryter
    direkt; andra fel provas nästa körning. Slutpriset rörs aldrig."""
    if cap is None:
        try:
            cap = int(os.environ.get("SOLD_ENRICH_MAX_PER_RUN") or 800)
        except ValueError:
            cap = 800
    todo = [r for r in records
            if (r.get("finalPriceOnly") or not r.get("title"))
            and not r.get("enrichChecked")]
    todo.sort(key=lambda r: r.get("endDate") or "", reverse=True)
    todo = todo[:max(cap, 0)]
    if not todo:
        return 0, 0
    headers = {"X-App-Id": str(app_id).strip(),
               "X-App-Key": str(app_key).strip(),
               "User-Agent": "Mozilla/5.0 (pokescalpergang price comparison)",
               "Accept": "application/json"}
    def default_fetch(rec):
        req = urllib.request.Request(f"{TRADERA}/items/{rec['id']}",
                                     headers=headers)
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    fetch_item = fetch_item or default_fetch
    done = failed = 0
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=5)
    try:
        futs = {pool.submit(fetch_item, r): r for r in todo}
        for fut in concurrent.futures.as_completed(futs):
            rec = futs[fut]
            try:
                obj = fut.result()
            except Exception as e:
                code = getattr(e, "code", None)
                if code in (404, 410):
                    rec["enrichChecked"] = True
                    rec["enrichFailed"] = True
                    failed += 1
                elif code == 429:
                    print("Tradera 429: avbryter sålda-berikningen, "
                          "resten nästa körning.", file=sys.stderr)
                    pool.shutdown(wait=False, cancel_futures=True)
                    break
                continue
            if not isinstance(obj, dict):
                continue
            item = dict(obj)
            item.setdefault("id", rec.get("id"))
            if not (item.get("shortDescription") or item.get("title")):
                item["title"] = item.get("description") or ""
            if item.get("maxBid") is None:
                item["maxBid"] = rec.get("finalPriceSek")
            if item.get("bidCount") is None:
                item["bidCount"] = rec.get("finalBidCount")
            if not item.get("endDate"):
                item["endDate"] = rec.get("endDate")
            cards = build([item], cm, rate, db)
            if not cards or not cards[0].get("title"):
                rec["enrichChecked"] = True
                rec["enrichFailed"] = True
                failed += 1
                continue
            card = cards[0]
            keep = {k: rec.get(k) for k in
                    ("finalPriceSek", "finalBidCount", "endDate", "url")}
            rec.update(sold_record(card))
            for k, v in keep.items():
                if v is not None:
                    rec[k] = v
            if rec.get("sellerImages"):
                # Skarpaste säljarbilden, aldrig suddig thumbnail.
                rec["thumbnail"] = rec["sellerImages"][0]
            rec.pop("finalPriceOnly", None)
            rec["enrichChecked"] = True
            rec.pop("enrichFailed", None)
            verified, flag = verify_final_price(rec)
            rec["finalVerified"] = verified or None
            rec["finalFlag"] = flag
            done += 1
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return done, failed


def previous_sold_records(root=ROOT):
    """Alla arkivposter ur data/sold-YYYY-MM.json (månadsfiler)."""
    records = []
    for path in sorted((root / "data").glob("sold-*.json")):
        # Korrupt månadsfil får ALDRIG sväljas tyst: write_sold_archive
        # raderade då månaden permanent. Hellre avbryta körningen.
        try:
            records += json.loads(path.read_text(encoding="utf-8")).get("cards") or []
        except Exception as e:
            raise RuntimeError(f"Sålda-arkivet {path.name} oläsbart: {e}") from e
    return records


def previous_cards(root=ROOT):
    try:
        return json.loads((root / "data/today.json").read_text(
            encoding="utf-8")).get("cards") or []
    except Exception:
        return []


def atomic_write_text(path, text):
    """Skriv via tmp+replace så krasch mitt i inte trunkerar filen."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def write_sold_archive(records, now=None, root=ROOT):
    """Skriv månadsfiler + index (data/sold.json). Månadsfilerna har
    ingen tidsstämpel, så oförändrade månader ger ingen git-diff."""
    now = now or datetime.now(TZ)
    months = {}
    for rec in records:
        month = str(rec.get("endDate") or "")[:7]
        if not re.fullmatch(r"\d{4}-\d{2}", month):
            month = now.strftime("%Y-%m")
        months.setdefault(month, []).append(rec)
    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    index_months = []
    for month in sorted(months, reverse=True):
        cards = months[month]
        with_final = sum(1 for r in cards if r.get("finalPriceSek") is not None)
        atomic_write_text(data_dir / f"sold-{month}.json", json.dumps(
            {"month": month, "count": len(cards),
             "withFinalPrice": with_final, "cards": cards},
            ensure_ascii=False, separators=(",", ":")))
        index_months.append({"month": month, "file": f"data/sold-{month}.json",
                             "count": len(cards), "withFinalPrice": with_final})
    # Radera aldrig månadsfiler här: en månad som saknas i records
    # kan vara korrupt/oläst, och arkivet ska aldrig försvinna.
    # Tomma månader städas manuellt om det någonsin behövs.
    total_final = sum(m["withFinalPrice"] for m in index_months)
    minimal = sum(1 for r in records
                  if r.get("finalPriceOnly") or not r.get("title"))
    index = {"generatedAt": now.isoformat(timespec="seconds"),
             "total": len(records), "visible": len(records) - minimal,
             "minimal": minimal, "withFinalPrice": total_final,
             "pending": len(records) - total_final, "months": index_months}
    atomic_write_text(data_dir / "sold.json",
                      json.dumps(index, ensure_ascii=False, indent=1))
    return index


def commit_sold_archive(root=ROOT):
    """Committa ALL data i GitHub Actions i en enda push.

    Workflowens git add tar bara today/manual_index och dess
    `git push` saknar pull --rebase (connectorn kan inte ändra
    workflowen). När arkivet pushades separat härifrån flyttades
    remote, så workflowens efterföljande push av today.json
    avvisades som non-fast-forward — Tradera-datan landade aldrig
    (utrett 2026-12-19: bara Vinted-omprisning syntes). Därför
    committas today + manual_index + sålda-arkiv ihop här, med
    pull --rebase före push om main hunnit röra sig (kodpush
    under körningen); workflowens steg blir då en no-op.
    Misslyckad push loggas — nästa körning bygger om och försöker
    igen."""
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return False
    def git(*args):
        return subprocess.run(["git", *args], cwd=root,
                              capture_output=True, text=True, timeout=120)
    try:
        git("config", "user.name", "github-actions[bot]")
        git("config", "user.email",
            "41898282+github-actions[bot]@users.noreply.github.com")
        git("add", "data/today.json", "data/manual_index.json",
            "data/sold.json", "data/sold-*.json")
        if git("diff", "--cached", "--quiet").returncode == 0:
            return False
        if git("commit", "-m",
               "Data: auktioner som slutar idag + sålda-arkiv").returncode:
            raise RuntimeError("git commit misslyckades")
        push = git("push")
        if push.returncode:
            # Main rörde sig under körningen: rebase och prova igen.
            if git("pull", "--rebase").returncode:
                git("rebase", "--abort")
                raise RuntimeError(push.stderr.strip()[-300:])
            push = git("push")
            if push.returncode:
                raise RuntimeError(push.stderr.strip()[-300:])
        print("Data committad (today + manual_index + sålda-arkiv).")
        return True
    except Exception as e:
        print(f"VARNING: kunde inte committa data: {e}",
              file=sys.stderr)
        return False


def previous_final_prices():
    """Slutpriscache + förra genereringstid ur data/today.json."""
    try:
        prev = json.loads((ROOT / "data/today.json").read_text(encoding="utf-8"))
    except Exception:
        return {}, None
    return prev.get("finalPrices") or {}, parse_dt(prev.get("generatedAt"))


def previous_bid_history():
    """Budhistorik per annons-id ur förra data/today.json."""
    try:
        prev = json.loads((ROOT / "data/today.json").read_text(encoding="utf-8"))
    except Exception:
        return {}
    out = {}
    for c in prev.get("cards") or []:
        if c.get("id") is not None and c.get("bidHistory"):
            out[c["id"]] = c["bidHistory"]
    return out


def attach_bid_history(cards, prev_history, now=None):
    """Lägg till en punkt per körning när bud/pris ändrats (eller
    minst varannan timme), så intressanta kort visar om budet rör
    sig eller står still. Max 48 punkter per annons."""
    now = now or datetime.now(TZ)
    stamp = now.isoformat(timespec="seconds")
    for c in cards:
        hist = list(prev_history.get(c.get("id")) or [])
        point = {"t": stamp, "priceSek": c.get("currentPriceSek"),
                 "bidCount": c.get("bidCount")}
        last = hist[-1] if hist else None
        changed = not last or last.get("priceSek") != point["priceSek"] \
            or last.get("bidCount") != point["bidCount"]
        stale = False
        if last and not changed:
            last_t = parse_dt(last.get("t"))
            stale = last_t is None or (now - last_t).total_seconds() >= 2 * 3600
        if changed or stale:
            hist.append(point)
        c["bidHistory"] = hist[-48:]
    return cards


def fetch_final_prices(app_id, app_key):
    """Slutpriser för sålda Pokémon-auktioner via pricing/sold-items.

    Endpointen ger itemId + soldPrice (slutpris exkl. frakt) för sålda
    annonser vars titel matchar sökordet — samma "pokemon" som
    huvudsökningen, så ~97 % av titlarna täcks. Första körningen
    hämtar 2 dygn bakåt; sedan bara sedan förra körningen (med 1 h
    överlapp), så det normalt är 1 anrop/körning (gräns 1 000/dygn,
    30/min). Fel lämnar cachen orörd och loggas.
    """
    prev, prev_at = previous_final_prices()
    now = datetime.now(TZ)
    if prev and prev_at:
        # Missade körningar (GitHub-schemat tappas timmar/dygn) ska
        # inte tappa slutpriser: backfilla upp till 14 dagar, samma
        # fönster som arkivets väntande poster lever.
        sold_from = max(now - timedelta(days=SOLD_PENDING_DAYS),
                        prev_at - timedelta(hours=1))
    else:
        sold_from = now - timedelta(days=SOLD_PENDING_DAYS)
    headers = {"X-App-Id": str(app_id).strip(), "X-App-Key": str(app_key).strip()}
    sold, cursor, pages = [], None, 0
    try:
        while pages < 40:
            q = {"query": "pokemon", "soldFrom": sold_from.isoformat(timespec="seconds")}
            if cursor:
                q["cursor"] = cursor
            res = http_json(f"{TRADERA}/pricing/sold-items?"
                            + urllib.parse.urlencode(q), headers)
            sold += res.get("items") or []
            cursor = res.get("nextCursor")
            pages += 1
            if not cursor:
                break
    except Exception as e:
        print(f"VARNING: pricing/sold-items misslyckades: {e}", file=sys.stderr)
        # Behåll redan hämtade sidor i stället för att tappa dem.
        return merge_final_prices(prev, sold, now)
    out = merge_final_prices(prev, sold, now)
    print(f"Slutpriser: {len(sold)} sålda hämtade ({pages} sidor), "
          f"{len(out)} i cache.")
    return out



def make_pricing(app_id, app_key):
    """Tradera pricing/suggestion med cache + taktbegränsning (10/min)."""
    headers = {"X-App-Id": str(app_id).strip(), "X-App-Key": str(app_key).strip()}
    cache, last = {}, [0.0]

    def pricing(title, category_id):
        if not category_id:
            return None
        key = (title[:80], category_id)
        if key in cache:
            return cache[key]
        wait = 6.5 - (time_module.time() - last[0])
        if wait > 0:
            time_module.sleep(wait)
        last[0] = time_module.time()
        q = urllib.parse.urlencode({"query": title[:80], "categoryId": category_id})
        try:
            res = http_json(f"{TRADERA}/pricing/suggestion?{q}", headers)
            out = {k: res.get(k) for k in ("suggested", "low", "high")
                   if res.get(k) is not None} or None
        except Exception as e:
            print(f"VARNING: pricing/suggestion misslyckades: {e}", file=sys.stderr)
            out = None
        cache[key] = out
        return out

    return pricing


def main():
    mock = os.environ.get("MOCK") == "1"
    app_id, app_key = os.environ.get("TRADERA_APP_ID"), os.environ.get("TRADERA_APP_KEY")
    if mock:
        items = json.loads((ROOT / "tests/mock_tradera.json").read_text())["items"]
        # Mock-sluttider sätts till idag så filtret/sidan ser realistisk ut.
        today = datetime.now(TZ).date().isoformat()
        for it in items:
            it["endDate"] = today + it["endDate"][10:]
        source = "mockdata (test)"
    elif app_id and app_key:
        items = fetch_tradera(app_id, app_key)
        source = "Tradera API v4"
    else:
        print("VARNING: TRADERA_APP_ID/TRADERA_APP_KEY saknas — behåller befintlig "
              "data/today.json. Sätt dem som GitHub Secrets.", file=sys.stderr)
        return 0
    cm, cm_created = None, None
    if os.environ.get("SKIP_CARDMARKET") != "1":
        try:
            cm = fetch_cardmarket()
            cm_created = cm[2]
            print(f"Cardmarket: {sum(len(v) for v in cm[0].values())} produkter, "
                  f"prisguide {cm_created}")
        except Exception as e:  # sidan ska ändå uppdateras med Tradera-data
            print(f"VARNING: Cardmarket kunde inte hämtas: {e}", file=sys.stderr)
    if not mock and not items:
        print("VARNING: 0 annonser från Tradera — behåller befintlig "
              "data/today.json i stället för tom lista.", file=sys.stderr)
        return 2
    if not mock and cm is None and os.environ.get("SKIP_CARDMARKET") != "1":
        # Utan Cardmarket skulle today.json skrivas om utan priser/
        # maxbud. Behåll förra datan; nästa körning provar igen.
        print("VARNING: Cardmarket saknas — behåller befintlig "
              "data/today.json med priser.", file=sys.stderr)
        return 2
    rate, rate_src = eur_sek()
    db = load_setdb()
    if db:
        print(f"Setdatabas: {len(db['sets'])} set")
    pricing = make_pricing(app_id, app_key) if (app_id and app_key and not mock
                and os.environ.get("SKIP_PRICING") != "1") else None
    cards = build(items, cm, rate, db, pricing,
                  shipping_map=previous_shipping())
    attach_bid_history(cards, {} if mock else previous_bid_history())
    if app_id and app_key and not mock \
            and os.environ.get("SKIP_SHIPPING") != "1":
        fetched = enrich_shipping(cards, app_id, app_key)
        known = sum(1 for c in cards if c.get("shippingSek") is not None)
        print(f"Frakt: {known}/{len(cards)} känd ({fetched} nyhämtade).")
        multi = sum(1 for c in cards if len(c.get("sellerImages") or []) > 1)
        checked = sum(1 for c in cards if c.get("imagesChecked"))
        print(f"Bilder: {checked}/{len(cards)} kontrollerade, "
              f"{multi} med flera säljarbilder.")
    if app_id and app_key and not mock \
            and os.environ.get("SKIP_SELLER_FEEDBACK") != "1":
        fetched_fb = enrich_seller_feedback(cards, app_id, app_key)
        with_fb = sum(1 for c in cards if c.get("sellerFeedback"))
        print(f"Säljaromdöme: {with_fb}/{len(cards)} kort med omdöme "
              f"({fetched_fb} säljare nyhämtade).")
    final_prices = {}
    if app_id and app_key and not mock \
            and os.environ.get("SKIP_FINAL_PRICES") != "1":
        final_prices = fetch_final_prices(app_id, app_key)
    else:
        final_prices, _ = previous_final_prices()
    with_seller = sum(1 for c in cards if c.get("seller"))
    sellers = len({seller_key(c) for c in cards if seller_key(c)})
    print(f"Säljare: {with_seller}/{len(cards)} med namn, {sellers} unika.")
    flagged = sum(1 for c in cards if c.get("suspect"))
    if flagged:
        print(f"{flagged} kort flaggade som misstänkt felmatchning.")
    # Sålda-arkiv: alla avslutade vi sett (förra + denna körnings
    # kort) med slutpriset uppdaterat från sold-items. Mock skriver
    # aldrig arkiv (testdata ska inte förorena det riktiga).
    if not mock:
        now = datetime.now(TZ)
        ended = [c for c in previous_cards() + cards
                 if (parse_dt(c.get("endDate")) or now) <= now]
        records = merge_sold_archive(previous_sold_records(), ended,
                                     final_prices, now)
        if app_id and app_key and os.environ.get("SKIP_SOLD_FINAL") != "1":
            filled = fill_pending_finals(records, app_id, app_key, now=now)
            if filled:
                records = merge_sold_archive(records, [], {}, now)
                print(f"Sålda-arkiv: {filled} väntande fick slutpris "
                      f"från detalj-API:t.")
                # finalPrices-cachen (Avslutade märkta) får samma
                # slutpriser så sista bud stämmer även där.
                for r in records:
                    if r.get("finalPriceSek") is not None:
                        final_prices[str(r["id"])] = {
                            "soldPriceSek": r["finalPriceSek"],
                            "bidCount": r.get("finalBidCount"),
                            "endDate": r.get("endDate")}
        if app_id and app_key and os.environ.get("SKIP_SOLD_ENRICH") != "1":
            done, failed = enrich_sold_records(records, app_id, app_key,
                                               cm, rate, db)
            if done or failed:
                records = merge_sold_archive(records, [], {}, now)
                print(f"Sålda-berikning: {done} äldre poster fick "
                      f"titel/bild, {failed} gick ej att berika.")
        index = write_sold_archive(records, now)
        print(f"Sålda-arkiv: {index['total']} poster, "
              f"{index['withFinalPrice']} med slutpris, "
              f"{index['pending']} väntande.")
    out = {
        "generatedAt": datetime.now(TZ).isoformat(timespec="seconds"),
        "date": datetime.now(TZ).date().isoformat(),
        "source": source, "eurSek": rate, "eurSekSource": rate_src,
        "cardmarketCreatedAt": cm_created, "count": len(cards), "cards": cards,
        "finalPrices": final_prices,
    }
    atomic_write_text(ROOT / "data/today.json",
                      json.dumps(out, ensure_ascii=False, indent=1))
    if cm and db:
        index = build_manual_index(cm, db)
        # PriceCharting-priser till söken, hämtade här server-side
        # i workflowen (aldrig i klienten): roterande set-urval,
        # lagras i indexets pricecharting-sektion som workflowen
        # committar med manual_index.json. Tillstånd bekräftat av
        # ägaren 2026-12-18, se config/pricecharting.json/README.
        if not mock and os.environ.get("SKIP_PRICECHARTING") != "1":
            try:
                import fetch_pricecharting
                priority = {c["cardmarket"]["setId"] for c in cards
                            if (c.get("cardmarket") or {}).get(
                                "confidence") == "exact"
                            and c["cardmarket"].get("setId")}
                # Variantannonser (shadowless/1st edition/reverse/
                # non-holo/stamped) väntar på variantpriset
                # (Robin 2026-12-20): set där variantpriset
                # saknas i förra indexet hämtas före rotationen
                # så variantPrices landar vid nästa körning.
                # Finns priset redan ingen förtur — andra set
                # ska inte vänta i onödan.
                _prev_variants = {}
                try:
                    _old_index = json.loads(
                        (ROOT / "data/manual_index.json")
                        .read_text(encoding="utf-8"))
                    _prev_variants = ((_old_index.get(
                        "pricecharting") or {}).get(
                            "variantPrices") or {})
                except Exception:
                    pass
                variant_priority = set()
                _variant_cards = list(cards)
                try:
                    _vd = json.loads((ROOT / "data/vinted.json")
                                     .read_text(encoding="utf-8"))
                    _variant_cards += _vd.get("cards") or []
                except Exception:
                    pass
                for c in _variant_cards:
                    cmc = c.get("cardmarket") or {}
                    if cmc.get("confidence") != "exact" \
                            or not cmc.get("setId") \
                            or not cmc.get("cardNumber"):
                        continue
                    _slug = None
                    for _pat, _name in (
                            (r"reverse[\s-]*(?:holo|foil)",
                             "reverse-holo"),
                            (r"non[\s-]*holo", "non-holo"),
                            (r"1st edition|first edition",
                             "1st-edition"),
                            (r"shadowless", "shadowless"),
                            (r"stamped", "stamped")):
                        if re.search(_pat, c.get("title") or "",
                                     re.I):
                            _slug = _name
                            break
                    if not _slug:
                        continue
                    _key = (cmc["setId"] + "|"
                            + lid_key(str(cmc["cardNumber"])
                                      .split("/")[0])
                            + "|" + _slug)
                    if _key not in _prev_variants:
                        variant_priority.add(cmc["setId"])
                # Japanska annonser: deras japanska konsoler (och
                # promo-konsolen) hämtas först, och graderade
                # japanska kort med betyg konsolen saknar (7/8/9.5)
                # får produktsidans betygstabell hämtad.
                jp_priority, jp_promo, jp_graded = set(), False, []
                for c in cards:
                    cmc = c.get("cardmarket") or {}
                    if cmc.get("language") != "ja" \
                            and not is_japanese_title(c["title"]):
                        continue
                    if cmc.get("setId") == "jp-promo" \
                            or japanese_promo_code(c["title"]):
                        jp_promo = True
                    elif cmc.get("setId"):
                        jp_priority.add(cmc["setId"])
                    if c.get("kind") == "graded":
                        jp_graded.append({
                            "title": c["title"],
                            "grade": c.get("grade"),
                            "setId": cmc.get("setId"),
                            "cardNumber": cmc.get("cardNumber"),
                            "name": cmc.get("name")})
                # Engelska graderade annonser (Tradera + Vinted):
                # betygstabellen (Grade 7/8/9.5, CGC 10) hämtas
                # från produktsidan så t.ex. CGC 7 får Grade
                # 7/PSA 7-värde i stället för streck (Robin
                # 2026-12-20). Nyckeln är klientens prisknyckel.
                en_graded, seen_g = [], set()
                graded_cards = list(cards)
                try:
                    vinted_data = json.loads(
                        (ROOT / "data/vinted.json").read_text(
                            encoding="utf-8"))
                    graded_cards += vinted_data.get("cards") or []
                except Exception:
                    pass
                for c in graded_cards:
                    cmc = c.get("cardmarket") or {}
                    if c.get("kind") != "graded" or c.get("suspect") \
                            or cmc.get("confidence") != "exact" \
                            or not cmc.get("setId") \
                            or not cmc.get("cardNumber") \
                            or cmc.get("language") == "ja":
                        continue
                    title = c.get("title") or ""
                    variant = None
                    for pat, slug in (
                            (r"reverse[\s-]*(?:holo|foil)",
                             "reverse-holo"),
                            (r"non[\s-]*holo", "non-holo"),
                            (r"1st edition|first edition",
                             "1st-edition"),
                            (r"shadowless", "shadowless"),
                            (r"stamped", "stamped")):
                        if re.search(pat, title, re.I):
                            variant = slug
                            break
                    lid = lid_key(
                        str(cmc["cardNumber"]).split("/")[0])
                    key = cmc["setId"] + "|" + lid
                    if variant:
                        key += f"|{variant}"
                    if key in seen_g:
                        continue
                    seen_g.add(key)
                    en_graded.append({
                        "key": key,
                        "url": c.get("priceChartingUrl") or ""})
                stats = fetch_pricecharting.update_pricecharting(
                    index, db, priority_set_ids=priority,
                    japanese_priority_set_ids=jp_priority,
                    japanese_promo=jp_promo,
                    japanese_graded=jp_graded,
                    graded=en_graded,
                    variant_priority_set_ids=variant_priority)
                print(f"PriceCharting: {stats['sets']} set, "
                      f"{stats['prices']} priser, "
                      f"status {stats['status']}")
            except Exception as e:  # priserna är ett tillägg
                print(f"VARNING: PriceCharting kunde inte hämtas: "
                      f"{e}", file=sys.stderr)
        atomic_write_text(ROOT / "data/manual_index.json",
                          json.dumps(index, ensure_ascii=False,
                                     separators=(",", ":")))
        print(f"Manuellt matchningsindex: {len(index['cards'])} kort.")
    matched = sum(1 for c in cards if c["normalPriceSek"])
    print(f"{len(cards)} auktioner slutar idag, {matched} med Cardmarket-jämförelse.")
    if not mock:
        commit_sold_archive()
    return 0


if __name__ == "__main__":
    sys.exit(main())
