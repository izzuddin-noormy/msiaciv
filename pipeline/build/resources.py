"""Resources on the map, from DOSM GDP by district and DOA crop production by district.

data.gov.my has no plant- or mine-level inventory with coordinates, so each resource sits on its district's
representative hex (counties.json `cell`), and the rule that picks it is written in the type's description.
"""

from __future__ import annotations

from collections import defaultdict

from ..core import names
from ..core.store import load_interim, write_web
from ..sources.datagovmy import table
from .economy import gdp_model, year_of

REQUIRES = ["_world", "_economy", "dgm_gdp", "dgm_land", "dosm_geo", "_plantations"]
PRODUCES = ["resources.json"]

PLANTATION_MIN = 1.5e9   # RM/yr agriculture GDP
OIL_MIN = 1.0e9          # RM/yr mining GDP
FRUIT_TOP, VEG_TOP = 12, 10
PALM_DISTRICT_HA, RUBBER_DISTRICT_HA = 10_000, 5_000

TYPES = [
    {"id": "oil", "name": "Oil & gas", "category": "energy", "emoji": "🛢️", "icon": "r-oil", "color": "#3b3226",
     "unit": "RM/yr mining GDP",
     "description": f"Districts whose mining & quarrying GDP is at least RM {OIL_MIN / 1e9:g} billion a year "
     "(DOSM GDP by district, constant 2015 prices): in Malaysia that is oil and gas, onshore terminals and the "
     "offshore fields DOSM attributes to the district. Offshore output DOSM cannot attribute to a district "
     "('Supra') is not shown. Value: the district's mining GDP."},
    {"id": "oilpalm", "name": "Oil palm", "category": "agri", "emoji": "🌴", "icon": "r-oilpalm", "color": "#2f4a2a",
     "unit": "ha",
     "description": "Every district with at least 10,000 ha of oil palm (Descals et al. 2024, 10 m satellite map of "
     "2021), drawn on its most-planted hex. Value: the district's hectares of oil palm; the detail splits industrial "
     "estates from smallholdings. The Oil palm lens shows every hex."},
    {"id": "rubber", "name": "Rubber", "category": "agri", "emoji": "🌳", "icon": "r-rubber", "color": "#3a3428",
     "unit": "ha",
     "description": "Every district with at least 5,000 ha of rubber (Wang et al. 2023, 10 m satellite map of 2021), "
     "drawn on its most-planted hex. Rubber is mostly smallholdings (over 90% of the area, Malaysian Rubber Board). "
     "Value: the district's hectares of rubber. The Rubber lens shows every hex."},
    {"id": "fruit", "name": "Fruit orchards", "category": "agri", "emoji": "🍈", "icon": "r-fruit", "color": "#c98a2e",
     "unit": "tonnes/yr",
     "description": f"The {FRUIT_TOP} districts producing the most fruit (durian, banana, pineapple, watermelon and "
     "others; DOA crop production by district, latest year). Value: tonnes of fruit."},
    {"id": "vegetables", "name": "Market gardens", "category": "agri", "emoji": "🥬", "icon": "r-vegetables",
     "color": "#5aa04a", "unit": "tonnes/yr",
     "description": f"The {VEG_TOP} districts producing the most vegetables (DOA crop production by district, latest "
     "year): the Cameron Highlands and the lowland vegetable belts. Value: tonnes of vegetables."},
]


def build() -> None:
    world = load_interim("_world")
    econ = load_interim("_economy")
    d = econ["districts"]
    by_key = {(v["state_name"], v["name"]): g for g, v in d.items()}
    grid = world["grid"]
    cols, R = grid["cols"], grid["radius"]

    def xy(cell):
        col, row = cell % cols, cell // cols
        return round(3 ** 0.5 * R * (col + 0.5 * (row & 1)), 1), round(1.5 * R * row, 1)

    items = []

    def add(typ, g, value, detail):
        v = d[g]
        if v.get("cell") is None:
            return
        x, y = xy(v["cell"])
        items.append({"type": typ, "name": v["name"], "x": x, "y": y, "cell": v["cell"], "value": round(value),
                      "detail": detail, "state": v["state"], "cbsa": v.get("cbsa")})

    gy, _, _, _, gdp_dist, _ = gdp_model(load_interim("dgm_gdp"))
    for k, secs in gdp_dist.items():
        g = by_key.get(k)
        if not g:
            continue
        if (secs.get("p2") or 0) >= OIL_MIN:
            add("oil", g, secs["p2"], f"Mining GDP RM {secs['p2'] / 1e9:.1f} bn ({gy}), {k[0]}")

    # One oil palm and one rubber site per district: on its most-planted hex, valued at the district's whole area.
    pl = load_interim("_plantations")
    owner, county, geoids = world["owner"], world["county"], world["counties"]
    from collections import defaultdict
    agg = defaultdict(lambda: {"pi": 0.0, "ps": 0.0, "rb": 0.0, "best_p": (-1, None), "best_r": (-1, None)})
    for i, o in enumerate(owner):
        if o < 0 or pl["palm_industrial"][i] is None or county[i] < 0:
            continue
        g = geoids[county[i]]
        pi, ps, rb = pl["palm_industrial"][i], pl["palm_smallholder"][i], pl["rubber"][i]
        a_ = agg[g]
        a_["pi"] += pi; a_["ps"] += ps; a_["rb"] += rb
        if pi + ps > a_["best_p"][0]:
            a_["best_p"] = (pi + ps, i)
        if rb > a_["best_r"][0]:
            a_["best_r"] = (rb, i)
    ha = pl["hex_ha"]
    for g, a_ in agg.items():
        v = d[g]
        palm = (a_["pi"] + a_["ps"]) * ha
        if palm >= PALM_DISTRICT_HA:
            c = a_["best_p"][1]
            x, y = xy(c)
            est = a_["pi"] / (a_["pi"] + a_["ps"])
            items.append({"type": "oilpalm", "name": v["name"], "x": x, "y": y, "cell": c, "value": round(palm),
                          "detail": f"≈{palm:,.0f} ha of oil palm in {v['name']}: estates {est:.0%}, smallholdings {1 - est:.0%}",
                          "estate_share": round(est, 2), "state": v["state"], "cbsa": v.get("cbsa")})
        rub = a_["rb"] * ha
        if rub >= RUBBER_DISTRICT_HA:
            c = a_["best_r"][1]
            x, y = xy(c)
            items.append({"type": "rubber", "name": v["name"], "x": x, "y": y, "cell": c, "value": round(rub),
                          "detail": f"≈{rub:,.0f} ha of rubber in {v['name']} (mostly smallholdings)",
                          "state": v["state"], "cbsa": v.get("cbsa")})
    prod = table(load_interim("dgm_land"), "crops_district_production")
    py = max(year_of(r["date"]) for r in prod)
    tot = defaultdict(lambda: defaultdict(float))
    for r in prod:
        if year_of(r["date"]) == py and r["production"] and r["crop_type"] in ("fruit", "vegetables"):
            if (k := names.key(r["state"], r["district"])) and k in by_key:
                tot[r["crop_type"]][by_key[k]] += r["production"]
    for crop, typ, top in (("fruit", "fruit", FRUIT_TOP), ("vegetables", "vegetables", VEG_TOP)):
        for g, t in sorted(tot[crop].items(), key=lambda kv: -kv[1])[:top]:
            add(typ, g, t, f"{t:,.0f} tonnes of {crop} ({py})")

    summary = {"note": "Totals of the mapped districts only (each type's threshold applies).",
               "national": {}, "states": {}}
    for t in TYPES:
        its = [i for i in items if i["type"] == t["id"]]
        summary["national"][t["id"]] = {"count": len(its), "value": sum(i["value"] for i in its), "unit": t["unit"]}
    for i in items:
        s = summary["states"].setdefault(i["state"], {})
        e = s.setdefault(i["type"], {"count": 0, "value": 0, "unit": next(t["unit"] for t in TYPES if t["id"] == i["type"])})
        e["count"] += 1
        e["value"] += i["value"]
    for t in TYPES:
        t["source"] = "dgm_land" if t["category"] == "agri" and t["id"] != "plantation" else "dgm_gdp"
    write_web("resources.json", {"types": TYPES, "items": items, "summary": summary})
    print(f"    {len(items)} resource sites: " + ", ".join(f"{t['id']} {summary['national'][t['id']]['count']}" for t in TYPES))
