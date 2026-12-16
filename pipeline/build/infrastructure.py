"""Tile improvements: expressways, major roads and railroads rasterised onto hex links (usaciv's method).

Lines are never shipped as polylines. Each Natural Earth 1:10m line is sampled every SAMPLE_KM (map units) along its
length, each sample is mapped to its hex, and every step between two cells becomes a link between neighbouring cells.
The browser draws a link as a road or rail segment from hex centre to hex centre.

Malaysian roads in Natural Earth carry no route level, so class 0 is every road Natural Earth types as a major
highway, marks as an expressway or ranks 3 or less, and class 1 the secondary highways and roads ranked 4–5. Links that touch foreign land are dropped
(Natural Earth's Asian roads carry no country). Ports and airports: data.gov.my has no port-tonnage or airport
table with locations, so none are drawn.
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict
from pathlib import Path

from ..core.geo import MapProjection, Shape, ShapeIndex
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, load_interim_payload, write_web

REQUIRES = ["_world", "natural_earth_roads", "natural_earth"]
PRODUCES = ["infrastructure.json"]

SAMPLE_KM = 8.0  # map units (~2 km)
RAIL_MAX_SCALERANK = 9
RAIL_MAIN_SCALERANK = 7
ROAD_CLASSES = [{"id": "interstate", "name": "Expressway"}, {"id": "major", "name": "Major road"}]
RAIL_TIERS = [{"id": "main", "name": "Main line"}, {"id": "secondary", "name": "Branch line"}]
RULES = {
    "roads": "Natural Earth 1:10m roads in Malaysia, sampled every ~2 km and snapped to hex-centre links. Class 0: "
             "every road Natural Earth types as a major highway or marks as an expressway (the North–South Expressway, "
             "the East Coast Expressway, the Pan Borneo Highway…). Class 1: secondary highways. Map art, not statistics.",
    "rail": "Natural Earth 1:10m railroads (the KTM west-coast and east-coast lines and the Sabah railway), snapped to "
            "hex-centre links. Lines in Thailand, Singapore and Indonesia are clipped.",
    "ports": "Not drawn: data.gov.my has no port table with locations.",
    "airports": "Not drawn: data.gov.my has no airport table with locations.",
}

# ------------------------------------------------------------------ hex helpers


def _axial(grid: HexGrid, cell: int) -> tuple[int, int]:
    col, row = grid.col_row(cell)
    return col - (row - (row & 1)) // 2, row


def _from_axial(grid: HexGrid, q: int, r: int) -> int:
    col = q + (r - (r & 1)) // 2
    if 0 <= col < grid.cols and 0 <= r < grid.rows:
        return grid.index(col, r)
    return -1


def hex_distance(grid: HexGrid, a: int, b: int) -> int:
    (q1, r1), (q2, r2) = _axial(grid, a), _axial(grid, b)
    return (abs(q1 - q2) + abs(r1 - r2) + abs((q1 + r1) - (q2 + r2))) // 2


def hex_walk(grid: HexGrid, a: int, b: int) -> list[int]:
    """Cells on the hex line from a to b, both included (cube lerp with a tiny nudge to break ties)."""
    n = hex_distance(grid, a, b)
    if n <= 1:
        return [a, b] if a != b else [a]
    (q1, r1), (q2, r2) = _axial(grid, a), _axial(grid, b)
    out = []
    for i in range(n + 1):
        t = i / n
        x = q1 + (q2 - q1) * t + 1e-6
        z = r1 + (r2 - r1) * t + 1e-6
        y = -x - z
        rx, ry, rz = round(x), round(y), round(z)
        dx, dy, dz = abs(rx - x), abs(ry - y), abs(rz - z)
        if dx > dy and dx > dz:
            rx = -ry - rz
        elif dy <= dz:
            rz = -rx - ry
        c = _from_axial(grid, rx, rz)
        if c >= 0 and (not out or out[-1] != c):
            out.append(c)
    return out


def sample_cells(grid: HexGrid, pts: list[tuple[float, float]], keep=None) -> list[list[int]]:
    """Runs of distinct consecutive cells along a projected line, sampled every SAMPLE_KM. `keep(x, y)` False
    breaks the run (the sample is dropped)."""
    runs, run = [], []

    def add(x, y):
        nonlocal run
        if keep is not None and not keep(x, y):
            if len(run) > 1:
                runs.append(run)
            run = []
            return
        c = grid.cell_at(x, y)
        if c < 0:
            return
        if not run or run[-1] != c:
            run.append(c)

    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        steps = max(1, math.ceil(math.hypot(x1 - x0, y1 - y0) / SAMPLE_KM))
        for i in range(steps):
            t = i / steps
            add(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
    if pts:
        add(*pts[-1])
    if len(run) > 1:
        runs.append(run)
    return runs


def straighten(grid: HexGrid, run: list[int]) -> list[int]:
    """Drop detour cells: where the cells before and after a cell are neighbours themselves, the line only clipped
    that cell's corner. Without this, a road running along a row boundary zigzags between two rows."""
    out = []
    for c in run:
        while len(out) >= 2 and c in grid.neighbours(out[-2]):
            out.pop()
        if not out or out[-1] != c:
            out.append(c)
    return out


def links_of(grid: HexGrid, run: list[int]) -> list[tuple[int, int]]:
    out = []
    run = straighten(grid, [c for path in ([run[0]], *(hex_walk(grid, a, b)[1:] for a, b in zip(run, run[1:])))
                            for c in path])
    for a, b in zip(run, run[1:]):
        path = hex_walk(grid, a, b)
        for u, v in zip(path, path[1:]):
            if u != v:
                out.append((u, v) if u < v else (v, u))
    return out


# ------------------------------------------------------------------ roads and rail



def build_roads(grid, proj, owner, ne):
    cls_of = defaultdict(lambda: 9)
    names = defaultdict(Counter)
    for f in ne["roads"]:
        sr = f["scalerank"] if f["scalerank"] is not None else 99
        major = f["type"] in ("Major Highway", "Beltway") or f["expressway"] or sr <= 3
        secondary = f["type"] == "Secondary Highway" or sr <= 5
        if not (major or secondary):
            continue
        cls = 0 if major else 1
        name = f["name"]
        for line in f["lines"]:
            pts = [proj(lon, lat) for lon, lat in line]
            for run in sample_cells(grid, pts):
                for a, b in links_of(grid, run):
                    if owner[a] < 0 and owner[b] < 0:
                        continue
                    if owner[a] == -2 or owner[b] == -2:
                        continue
                    if cls < cls_of[(a, b)]:
                        cls_of[(a, b)] = cls
                        names[(a, b)].clear()
                    if cls == cls_of[(a, b)] and name:
                        names[(a, b)][name] += 1
    return [[a, b, cls, (names[(a, b)].most_common(1)[0][0] if names[(a, b)] else None)] for (a, b), cls in sorted(cls_of.items())]


def build_rail(grid, proj, owner, ne, foreign_idx):
    tier_of = {}

    def keep(x, y):
        return foreign_idx.locate(x, y) < 0

    for f in ne["rail"]:
        sr = f["scalerank"] if f["scalerank"] is not None else 99
        if sr > RAIL_MAX_SCALERANK:
            continue
        tier = 0 if sr <= RAIL_MAIN_SCALERANK else 1
        for line in f["lines"]:
            pts = [proj(lon, lat) for lon, lat in line]
            for run in sample_cells(grid, pts, keep):
                for a, b in links_of(grid, run):
                    if owner[a] == -2 or owner[b] == -2 or (owner[a] < 0 and owner[b] < 0):
                        continue
                    tier_of[(a, b)] = min(tier, tier_of.get((a, b), 9))
    return [[a, b, t] for (a, b), t in sorted(tier_of.items())]


def build() -> None:
    world = load_interim("_world")
    grid, proj, owner = HexGrid(**world["grid"]), MapProjection(**world["projection"]), world["owner"]
    ne = load_interim("natural_earth_roads")
    foreign = load_interim("natural_earth")["countries"]
    foreign_idx = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in c["rings"]]) for c in foreign], cell_km=300)
    roads = build_roads(grid, proj, owner, ne)
    rail = build_rail(grid, proj, owner, ne, foreign_idx)
    ne_vintage = load_interim_payload("natural_earth_roads")["vintage"]
    write_web("infrastructure.json", {
        "version": 1, "vintage": {"roads": ne_vintage, "rail": ne_vintage, "ports": None, "airports": None},
        "sources": ["natural_earth_roads"], "rules": RULES, "road_classes": ROAD_CLASSES, "rail_tiers": RAIL_TIERS,
        "hubs": {}, "roads": roads, "rail": rail, "ports": [], "airports": [],
    })
    n0 = sum(1 for r in roads if r[2] == 0)
    print(f"    roads: {n0} expressway + {len(roads) - n0} major links; rail: {len(rail)} links")
