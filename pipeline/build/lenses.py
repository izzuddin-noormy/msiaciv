"""Lenses = per-hex map overlays built from district data (and land cover).

Each Malaysian hex is sampled at 7 points (see world.py). A district's population is spread over its hexes in
proportion to how many of its sample points fall in each hex, so every district's people are counted once.
Density = people ÷ the hex's land area (real km²); every other district lens is the mean of the districts in the
hex, weighted by those people. Districts that no sample point hits are added to the hex the economy builder
picked for them.
"""

from __future__ import annotations

import math
from collections import Counter

from ..core.geo import MAP_SCALE
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web
from .mapkit import DOMAIN_NOTE, percentile_domain

REQUIRES = ["_world", "_economy", "_plantations", "_electoral", "_timeline"]
PRODUCES = ["lenses.json"]

GROUPS = [
    {"id": "people", "name": "People"},
    {"id": "prosperity", "name": "Prosperity"},
    {"id": "knowledge", "name": "Knowledge"},
    {"id": "life", "name": "Daily life"},
    {"id": "land", "name": "Land"},
    {"id": "parlimen", "name": "Parliament seats"},
    {"id": "dun", "name": "State seats (DUN)"},
]

# Seat lenses (electoral.py): measure → (name, icon, emoji, ramp)
SEAT_LENSES = {
    "income": ("Income", "l-income", "💵", "R_WEALTH"),
    "poverty": ("Poverty", "l-poverty", "🥣", "R_BAD"),
    "gini": ("Inequality", "l-income", "⚖️", "R_BAD"),
    "spending": ("Spending", "l-home", "🛒", "R_GREEN"),
    "unemployment": ("Unemployment", "l-poverty", "📉", "R_BAD"),
}

R_WEALTH = ["#3a1c0b", "#7a4413", "#b8781f", "#e3b23c", "#f6e27f", "#fffbe0"]
R_BAD = ["#03051a", "#4c1d4b", "#a11a5b", "#e83f3f", "#f69c73", "#faebdd"]
R_BLUE = ["#08203e", "#0f4c81", "#2a7fc1", "#5fa8e0", "#a6d1f2", "#eaf5ff"]
R_AGE = ["#00224e", "#35456c", "#666970", "#948e77", "#c8b866", "#fee838"]
R_TEAL = ["#0b0405", "#382a54", "#395d9c", "#3497a9", "#60ceac", "#def5e5"]
R_GREEN = ["#0b2a2e", "#165a5c", "#2f8f83", "#7cc29a", "#d4ecb0", "#ffffe0"]
R_DIV = ["#2b5c8a", "#6f9fc4", "#c9d9e6", "#f2d0b0", "#d98452", "#a33d1c"]

# id → (district key in _economy, digits, metadata)
DISTRICT_LENSES = {
    "income": ("income", 0, {
        "group": "prosperity", "name": "Income", "icon": "l-income", "emoji": "💵",
        "unit": "median household income, RM / month", "format": "usd", "scale": "linear", "higher_is": "good",
        "ramp": R_WEALTH, "source": "dgm_income",
        "description": "Median gross monthly household income of the districts in each hex, weighted by population "
        "(DOSM Household Income & Expenditure Survey, latest round)."}),
    "poverty": ("poverty", 4, {
        "group": "prosperity", "name": "Poverty", "icon": "l-poverty", "emoji": "🥣",
        "unit": "share of households in absolute poverty", "format": "pct", "scale": "linear", "higher_is": "bad",
        "ramp": R_BAD, "source": "dgm_income",
        "description": "Share of households whose income is below the Poverty Line Income (DOSM, HIES)."}),
    "gini": ("gini", 3, {
        "group": "prosperity", "name": "Inequality", "icon": "l-income", "emoji": "⚖️",
        "unit": "Gini coefficient", "format": "float", "scale": "linear", "higher_is": "bad",
        "ramp": R_BAD, "source": "dgm_income",
        "description": "Gini coefficient of household income within each district (0 = everyone equal; DOSM, HIES)."}),
    "spending": ("spending", 0, {
        "group": "prosperity", "name": "Spending", "icon": "l-home", "emoji": "🛒",
        "unit": "mean household spending, RM / month", "format": "usd", "scale": "linear", "higher_is": "neutral",
        "ramp": R_GREEN, "source": "dgm_income",
        "description": "Mean monthly household consumption expenditure (DOSM, HIES)."}),
    "unemployment": ("unemployment", 4, {
        "group": "prosperity", "name": "Unemployment", "icon": "l-poverty", "emoji": "📉",
        "unit": "share of the labour force", "format": "pct", "scale": "linear", "higher_is": "bad",
        "ramp": R_BAD, "source": "dgm_labour",
        "description": "Unemployment rate (DOSM Labour Force Survey by district; federal territories and Perlis use "
        "the state survey)."}),
    "age": ("median_age", 1, {
        "group": "people", "name": "Median age", "icon": "l-age", "emoji": "🎂",
        "unit": "years", "format": "years", "scale": "linear", "higher_is": "neutral",
        "ramp": R_AGE, "source": "dgm_population",
        "description": "Median age of residents, interpolated from DOSM's 5-year age groups."}),
    "growth": ("growth", 4, {
        "group": "people", "name": "Growth", "icon": "l-people", "emoji": "📈",
        "unit": "population change", "format": "pct", "scale": "linear", "higher_is": "neutral",
        "ramp": R_DIV, "source": "dgm_population",
        "description": "Population change between the first and last years of DOSM's district estimates."}),
    "foreign_born": ("noncitizen_share", 4, {
        "group": "people", "name": "Non-citizens", "icon": "l-foreign-born", "emoji": "🌍",
        "unit": "share of residents who are not citizens", "format": "pct", "scale": "linear", "higher_is": "neutral",
        "ramp": R_TEAL, "source": "dgm_population",
        "description": "Non-citizens (foreign workers, students, residents) as a share of all residents (DOSM)."}),
    "births": ("births", 1, {
        "group": "people", "name": "Birth rate", "icon": "l-age", "emoji": "👶",
        "unit": "live births per 1,000 people", "format": "float", "scale": "linear", "higher_is": "neutral",
        "ramp": R_BLUE, "source": "dgm_health",
        "description": "Crude birth rate (JPN and DOSM vital statistics)."}),
    "pupils": ("students_per_teacher", 1, {
        "group": "knowledge", "name": "Pupils per teacher", "icon": "l-degrees", "emoji": "🧑‍🏫",
        "unit": "students per teacher", "format": "float", "scale": "linear", "higher_is": "bad",
        "ramp": R_BAD, "source": "dgm_education",
        "description": "Students enrolled in government primary and secondary schools ÷ teachers (MOE). Where one "
        "MOE district office covers two districts, all of it is credited to the first."}),
    "life": ("life", 1, {
        "group": "life", "name": "Life expectancy", "icon": "l-uninsured", "emoji": "❤️",
        "unit": "years at birth", "format": "years", "scale": "linear", "higher_is": "good",
        "ramp": R_GREEN, "source": "dgm_health",
        "description": "Life expectancy at birth, both sexes (DOSM abridged life tables by district)."}),
    "water": ("piped_water", 4, {
        "group": "life", "name": "Piped water", "icon": "l-amenities", "emoji": "🚰",
        "unit": "share of households", "format": "pct", "scale": "linear", "higher_is": "good",
        "ramp": R_BLUE, "source": "dgm_amenities",
        "description": "Households with access to treated piped water (DOSM, HIES)."}),
}

ETHNIC = [
    {"id": "bumi_malay", "name": "Malay", "color": "#3f8f5a"},
    {"id": "chinese", "name": "Chinese", "color": "#c9473b"},
    {"id": "indian", "name": "Indian", "color": "#e0a33a"},
    {"id": "bumi_other", "name": "Other Bumiputera", "color": "#6b5bb5",
     "description": "Indigenous peoples other than Malays: Iban, Kadazan-Dusun, Bidayuh, Bajau, Orang Asli and others."},
    {"id": "other_noncitizen", "name": "Non-citizens", "color": "#8a8a96"},
    {"id": "other_citizen", "name": "Other citizens", "color": "#5aa0b8"},
]

LAND_LENSES = {
    "forest": (["forest"], {"name": "Forest", "icon": "l-forest", "emoji": "🌳", "ramp": ["#f2efe2", "#c9dcae", "#8dbb6c", "#4f8c3d", "#245b26", "#0d3313"],
                            "description": "Share of each hex's land covered by trees or mangrove (ESA WorldCover 2021). "
                            "Includes oil palm and rubber estates, which WorldCover counts as tree cover."}),
    "farmland": (["crop", "grass"], {"name": "Open farmland", "icon": "l-farmland", "emoji": "🌾", "ramp": ["#f5f1e4", "#ece0a8", "#d9c46a", "#b89c3c", "#836d22", "#4e3f12"],
                                     "description": "Share of each hex's land that is cropland or grassland (ESA WorldCover 2021): paddy, vegetables, young plantations."}),
    "developed": (["developed"], {"name": "Built-up", "icon": "l-developed", "emoji": "🏙️", "ramp": ["#f3f0ea", "#d8cfc4", "#b0a090", "#857360", "#5a4a3c", "#2d241c"],
                                  "description": "Share of each hex's land that is built up (ESA WorldCover 2021)."}),
}


def build() -> None:
    world = load_interim("_world")
    econ = load_interim("_economy")
    grid = HexGrid(**world["grid"])
    owner = world["owner"]
    samples = world["county_samples"]
    geoids = world["counties"]
    d = econ["districts"]
    hex_km2 = 1.5 * math.sqrt(3) * (grid.radius / MAP_SCALE) ** 2

    total_hits = Counter(k for s in samples for k in s if k >= 0)
    small_by_cell: dict[int, list[int]] = {}
    for k, g in enumerate(geoids):
        if not total_hits[k] and d[g].get("cell") is not None:
            small_by_cell.setdefault(d[g]["cell"], []).append(k)

    pops = [d[g]["population"] for g in geoids]
    weights: list[list[tuple[int, float]]] = [[] for _ in range(grid.size)]
    density = [None] * grid.size
    for i, s in enumerate(samples):
        if not s:
            continue
        parts = [(k, pops[k] * hits / total_hits[k]) for k, hits in Counter(x for x in s if x >= 0).items() if pops[k]]
        parts += [(k, pops[k]) for k in small_by_cell.get(i, []) if pops[k]]
        land = sum(1 for x in s if x >= 0) or 1
        weights[i] = parts
        if parts:
            density[i] = round(sum(p for _, p in parts) / (hex_km2 * land / len(s)), 1)

    def spread(vals, digits):
        out = [None] * grid.size
        for i, parts in enumerate(weights):
            vv = [(vals[k], p) for k, p in parts if vals[k] is not None]
            ws = sum(p for _, p in vv)
            if ws:
                out[i] = round(sum(v * p for v, p in vv) / ws, digits)
        return out

    lenses = [{
        "id": "density", "group": "people", "name": "Population", "icon": "l-people", "emoji": "👥",
        "unit": "people / km²", "format": "int", "scale": "log",
        "ramp": ["#1b1035", "#4b2377", "#9a3b8a", "#e0645e", "#f9b24a", "#fff3a8"], "higher_is": "neutral",
        "source": "dgm_population",
        "description": "Residents per km² of land. Each district's population (DOSM estimates) is spread over its "
        "hexes in proportion to how much of the district each hex covers.",
        "values": density,
    }]
    # Largest ethnic group (categorical)
    cats = [c["id"] for c in ETHNIC]
    eth_vals = [None] * grid.size
    for i, parts in enumerate(weights):
        acc = Counter()
        for k, p in parts:
            e = d[geoids[k]].get("ethnic") or {}
            tot = sum(e.values())
            if tot:
                for key, n in e.items():
                    acc[key] += p * n / tot
        if acc:
            top = max((c for c in cats if acc.get(c)), key=lambda c: acc[c], default=None)
            eth_vals[i] = cats.index(top) if top else None
    lenses.append({
        "id": "ethnic", "group": "people", "name": "Largest group", "icon": "l-foreign-born", "emoji": "🧑‍🤝‍🧑",
        "unit": "ethnic group", "format": "category", "scale": "linear", "domain": [0, len(ETHNIC) - 1],
        "categories": ETHNIC, "ramp": [c["color"] for c in ETHNIC], "higher_is": "neutral", "source": "dgm_population",
        "description": "The largest ethnic group among each hex's residents (DOSM population estimates by district; "
        "non-citizens are counted as one group).",
        "note": "The largest group, not a majority: many districts are mixed. Shown at district level.",
        "values": eth_vals,
    })
    for lid, (key, digits, meta) in DISTRICT_LENSES.items():
        lenses.append({"id": lid, **meta, "values": spread([d[g].get(key) for g in geoids], digits)})

    pct, cover = world["pct"], world["cover"]
    for lid, (keys, meta) in LAND_LENSES.items():
        values = [round(sum(pct[k][i] for k in keys) / 100, 2) if owner[i] >= 0 and cover[i] else None for i in range(grid.size)]
        lenses.append({"id": lid, "group": "land", **meta, "unit": "share of land", "format": "pct", "scale": "linear",
                       "higher_is": "neutral", "source": "worldcover", "values": values})

    pl = load_interim("_plantations")
    palm = [None if v is None else round(v + w, 2) for v, w in zip(pl["palm_industrial"], pl["palm_smallholder"])]
    lenses.append({"id": "oilpalm", "group": "land", "name": "Oil palm", "icon": "r-oilpalm", "emoji": "🌴",
                   "unit": "share of the hex", "format": "pct", "scale": "linear", "higher_is": "neutral",
                   "ramp": ["#f3efe2", "#d6e3b0", "#a6c873", "#6e9e45", "#3f6d28", "#1d3d12"], "source": "oilpalm",
                   "description": "Share of each hex planted with oil palm, estates and smallholdings together (Descals et al. "
                   "2024, 10 m satellite map of 2021).", "domain": [0, 1], "values": palm})
    lenses.append({"id": "estates", "group": "land", "name": "Palm estates", "icon": "r-oilpalm", "emoji": "🏭",
                   "unit": "share of oil palm that is industrial", "format": "pct", "scale": "linear", "higher_is": "neutral",
                   "ramp": ["#c9473b", "#e39a6a", "#f2e2c0", "#9cc0d8", "#3f7fb5", "#1d4a7a"], "source": "oilpalm",
                   "description": "Of the oil palm in each hex, the share in industrial plantations (estates and land schemes) "
                   "rather than smallholdings. Hexes with under 10% oil palm are left blank.",
                   "note": "Smallholdings are harder to map from space (about 72% accuracy, against 91% for estates).",
                   "domain": [0, 1],
                   "values": [None if v is None or (v + w) < 0.1 else round(v / (v + w), 2)
                              for v, w in zip(pl["palm_industrial"], pl["palm_smallholder"])]})
    lenses.append({"id": "rubber", "group": "land", "name": "Rubber", "icon": "r-rubber", "emoji": "🌳",
                   "unit": "share of the hex", "format": "pct", "scale": "linear", "higher_is": "neutral",
                   "ramp": ["#f3efe2", "#e8dcc2", "#cdb48a", "#a7855a", "#76583a", "#46331f"], "source": "rubber",
                   "description": "Share of each hex planted with rubber (Wang et al. 2023, 10 m satellite map of 2021).",
                   "note": "Rubber looks much like forest from space: treat this as a good estimate.",
                   "domain": [0, 0.6], "values": pl["rubber"]})

    tl = load_interim("_timeline")["state_lenses"]
    STATE_LENS = {
        "wages": ("prosperity", "Wages", "l-income", "💼", "median monthly wage of employees, RM (constant prices)", "usd", "good", R_WEALTH,
                  "Median monthly salaries & wages of employees in each state, in constant prices (DOSM Salaries & Wages Survey)."),
        "doctors": ("life", "Doctors", "l-life", "🩺", "doctors per 10,000 people", "float", "good", R_TEAL,
                    "Doctors per 10,000 residents in each state (Ministry of Health staff ÷ DOSM population)."),
        "deaths": ("people", "Death rate", "l-life", "🕯️", "deaths per 1,000 people", "float", "neutral", R_AGE,
                   "Deaths per 1,000 people in each state (DOSM vital statistics). Older populations have higher rates."),
        "treated_water": ("life", "Treated water", "l-water", "🚰", "share of living quarters with treated water", "pct", "good", R_BLUE,
                          "Share of living quarters supplied with treated water in each state (SPAN / DOSM)."),
    }
    STATE_LENS["basket"] = ("prosperity", "Cost of living", "l-home", "🧺", "RM for a basket of 20 everyday items", "usd", "bad", R_BAD,
                            "What a fixed basket of 20 everyday foods and groceries costs in each district (PriceCatcher, KPDN; "
                            "district median prices in June).")
    for mid, (grp, name, icon, emoji, unit, fmt, higher, ramp, desc) in STATE_LENS.items():
        t = tl.get(mid)
        if not t:
            continue
        lenses.append({"id": mid, "group": grp, "name": name, "icon": icon, "emoji": emoji, "unit": unit, "format": fmt,
                       "scale": "linear", "higher_is": higher, "ramp": ramp,
                       "source": "dgm_pricecatcher" if mid == "basket" else "dgm_state",
                       "description": f"{desc} " + (f"June {t['year']}" if mid == "basket" else f"One figure per state, {t['year']}") +
                                      "; the timeline plays every year.",
                       "domain": t["domain"], "values": t["values"]})

    el = load_interim("_electoral")
    for level, prefix, label, src in (("parlimen", "p", "Parliament", "dgm_income"), ("dun", "n", "DUN", "dgm_electoral")):
        for m, (name, icon, emoji, ramp) in SEAT_LENSES.items():
            unit, fmt, higher, _ = el["measures"][m]
            seats = "parliament seat (P.001–P.222)" if level == "parlimen" else "state-assembly seat (DUN)"
            lenses.append({
                "id": f"{prefix}_{m}", "group": level, "name": f"{name} ({label})", "icon": icon, "emoji": emoji,
                "unit": unit, "format": fmt, "scale": "linear", "higher_is": higher, "ramp": globals()[ramp],
                "source": "dgm_electoral" if level == "dun" or m in ("spending", "gini") else
                          "dgm_labour" if m == "unemployment" else "dgm_income",
                "description": f"{name} by {seats}, DOSM {el['years'][level]}. Each hex shows the seats it covers, weighted by "
                               "population. The seat boundaries appear with this lens: point at a seat for its own figures.",
                "values": el["hex"][level][m],
            })

    for lens in lenses:
        if "domain" in lens:
            continue
        lens["domain"] = percentile_domain(lens["values"], lens["scale"] == "log")
        lens["description"] += DOMAIN_NOTE
    groups = [g for g in GROUPS if any(l["group"] == g["id"] for l in lenses)]
    write_web("lenses.json", {"vintage": f"DOSM {econ['year']} and latest surveys", "groups": groups, "lenses": lenses})
    print(f"    {len(lenses)} lenses")
