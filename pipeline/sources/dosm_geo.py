"""Official boundaries from DOSM: states, administrative districts, parliament and state seats."""

from ..core.geo import geojson_rings, load_geojson
from ..core.source import Source, SourceInfo

COMMIT = "21a78e98efd4cd9b022a27a1bf67d167076b7591"  # dosm-malaysia/data-open, pinned so sha256 can't change
BASE = f"https://raw.githubusercontent.com/dosm-malaysia/data-open/{COMMIT}/datasets/geodata"
FILES = {
    "states": "administrative_1_state.geojson",
    "districts": "administrative_2_district.geojson",
    "parlimen": "electoral_0_parlimen.geojson",
    "dun": "electoral_1_dun.geojson",
}

# DOSM state codes → short codes used in URLs and labels.
ABBR = {
    1: "JHR", 2: "KDH", 3: "KTN", 4: "MLK", 5: "NSN", 6: "PHG", 7: "PNG", 8: "PRK", 9: "PLS", 10: "SGR",
    11: "TRG", 12: "SBH", 13: "SWK", 14: "KUL", 15: "LBN", 16: "PJY",
}


class DosmGeo(Source):
    info = SourceInfo(
        id="dosm_geo",
        title="Administrative and electoral boundaries (GeoJSON)",
        publisher="Department of Statistics Malaysia (DOSM), OpenDOSM",
        homepage="https://github.com/dosm-malaysia/data-open/tree/main/datasets/geodata",
        license="Creative Commons Attribution 4.0 (CC BY 4.0)",
        description="Outlines of the 16 states and federal territories, the 160 administrative districts, the 222 "
        "parliamentary constituencies and the 600 state assembly (DUN) seats, as published by DOSM for its "
        f"Kawasanku dashboard. Pinned to commit {COMMIT[:7]}.",
        used_for=["Land vs. sea", "State borders", "District lookup for every hex", "Parliament seats"],
    )

    def fetch(self, force=False):
        for name in FILES.values():
            self.download(f"{BASE}/{name}", name, force=force)

    def process(self):
        f = {k: load_geojson(self.raw_dir / v) for k, v in FILES.items()}
        states = [
            {"code": p["code_state"], "abbr": ABBR[p["code_state"]], "name": p["state"], "rings": geojson_rings(x["geometry"])}
            for x in f["states"] for p in [x["properties"]]
        ]
        districts = [
            {"code": p["code_state_district"], "state_code": p["code_state"], "state": p["state"], "name": p["district"],
             "rings": geojson_rings(x["geometry"])}
            for x in f["districts"] for p in [x["properties"]]
        ]
        parlimen = [
            {"code": p["code_parlimen"], "state_code": p["code_state"], "state": p["state"], "name": p["parlimen"],
             "rings": geojson_rings(x["geometry"])}
            for x in f["parlimen"] for p in [x["properties"]]
        ]
        dun = [
            {"code": p.get("code_dun"), "state_code": p["code_state"], "state": p["state"], "name": p.get("dun"),
             "parlimen": p.get("parlimen"), "rings": geojson_rings(x["geometry"])}
            for x in f["dun"] for p in [x["properties"]]
        ]
        print(f"    {len(states)} states, {len(districts)} districts, {len(parlimen)} parlimen, {len(dun)} DUN")
        return {"vintage": f"DOSM data-open @{COMMIT[:7]}", "_files": list(FILES.values()),
                "states": states, "districts": districts, "parlimen": parlimen, "dun": dun}
