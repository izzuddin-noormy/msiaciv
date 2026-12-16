"""Citizens for the City View: each city's people as rows of figures, from DOSM district tables.

Rows: workforce by sector (the estimated workers behind the Food, Production and Services yields), generations
(DOSM 5-year age groups) and community (DOSM ethnic groups, non-citizens as one group). Figures use
largest-remainder rounding, so each row's figures add up exactly.
"""

from __future__ import annotations

from collections import defaultdict

from ..core.store import load_interim, write_web
from .mapkit import largest_remainder

REQUIRES = ["_economy", "cities.json"]
PRODUCES = ["citizens.json"]

FIGURES = {"workforce": 20, "age": 10, "community": 10}
GROUPS = {
    "workforce": [
        {"key": "farmer", "label": "Agriculture, forestry & fishing", "icon": "c-farmer", "lines": "agriculture"},
        {"key": "maker", "label": "Manufacturing and mining", "icon": "c-maker", "lines": "manufacturing + mining"},
        {"key": "builder", "label": "Construction", "icon": "c-builder", "lines": "construction"},
        {"key": "service", "label": "Services (trade, transport, finance, public sector…)", "icon": "c-service", "lines": "services"},
    ],
    "age": [
        {"key": "child", "label": "Children (0–14)", "icon": "c-child", "lines": "0-4, 5-9, 10-14"},
        {"key": "young", "label": "Young adults (15–34)", "icon": "c-young", "lines": "15-19 … 30-34"},
        {"key": "midlife", "label": "Middle-aged (35–59)", "icon": "c-midlife", "lines": "35-39 … 55-59"},
        {"key": "elder", "label": "60 and over", "icon": "c-elder", "lines": "60-64 … 85+"},
    ],
    "community": [
        {"key": "bumi_malay", "label": "Malay", "icon": "c-person", "lines": "bumi_malay"},
        {"key": "bumi_other", "label": "Other Bumiputera", "icon": "c-person", "lines": "bumi_other"},
        {"key": "chinese", "label": "Chinese", "icon": "c-person", "lines": "chinese"},
        {"key": "indian", "label": "Indian", "icon": "c-person", "lines": "indian"},
        {"key": "other_citizen", "label": "Other citizens", "icon": "c-person", "lines": "other_citizen"},
        {"key": "other_noncitizen", "label": "Non-citizens", "icon": "c-person", "lines": "other_noncitizen"},
    ],
}
AGE_OF = {"0-4": "child", "5-9": "child", "10-14": "child", "15-19": "young", "20-24": "young", "25-29": "young",
          "30-34": "young", "35-39": "midlife", "40-44": "midlife", "45-49": "midlife", "50-54": "midlife",
          "55-59": "midlife"}
RULE = {"specialist_high": 1.5, "specialist_low": 0.67, "min_share": 0.01, "max_high": 4, "max_low": 2,
        "text": "A group is a specialist when its share is at least 1.5× Malaysia's (up to 4) or at most 0.67× "
                "(up to 2); groups under 1% both here and nationally are skipped."}


def row(counts: dict, keys: list[str], n: int | None) -> dict | None:
    tot = sum(counts.get(k, 0) for k in keys)
    if not tot:
        return None
    r = {"total": round(tot), "counts": {k: round(counts.get(k, 0)) for k in keys},
         "shares": {k: round(counts.get(k, 0) / tot, 3) for k in keys}}
    if n:
        r["figures"] = largest_remainder({k: counts.get(k, 0) for k in keys}, n)
    return r


def counts_of(districts: list[dict]) -> dict:
    out = {"workforce": defaultdict(float), "age": defaultdict(float), "community": defaultdict(float)}
    ok = {"workforce": True}
    for d in districts:
        j = d.get("jobs") or {}
        if any(j.get(k) is None for k in ("agriculture", "manufacturing", "mining", "construction", "services")):
            ok["workforce"] = False
        else:
            out["workforce"]["farmer"] += j["agriculture"]
            out["workforce"]["maker"] += j["manufacturing"] + j["mining"]
            out["workforce"]["builder"] += j["construction"]
            out["workforce"]["service"] += j["services"]
        for a, n in (d.get("ages") or {}).items():
            out["age"][AGE_OF.get(a, "elder")] += n
        for e, n in (d.get("ethnic") or {}).items():
            out["community"][e] += n
    if not ok["workforce"]:
        out["workforce"] = {}
    return out


def full_row(c: dict, nat: dict | None, median: float | None) -> dict:
    r = {}
    for rid, gs in GROUPS.items():
        r[rid] = row(c[rid], [g["key"] for g in gs], FIGURES.get(rid))
    if r["age"]:
        r["age"]["median"] = median
    if r["community"]:
        sh = r["community"]["shares"]
        r["community"]["bumiputera"] = round(sh.get("bumi_malay", 0) + sh.get("bumi_other", 0), 3)
        r["community"]["noncitizen"] = sh.get("other_noncitizen")
    specs = []
    if nat:
        for rid, gs in GROUPS.items():
            if not r[rid] or not nat.get(rid):
                continue
            for g in gs:
                s, ns = r[rid]["shares"][g["key"]], nat[rid]["shares"][g["key"]]
                if ns and (s >= RULE["min_share"] or ns >= RULE["min_share"]):
                    specs.append({"row": rid, "key": g["key"], "share": s, "national": ns, "ratio": round(s / ns, 2)})
        hi = sorted((x for x in specs if x["ratio"] >= RULE["specialist_high"]), key=lambda x: -x["ratio"])[: RULE["max_high"]]
        lo = sorted((x for x in specs if x["ratio"] <= RULE["specialist_low"]), key=lambda x: x["ratio"])[: RULE["max_low"]]
        specs = hi + lo
    r["specialists"] = specs
    r["reliable"] = True
    return r


def build() -> None:
    econ = load_interim("_economy")
    d = econ["districts"]
    import json
    from ..core.paths import WEB_DATA
    cities = json.loads((WEB_DATA / "cities.json").read_text())
    nat_c = counts_of(list(d.values()))
    national = full_row(nat_c, None, None)
    out = {}
    for c in cities:
        ds = [d[g] for g in c["counties"] if g in d]
        meds = [(x["median_age"], x["population"]) for x in ds if x.get("median_age") and x.get("population")]
        med = round(sum(m * p for m, p in meds) / sum(p for _, p in meds), 1) if meds else None
        out[c["id"]] = full_row(counts_of(ds), national, med)
    write_web("citizens.json", {
        "version": 1, "vintage": f"DOSM population estimates {econ['year']}; sector workers estimated", "year": econ["year"],
        "sources": ["dgm_population", "dgm_gdp", "dgm_labour"], "figures": FIGURES,
        "rows": {"workforce": "Employed persons by sector (estimated from DOSM sector GDP ÷ output per worker)",
                 "age": "Residents by age group (DOSM)", "community": "Residents by ethnic group (DOSM)"},
        "groups": GROUPS, "rule": RULE, "national": national, "cities": out,
    })
    print(f"    citizens for {len(out)} cities")
