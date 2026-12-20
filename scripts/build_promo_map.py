#!/usr/bin/env python3
"""Bygger exakt Cardmarket-produkt per promokort i data/setdb.json.

Promo-set (Wizards/Nintendo/POP/DP/HGSS/BW/XY/SM/SWSH/SVP/MEP m.fl.)
har ofta samma kortnamn flera gånger (t.ex. Pikachu 1/4/26/27 i
Wizards Black Star) och Cardmarkets produktordning följer inte
kortnumren, så namn+ordning räcker inte. I stället matchas varje
kort mot produkten i rätt expansion via attacker/abilities:
TCGdex kortdetalj har attacknamnen, Cardmarket-produktnamnet har dem
i hakparentes ("Pikachu [Recharge | Thunderbolt]" = Pikachu 4).

Expansionen väljs på namnöverlapp (multimängd), inte LCS-ordning —
för BW/DP/HGSS valde ordningsmatchningen fel expansion helt.
Resultatet sparas som cmProducts {kortnummer: idProduct} per promo-set
i setdb.json; fetch.py räknar de korten som exakt matchade.
Kör manuellt: python3 scripts/build_promo_map.py
"""
import collections, json, re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_setdb import get_json, compact, CM_PRODUCTS, TCGDEX

ROOT = Path(__file__).resolve().parent.parent
PROMO_RE = re.compile(r"promo", re.I)

# Individuellt verifierade produkter där namn+attacker inte räcker:
# Rayquaza EX XY66 (grön) och XY69 (shiny) i XY Black Star Promos
# har identiska attacker (Mega Ascension/Aeroscream) och fyra
# Cardmarket-produkter delar namn+attacker, så attackpoängen blir
# oavgjord och båda tappades. ID verifierade 2026-12-20 mot
# Cardmarkets prisguide + externa kortdatabaser (se CM_VERIFIED i
# fetch.py). Tillämpas efter attackmappningen så en omkörning av
# det här skriptet inte tappar dem igen.
VERIFIED = {"xyp": {"XY66": 289723, "XY69": 289780}}


def is_promo(s):
    return bool(PROMO_RE.search(s["name"])) or s["id"].startswith("pop") \
        or s["id"] in ("np", "basep", "wp")


def card_detail(args):
    set_id, lid = args
    try:
        return set_id, lid, get_json(f"{TCGDEX}/cards/{set_id}-{lid}")
    except Exception:
        return set_id, lid, None


def main():
    db = json.loads((ROOT / "data/setdb.json").read_text(encoding="utf-8"))
    products = get_json(CM_PRODUCTS).get("products") or []
    by_exp = collections.defaultdict(list)
    for p in products:
        by_exp[p["idExpansion"]].append(p)
    exp_count = {exp: collections.Counter(
        compact(p["name"].split(" [")[0]) for p in ps)
        for exp, ps in by_exp.items()}

    promos = [s for s in db["sets"] if is_promo(s) and s["cards"]]
    jobs = [(s["id"], lid) for s in promos for lid, _ in s["cards"]]
    print(f"{len(promos)} promo-set, {len(jobs)} kortdetaljer från TCGdex",
          flush=True)
    details = {}
    with ThreadPoolExecutor(8) as ex:
        for set_id, lid, d in ex.map(card_detail, jobs):
            if d:
                details[(set_id, lid)] = d

    for s in promos:
        seq = [compact(n) for _, n in s["cards"]]
        sc = collections.Counter(seq)
        overlap, exp = max(
            ((sum((sc & cnt).values()), e) for e, cnt in exp_count.items()),
            default=(0, None))
        if not exp or overlap < len(seq) * 0.5:
            print(f"{s['id']} {s['name']}: ingen expansion med tillräckligt "
                  f"överlapp ({overlap}/{len(seq)}), hoppar över")
            continue
        s["cmExpansion"] = exp
        s["cmCoverage"] = round(overlap / len(seq), 3)
        prods = by_exp[exp]
        by_name = collections.defaultdict(list)
        for p in prods:
            by_name[compact(p["name"].split(" [")[0])].append(p)
        mapping = {}
        for lid, name in s["cards"]:
            cands = by_name.get(compact(name), [])
            if not cands:
                continue
            if len(cands) == 1:
                mapping[lid] = cands[0]["idProduct"]
                continue
            d = details.get((s["id"], lid)) or {}
            moves = [a.get("name", "") for a in d.get("attacks") or []]
            moves += [a.get("name", "") for a in d.get("abilities") or []]
            move_keys = [compact(m) for m in moves if m]
            scored = []
            for p in cands:
                bracket = compact(p["name"].split("[", 1)[1]) \
                    if "[" in p["name"] else ""
                scored.append((sum(1 for mk in move_keys if mk in bracket), p))
            top = max(score for score, _ in scored)
            best = [p for score, p in scored if score == top]
            if top > 0 and len(best) == 1:
                mapping[lid] = best[0]["idProduct"]
        for lid, pid in VERIFIED.get(s["id"], {}).items():
            if any(p["idProduct"] == pid for p in prods):
                mapping[lid] = pid
        s["cmProducts"] = mapping
        print(f"{s['id']} {s['name']}: expansion {exp}, "
              f"{len(mapping)}/{len(s['cards'])} exakt via nummer/attack")

    (ROOT / "data/setdb.json").write_text(
        json.dumps(db, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    print("data/setdb.json uppdaterad")
    return 0


if __name__ == "__main__":
    sys.exit(main())
