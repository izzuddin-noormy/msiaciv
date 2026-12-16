"""Wonders: World Heritage sites and parks, the research universities, and national landmarks.

data.gov.my has no table of parks, heritage sites or landmarks with locations, so (like usaciv's landmarks) these
are curated by rules written into the file. Universities are the Ministry of Higher Education's five research
universities, ranked by academic staff (MOHE, lecturers_uni). Positions are each site's own coordinates.
"""

from __future__ import annotations

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web
from ..sources.datagovmy import table
from .economy import year_of
from .mapkit import nearest_land
from .universities import RESEARCH_UNIVERSITIES

REQUIRES = ["_world", "_economy", "dgm_education"]
PRODUCES = ["wonders.json"]

# (id, name, short, kind, lon, lat, area_km2, note)
PARKS = [
    ("kinabalu", "Kinabalu Park", "Kinabalu", "natural", 116.56, 6.08, 754, "UNESCO World Heritage Site (2000); Mount Kinabalu, 4,095 m"),
    ("mulu", "Gunung Mulu National Park", "Gunung Mulu", "natural", 114.92, 4.05, 529, "UNESCO World Heritage Site (2000); karst caves"),
    ("niah", "Niah National Park", "Niah Caves", "natural", 113.78, 3.81, 31, "UNESCO World Heritage Site (2024): the Niah Caves archaeological heritage"),
    ("taman-negara", "Taman Negara National Park", "Taman Negara", "natural", 102.40, 4.55, 4343, "Malaysia's largest national park (Pahang, Kelantan, Terengganu)"),
    ("endau-rompin", "Endau-Rompin National Park", "Endau-Rompin", "natural", 103.20, 2.50, 870, "Lowland rainforest across Johor and Pahang"),
    ("belum", "Royal Belum State Park", "Royal Belum", "natural", 101.45, 5.60, 1175, "Belum-Temengor rainforest, Perak"),
    ("danum", "Danum Valley Conservation Area", "Danum Valley", "natural", 117.70, 4.96, 438, "Primary lowland dipterocarp forest, Sabah"),
    ("bako", "Bako National Park", "Bako", "coastal", 110.45, 1.72, 27, "Sarawak's oldest national park (1957)"),
    ("langkawi", "Langkawi UNESCO Global Geopark", "Langkawi Geopark", "coastal", 99.86, 6.40, 478, "UNESCO Global Geopark (2007)"),
]
LANDMARKS = [
    ("melaka", "Historic City of Melaka", "Melaka", "monument", 102.250, 2.195, "UNESCO World Heritage Site (2008, with George Town)"),
    ("george-town", "Historic City of George Town", "George Town", "monument", 100.338, 5.415, "UNESCO World Heritage Site (2008, with Melaka)"),
    ("lenggong", "Archaeological Heritage of the Lenggong Valley", "Lenggong Valley", "monument", 100.970, 5.100, "UNESCO World Heritage Site (2012)"),
    ("petronas", "Petronas Twin Towers", "Petronas Towers", "landmark", 101.712, 3.158, "452 m, the world's tallest buildings 1998–2004"),
    ("merdeka118", "Merdeka 118", "Merdeka 118", "landmark", 101.701, 3.141, "679 m, Malaysia's tallest building (2023)"),
    ("sultan-abdul-samad", "Sultan Abdul Samad Building", "Sultan Abdul Samad", "landmark", 101.694, 3.149, "Facing Dataran Merdeka, where independence was proclaimed in 1957"),
    ("batu-caves", "Batu Caves", "Batu Caves", "landmark", 101.684, 3.238, "Limestone temple caves, Selangor"),
    ("perdana-putra", "Perdana Putra, Putrajaya", "Putrajaya", "landmark", 101.690, 2.936, "Seat of the Prime Minister's Office"),
]
UNI_POS = {
    "Universiti Malaya (UM)": (101.656, 3.121), "Universiti Kebangsaan Malaysia (UKM)": (101.779, 2.930),
    "Universiti Putra Malaysia (UPM)": (101.713, 3.001), "Universiti Sains Malaysia (USM)": (100.303, 5.356),
    "Universiti Teknologi Malaysia (UTM)": (103.639, 1.559),
}
RULES = [
    {"id": "national_park", "kind": "natural", "kinds": ["natural", "coastal"], "curated": True,
     "text": "Malaysia's natural World Heritage Sites (Kinabalu, Gunung Mulu, Niah), its UNESCO Global Geopark "
             "(Langkawi) and its largest national and state parks. Hand-picked; data.gov.my publishes no park table."},
    {"id": "research_university", "kind": "university", "curated": False,
     "text": "The five research universities designated by the Ministry of Higher Education, ranked by academic staff "
             "(MOHE, data.gov.my lecturers_uni, latest year)."},
    {"id": "landmark", "kind": "landmark", "kinds": ["monument", "landmark"], "curated": True,
     "text": "The cultural World Heritage Sites (Melaka, George Town, Lenggong Valley) and a few national landmarks, "
             "hand-picked by this project and ranked alphabetically."},
]


def build() -> None:
    world = load_interim("_world")
    econ = load_interim("_economy")["districts"]
    grid, proj, owner = HexGrid(**world["grid"]), MapProjection(**world["projection"]), world["owner"]
    geoids, county = world["counties"], world["county"]
    abbr = {f: None for f in world["states"]}
    states_abbr = [econ[g]["state"] for g in geoids]

    def place(lon, lat):
        x, y = proj(lon, lat)
        c = grid.cell_at(x, y)
        if c < 0 or owner[c] < 0:
            c = nearest_land(grid, owner, max(c, 0), x, y, -1)
        k = county[c]
        g = geoids[k] if k >= 0 else None
        return {"x": round(x, 1), "y": round(y, 1), "cell": c, "county": g,
                "cbsa": econ[g]["cbsa"] if g else None, "state": econ[g]["state"] if g else None}

    out = []
    for r, (pid, name, short, kind, lon, lat, area, note) in enumerate(PARKS, 1):
        out.append({"id": f"park-{pid}", "name": name, "short": short, "kind": kind, "rule": "national_park",
                    "rank": r, "metrics": {"visits": None, "year": None, "area_km2": area, "unit_type": note},
                    **place(lon, lat), "cells": None, "curated": True})
    staff_rows = table(load_interim("dgm_education"), "lecturers_uni")
    uy = max(year_of(r["date"]) for r in staff_rows)
    staff = {r["university"]: r["staff"] for r in staff_rows
             if year_of(r["date"]) == uy and r["citizenship"] == "all" and r["sex"] == "both"}
    unis = sorted(RESEARCH_UNIVERSITIES, key=lambda u: -(staff.get(u) or 0))
    for r, u in enumerate(unis, 1):
        short = u[u.index("(") + 1:-1]
        out.append({"id": f"uni-{short.lower()}", "name": u[:u.index("(")].strip(), "short": short, "kind": "university",
                    "rule": "research_university", "rank": r,
                    "metrics": {"staff": staff.get(u), "year": uy, "rd_usd": None, "federal_usd": None,
                                "enrollment": None, "enrollment_year": None, "r1": True, "med_school": short in ("UM", "UKM", "USM", "UPM")},
                    **place(*UNI_POS[u]), "cells": None, "curated": False})
    for r, (lid, name, short, kind, lon, lat, note) in enumerate(sorted(LANDMARKS, key=lambda t: t[1]), 1):
        out.append({"id": f"lm-{lid}", "name": name, "short": short, "kind": kind, "rule": "landmark", "rank": r,
                    "metrics": {"note": note}, **place(lon, lat), "cells": None, "curated": True, "listed_as": name})
    write_web("wonders.json", {
        "version": 1, "vintage": {"universities": f"MOHE academic staff {uy}", "parks": "curated", "landmarks": "curated"},
        "sources": ["dgm_education"], "rules": RULES,
        "national": {"park_visits": None, "park_visits_year": None, "r1_universities": len(unis)},
        "wonders": out,
    })
    print(f"    {len(out)} wonders")
