"""Oil palm and rubber on the hexes, and palm oil mills placed on the map.

For every Malaysian hex, the share of its area that is industrial oil palm, smallholder oil palm and rubber is the
mean of the ~1 km cells (oilpalm / rubber interims) at the same lattice points world.py uses for land cover.
Resources: a hex is an oil palm site when oil palm covers at least PALM_MIN of it, a rubber site at RUBBER_MIN.
Mills go to infrastructure.json's `mills`, each on the hex at its coordinates (nearest land hex if offshore).
"""

from __future__ import annotations

import json
import math
from collections import Counter

from ..core.geo import MAP_SCALE, MapProjection
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA
from ..core.store import load_interim, save_interim, write_web
from .mapkit import nearest_land
from .world import COVER_STEP, HEX_RADIUS_KM, hex_lattice

REQUIRES = ["_world", "_economy", "oilpalm", "rubber", "mills", "infrastructure.json"]
PRODUCES = ["_plantations"]

PALM_MIN, RUBBER_MIN = 0.5, 0.2
MAJOR_GROUPS = 10


def _sampler(doc, key):
    rows, lon0, lat0, deg = doc[key], doc["lon0"], doc["lat0"], doc["deg"]
    nr, nc = len(rows), len(rows[0])

    def f(lon, lat):
        c, r = int((lon - lon0) / deg), int((lat0 - lat) / deg)
        return (ord(rows[r][c]) - 48) / 50 if 0 <= c < nc and 0 <= r < nr else 0.0
    return f


def build() -> None:
    world = load_interim("_world")
    econ = load_interim("_economy")["districts"]
    grid, proj, owner = HexGrid(**world["grid"]), MapProjection(**world["projection"]), world["owner"]
    geoids, county = world["counties"], world["county"]
    op, rb = load_interim("oilpalm"), load_interim("rubber")
    ind, sh, rub = _sampler(op, "industrial"), _sampler(op, "smallholder"), _sampler(rb, "rubber")
    lattice = hex_lattice(HEX_RADIUS_KM, COVER_STEP)
    hex_ha = 1.5 * math.sqrt(3) * (HEX_RADIUS_KM / MAP_SCALE) ** 2 * 100

    palm_ind, palm_sh, rubber = ([None] * grid.size for _ in range(3))
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        cx, cy = grid.center(*grid.col_row(i))
        a = b = c = 0.0
        for ox, oy in lattice:
            lon, lat = proj.inverse(cx + ox, cy + oy)
            a += ind(lon, lat)
            b += sh(lon, lat)
            c += rub(lon, lat)
        n = len(lattice)
        palm_ind[i], palm_sh[i], rubber[i] = round(a / n, 3), round(b / n, 3), round(c / n, 3)
    save_interim("_plantations", {"palm_industrial": palm_ind, "palm_smallholder": palm_sh, "rubber": rubber,
                                  "hex_ha": hex_ha, "palm_min": PALM_MIN, "rubber_min": RUBBER_MIN})
    land = [i for i in range(grid.size) if owner[i] >= 0]
    tp = sum((palm_ind[i] + palm_sh[i]) * hex_ha for i in land)
    tr = sum(rubber[i] * hex_ha for i in land)
    print(f"    oil palm on the map ≈ {tp / 1e6:.2f} Mha (industrial {sum(palm_ind[i] for i in land) * hex_ha / 1e6:.2f}), "
          f"rubber ≈ {tr / 1e6:.2f} Mha")

    # --- mills into infrastructure.json -------------------------------------------------------------
    mills = load_interim("mills")["mills"]
    rank = {g: r for r, (g, _) in enumerate(Counter(m["group"] for m in mills if m["group"]).most_common(), 1)}
    out = []
    for m in mills:
        x, y = proj(m["lon"], m["lat"])
        c = grid.cell_at(x, y)
        if c < 0:
            continue
        if owner[c] < 0:
            c = nearest_land(grid, owner, c, x, y, -1)
            if c < 0:
                continue
        if owner[c] == -2:
            continue  # a Malaysian mill whose point falls across the border: skip rather than draw it abroad
        k = county[c]
        g = geoids[k] if k >= 0 else None
        gr = rank.get(m["group"])
        out.append({**m, "group_rank": gr, "major": bool(gr and gr <= MAJOR_GROUPS), "x": round(x, 1), "y": round(y, 1),
                    "cell": c, "county": g, "cbsa": econ[g]["cbsa"] if g else None, "state": econ[g]["state"] if g else None,
                    "sources": ["P&G"]})
    infra = json.loads((WEB_DATA / "infrastructure.json").read_text())
    infra["mills"] = out
    infra["sources"] = sorted(set(infra.get("sources", [])) | {"mills"})
    infra["vintage"]["mills"] = load_interim("mills").get("vintage") if isinstance(load_interim("mills"), dict) else None
    infra["rules"]["mills"] = ("Every Malaysian palm oil mill in P&G's published mill list (October 2026), at its "
                               "GPS coordinates, labelled with its owner group. Mills outside that supply chain are "
                               "not shown, so the map undercounts independent mills.")
    write_web("infrastructure.json", infra)
    print(f"    {len(out)} mills on the map, {len(rank)} owner groups")
