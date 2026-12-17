"""Electoral seats: parliament (P.001–P.222) and state-assembly (DUN) constituencies.

DOSM publishes household income, spending, poverty, inequality, the labour force and population for every seat. This
builder places each seat on the hex map the way lenses.py places districts, and writes:

* `_electoral` (interim): per-hex values for each seat measure, for lenses.py to turn into lenses;
* electoral.json: every seat's figures and its boundary (projected to map units, simplified to ~0.4 km), for the
  seat-boundary layer and its tooltips, which find the seat under the pointer exactly, even where seats are far
  smaller than a 6 km hex (central Kuala Lumpur).

Hex values: each hex is sampled at the same 7 points as world.py. A seat's people are spread over its hexes in
proportion to its samples there (seats no sample hits go to the hex holding their centroid); a hex's value is the mean
of its seats weighted by those people. Seats are numbered by DOSM; the federal territories have no DUN.
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict

from ..core.geo import MapProjection, Shape, ShapeIndex
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, save_interim, write_web
from ..sources.datagovmy import table
from .world import HEX_RADIUS_KM, simplify

REQUIRES = ["_world", "dosm_geo", "dgm_population", "dgm_income", "dgm_labour", "dgm_electoral"]
PRODUCES = ["_electoral", "electoral.json"]

# measure → (unit, format, higher_is, digits)
MEASURES = {
    "income": ("median household income, RM / month", "usd", "good", 0),
    "spending": ("mean household spending, RM / month", "usd", "neutral", 0),
    "poverty": ("share of households in absolute poverty", "pct", "bad", 4),
    "gini": ("Gini coefficient of household income", "float", "bad", 3),
    "unemployment": ("share of the labour force", "pct", "bad", 4),
    "participation": ("labour force ÷ working-age population", "pct", "good", 4),
}


def latest(rows, key, value):
    """{key: (year, value)} keeping each key's latest year with a value."""
    out = {}
    for r in rows:
        v = value(r)
        if v is None:
            continue
        k, y = key(r), int(str(r["date"])[:4])
        if k not in out or y > out[k][0]:
            out[k] = (y, v)
    return out


def build() -> None:
    world = load_interim("_world")
    geo = load_interim("dosm_geo")
    pop_i, inc_i, lab_i, el_i = (load_interim(n) for n in ("dgm_population", "dgm_income", "dgm_labour", "dgm_electoral"))
    grid = HexGrid(**world["grid"])
    p = world["projection"]
    proj = MapProjection(p["min_x"], p["max_y"], p["margin"], p.get("scale"))
    owner = world["owner"]
    offsets = [(0.0, 0.0)] + [(0.6 * HEX_RADIUS_KM * math.cos(math.radians(60 * k - 30)),
                                0.6 * HEX_RADIUS_KM * math.sin(math.radians(60 * k - 30))) for k in range(6)]

    pc = lambda v: None if v is None else v / 100
    tot = lambda r: r.get("sex", "both") == "both" and r.get("age", "overall") == "overall" and r.get("ethnicity", "overall") == "overall"
    data = {
        "parlimen": {
            "population": latest([r for r in table(pop_i, "population_parlimen") if tot(r)], lambda r: (r["state"], r["parlimen"]), lambda r: r["population"] * 1000),
            "income": latest(table(inc_i, "hh_income_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: r["income_median"]),
            "poverty": latest(table(inc_i, "hh_poverty_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: pc(r["poverty_absolute"])),
            "spending": latest(table(el_i, "hh_expenditure_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: r["expenditure"]),
            "gini": latest(table(el_i, "hh_inequality_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: r["gini"]),
            "unemployment": latest(table(lab_i, "lfs_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: pc(r["u_rate"])),
            "participation": latest(table(lab_i, "lfs_parlimen"), lambda r: (r["state"], r["parlimen"]), lambda r: pc(r["p_rate"])),
        },
        "dun": {
            "population": latest([r for r in table(el_i, "population_dun") if tot(r)], lambda r: (r["state"], r["dun"]), lambda r: r["population"] * 1000),
            "income": latest(table(el_i, "hh_income_dun"), lambda r: (r["state"], r["dun"]), lambda r: r["income_median"]),
            "poverty": latest(table(el_i, "hh_poverty_dun"), lambda r: (r["state"], r["dun"]), lambda r: pc(r["poverty_absolute"])),
            "spending": latest(table(el_i, "hh_expenditure_dun"), lambda r: (r["state"], r["dun"]), lambda r: r["expenditure"]),
            "gini": latest(table(el_i, "hh_inequality_dun"), lambda r: (r["state"], r["dun"]), lambda r: r["gini"]),
            "unemployment": latest(table(el_i, "lfs_dun"), lambda r: (r["state"], r["dun"]), lambda r: pc(r["u_rate"])),
            "participation": latest(table(el_i, "lfs_dun"), lambda r: (r["state"], r["dun"]), lambda r: pc(r["p_rate"])),
        },
    }

    out_web, out_hex = {}, {}
    # Seat names differ slightly between the boundary files and the tables ("Tanjong"/"Tanjung", "Ba`Kelalan"/"Ba'kelalan")
    norm = lambda s: " ".join(str(s).replace("`", "'").replace("Tanjong", "Tanjung").split()).lower()
    for level in ("parlimen", "dun"):
        seats = geo[level]
        shapes = [Shape([[proj(lon, lat) for lon, lat in ring] for ring in s["rings"]]) for s in seats]
        idx = ShapeIndex(shapes, cell_km=60)
        # samples → seat
        hits = [[] for _ in range(grid.size)]
        total = Counter()
        for i in range(grid.size):
            if owner[i] < 0:
                continue
            cx, cy = grid.center(*grid.col_row(i))
            for dx, dy in offsets:
                k = idx.locate(cx + dx, cy + dy)
                if k >= 0:
                    hits[i].append(k)
                    total[k] += 1
        centroid_cell = {}
        for k, s in enumerate(shapes):
            if total[k]:
                continue
            pts = [pt for ring in s.rings for pt in ring] if hasattr(s, "rings") else []
            if pts:
                cx = sum(x for x, _ in pts) / len(pts)
                cy = sum(y for _, y in pts) / len(pts)
                c = grid.cell_at(cx, cy)
                if c >= 0 and owner[c] < 0:  # a coastal seat's centroid at sea: the nearest Malaysian hex
                    near = [j for j in grid.neighbours(c) if owner[j] >= 0]
                    c = near[0] if near else -1
                if c >= 0:
                    centroid_cell.setdefault(c, []).append(k)
        # values per seat
        lookup = {m: {(norm(st), norm(name)): v for (st, name), v in data[level][m].items()} for m in data[level]}
        recs = []
        missing = Counter()
        for k, s in enumerate(seats):
            key = (norm(s["state"]), norm(s["name"]))
            rec = {"code": s["code"], "name": s["name"], "state": s["state"]}
            if level == "dun":
                rec["parlimen"] = s.get("parlimen")
            for m in data[level]:
                yv = lookup[m].get(key)
                if yv:
                    rec[m] = round(yv[1], MEASURES.get(m, (0, 0, 0, 0))[3]) if m != "population" else round(yv[1])
                    rec.setdefault("years", {})[m] = yv[0]
                else:
                    missing[m] += 1
            ring_out = []
            for ring in shapes[k].rings:
                sp = simplify(ring, 0.4 * (25 / 6)) if len(ring) > 8 else ring
                if len(sp) >= 3:
                    ring_out.append([round(c, 1) for pt in sp for c in pt])
            rec["rings"] = ring_out
            recs.append(rec)
        if any(missing.values()):
            print(f"    {level}: seats without a figure: {dict(missing)}")
        # hex values: population-weighted mean of seats in the hex
        hexvals = {}
        for m in MEASURES:
            vals = [None] * grid.size
            for i in range(grid.size):
                parts = [(k, n / total[k]) for k, n in Counter(hits[i]).items()] + [(k, 1.0) for k in centroid_cell.get(i, [])]
                s_ = w_ = 0.0
                for k, sh in parts:
                    v, pop = recs[k].get(m), recs[k].get("population") or 0
                    if v is None or not pop:
                        continue
                    s_ += v * pop * sh
                    w_ += pop * sh
                if w_:
                    vals[i] = round(s_ / w_, MEASURES[m][3])
            hexvals[m] = vals
        out_hex[level] = hexvals
        years = Counter(y for r in recs for y in (r.get("years") or {}).values())
        out_web[level] = {"seats": recs, "latest_year": max(years) if years else None}
        print(f"    {level}: {len(recs)} seats, {sum(1 for r in recs if 'income' in r)} with income; years {dict(years)}")

    save_interim("_electoral", {"hex": out_hex, "measures": MEASURES,
                                "years": {lv: out_web[lv]["latest_year"] for lv in out_web}})
    write_web("electoral.json", {
        "levels": out_web,
        "measures": {m: {"unit": u, "format": f, "higher_is": h} for m, (u, f, h, _) in MEASURES.items()},
        "notes": "DOSM figures by parliament (P) and state-assembly (N) seat; boundaries from DOSM data-open.",
    })
