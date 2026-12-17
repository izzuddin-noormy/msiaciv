"""Rail flows: where Klang Valley rail passengers go, station to station.

Ridership (dgm_ridership) gives average daily trips between every pair of stations for the latest full year: Rapid
Rail (LRT, MRT, monorail) from Prasarana and KTM Komuter from KTMB. Station positions come from the operators' GTFS
Static feeds (rail_gtfs). Rapid Rail stations are matched by station code (the "KG16" in "KG16: Pasar Seni"), Komuter
stations by name (with the few spelling differences between the two files listed in KOMUTER_ALIASES).

transit.json: stations (map position, network, average daily entries and exits) and flows (the two directions of a
pair added together; pairs under MIN_DAILY trips a day are left out to keep the file small). Flows are drawn as
straight "desire lines" between stations, not along the track.
"""

from __future__ import annotations

import re
from collections import defaultdict

from ..core.geo import MapProjection
from ..core.store import load_interim, write_web

REQUIRES = ["_world", "dgm_ridership", "rail_gtfs"]
PRODUCES = ["transit.json"]

MIN_DAILY = 200
KOMUTER_ALIASES = {
    "pelabuhan klang selatan": "pel klang sel", "kampung dato harun": "kg dato harun", "kampung raja uda": "kg raja uda",
    "midvalley": "perhentian midvalley", "pulau sebang (tampin)": "pulau sebang/tampin",
    "bandar tasek selatan": "bdr tasek selatan", "jalan kastam": "jln kastam", "batu kentonmen": "batu kentomenn",
}


def build() -> None:
    world = load_interim("_world")
    p = world["projection"]
    proj = MapProjection(p["min_x"], p["max_y"], p["margin"], p.get("scale"))
    rid = load_interim("dgm_ridership")["data"]
    gt = load_interim("rail_gtfs")["data"]

    stations = {}  # key → {name, net, x, y}
    def code(c):  # "AG01" / "AG1" / "KG18A" → "AG1" / "AG1" / "KG18"
        m = re.match(r"([A-Z]+)0*(\d+)", c.upper())
        return f"{m.group(1)}{m.group(2)}" if m else c.upper()
    rr_by_code = {code(s["id"]): s for s in gt["rapidrail"]}
    rr_by_name = {s["name"].strip().lower(): s for s in gt["rapidrail"]}
    kt_by_name = {s["name"].lower(): s for s in gt["ktmb"]}

    def station(net, label):
        key = f"{net}:{label}"
        if key in stations:
            return key
        if net == "rapidrail":
            m = re.match(r"\s*([A-Z]{1,3}\d+)\s*:\s*(.+)", label)
            name = m.group(2).strip() if m else label
            s = (rr_by_code.get(code(m.group(1))) if m else None) or rr_by_name.get(name.lower())
        else:
            n = label.lower().strip()
            s = kt_by_name.get(KOMUTER_ALIASES.get(n, n))
            name = label
        if not s:
            stations[key] = None
            return key
        x, y = proj(s["lon"], s["lat"])
        stations[key] = {"name": name, "net": net, "line": s.get("route") or s.get("category") or "", "x": round(x, 2), "y": round(y, 2),
                         "out": 0.0, "in": 0.0}
        return key

    flows = defaultdict(float)
    dropped = defaultdict(int)
    for net in ("rapidrail", "komuter"):
        for o, d, v in rid[net]["pairs"]:
            a, b = station(net, o), station(net, d)
            if not stations.get(a) or not stations.get(b):
                dropped[net] += 1
                continue
            stations[a]["out"] += v
            stations[b]["in"] += v
            # same physical station on two lines (interchanges) shares no flow line
            if (stations[a]["x"], stations[a]["y"]) == (stations[b]["x"], stations[b]["y"]):
                continue
            flows[tuple(sorted((a, b)))] += v

    keys = [k for k, s in stations.items() if s]
    idx = {k: i for i, k in enumerate(keys)}
    out_st = [{"name": stations[k]["name"], "net": stations[k]["net"], "line": stations[k]["line"], "x": stations[k]["x"],
               "y": stations[k]["y"], "entries": round(stations[k]["out"]), "exits": round(stations[k]["in"])} for k in keys]
    out_fl = sorted(([idx[a], idx[b], round(v)] for (a, b), v in flows.items() if v >= MIN_DAILY), key=lambda f: -f[2])
    write_web("transit.json", {
        "years": {net: rid[net]["year"] for net in ("rapidrail", "komuter")},
        "stations": out_st, "flows": out_fl,
        "notes": "Average daily trips between stations (both directions added). Lines are straight between stations, not along the track.",
    })
    print(f"    {len(out_st)} stations, {len(out_fl)} flows ≥ {MIN_DAILY}/day; unmatched pairs {dict(dropped)}")
    lost = [k for k, s in stations.items() if s is None]
    if lost:
        print(f"    stations without coordinates: {', '.join(k.split(':', 1)[1] for k in lost[:20])}")
