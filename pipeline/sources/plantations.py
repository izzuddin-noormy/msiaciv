"""Oil palm and rubber plantations (satellite maps) and palm oil mills with their owners.

None of these is on data.gov.my: MPOB and the Malaysian Rubber Board publish totals by state only, and estate
boundaries with owners are not open. So the map uses:

* OilPalm — Descals et al. (2024), global oil palm extent 2021 at 10 m, industrial vs smallholder (Zenodo
  10.5281/zenodo.13379129, CC BY 4.0).
* Rubber — Wang et al. (2023, Nature), rubber plantations in Southeast Asia 2021 at 10 m (Zenodo
  10.5281/zenodo.8425153, CC BY 4.0).
* Mills — P&G's published palm oil mill list (October 2026): mill name, parent company, RSPO status and GPS
  coordinates, as RSPO requires its members to disclose. Only mills that P&G lists are shown.

Both rasters are read with `rasterio` (like WorldCover) at ~100 m and summed into 0.01° (~1.1 km) cells, stored as
the share of each cell in each class. The mill PDF is read with `pdftotext` (poppler-utils).
"""

from __future__ import annotations

import re
import subprocess
import zipfile

from ..core.source import Source, SourceInfo

LON, LAT = (98.0, 121.0), (-1.0, 9.0)
DEG = 0.01
UA_NOTE = "Downloaded with the pipeline's own user agent (msiaciv/0.1)."


def _share_rows(arr) -> list[str]:
    """0..1 floats → one char per cell: '0'..'Z' in 2% steps ('0' = none, 'z' = 100%)."""
    import numpy as np
    q = np.clip(np.rint(arr * 50), 0, 50).astype(np.uint8) + 48  # '0'..'b'
    return [r.tobytes().decode("ascii") for r in q]


def _accumulate(tifs, classes: dict[int, str], step: int = 10):
    """Shares of each class per 0.01° cell from 10 m EPSG:4326 tiles, sampling every `step`-th pixel (~100 m)."""
    import numpy as np
    import rasterio
    from rasterio.enums import Resampling

    W, H = round((LON[1] - LON[0]) / DEG), round((LAT[1] - LAT[0]) / DEG)
    tot = np.zeros(H * W, dtype=np.int64)
    cnt = {k: np.zeros(H * W, dtype=np.int64) for k in classes}
    used = []
    for path in tifs:
        with rasterio.open(path) as s:
            b = s.bounds
            if b.right <= LON[0] or b.left >= LON[1] or b.top <= LAT[0] or b.bottom >= LAT[1]:
                continue
            h, w = max(1, s.height // step), max(1, s.width // step)
            a = s.read(1, out_shape=(h, w), resampling=Resampling.nearest)
            ys = b.top - (np.arange(h) + 0.5) * (b.top - b.bottom) / h
            xs = b.left + (np.arange(w) + 0.5) * (b.right - b.left) / w
        r = np.floor((LAT[1] - ys) / DEG).astype(np.int64)
        c = np.floor((xs - LON[0]) / DEG).astype(np.int64)
        rr, cc = np.meshgrid(r, c, indexing="ij")
        ok = (rr >= 0) & (rr < H) & (cc >= 0) & (cc < W)
        idx = (rr * W + cc)[ok]
        vals = a[ok]
        tot += np.bincount(idx, minlength=H * W)
        for k in classes:
            cnt[k] += np.bincount(idx[vals == k], minlength=H * W)
        used.append(path)
    shares = {name: (cnt[k] / np.maximum(tot, 1)).reshape(H, W) for k, name in classes.items()}
    return W, H, shares, used


class OilPalm(Source):
    info = SourceInfo(
        id="oilpalm",
        title="Global oil palm extent 2021, industrial and smallholder (10 m)",
        publisher="Descals et al. 2024, Earth System Science Data (CREAF / Joint Research Centre), Zenodo",
        homepage="https://doi.org/10.5281/zenodo.13379129",
        license="CC BY 4.0. Descals, A. et al. (2024) Global mapping of oil palm planting year from 1990 to 2021, ESSD 16, 5111–5129",
        description="Closed-canopy oil palm mapped from Sentinel-1 with a deep-learning model, split into industrial "
        "plantations (estates, including FELDA-type schemes) and smallholdings. Read at ~100 m and summed into ~1 km "
        "cells. Smallholdings are harder to map (about 72% accuracy, against 91% for industrial plantations).",
        used_for=["Oil palm plantations on the map", "Oil palm lens"],
    )
    FILE = "GlobalOilPalm_OP-extent.zip"

    def fetch(self, force=False):
        self.download(f"https://zenodo.org/api/records/13379129/files/{self.FILE}/content", self.FILE, force=force,
                      expect_binary=True)

    def process(self):
        z = self.raw_dir / self.FILE
        with zipfile.ZipFile(z) as zf:
            names = [n for n in zf.namelist() if n.endswith(".tif")]
        tifs = [f"/vsizip/{z}/{n}" for n in names]
        W, H, sh, used = _accumulate(tifs, {1: "industrial", 2: "smallholder"})
        print(f"    oil palm: {len(used)} tiles in the window")
        return {"vintage": "Oil palm extent 2021 (v1.2)", "_files": [self.FILE], "lon0": LON[0], "lat0": LAT[1],
                "deg": DEG, "cols": W, "rows_n": H, "encoding": "chr(48 + round(share*50))",
                "industrial": _share_rows(sh["industrial"]), "smallholder": _share_rows(sh["smallholder"])}


class Rubber(Source):
    info = SourceInfo(
        id="rubber",
        title="Rubber plantations in Southeast Asia, 2021 (10 m)",
        publisher="Wang et al. 2023, Nature (Royal Botanic Garden Edinburgh and partners), Zenodo",
        homepage="https://doi.org/10.5281/zenodo.8425153",
        license="CC BY 4.0. Wang, Y. et al. (2023) High-resolution maps show that rubber causes substantial deforestation, Nature 623, 340–346",
        description="Rubber plantations in 2021 mapped from Sentinel-1 and -2 and the seasonal leaf fall of rubber "
        "trees. Read at ~200 m and summed into ~1 km cells. Rubber looks much like forest from space, so treat the "
        "map as a good estimate. Over 90% of Malaysia's rubber area is smallholdings (Malaysian Rubber Board).",
        used_for=["Rubber plantations on the map", "Rubber lens"],
    )
    FILE = "WangEtAl_Nature.zip"

    def fetch(self, force=False):
        self.download(f"https://zenodo.org/api/records/8425153/files/{self.FILE}/content", self.FILE, force=force,
                      expect_binary=True)

    def process(self):
        z = self.raw_dir / self.FILE
        with zipfile.ZipFile(z) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".tif") and "rubber" in n.lower() and "defor" not in n.lower()]
        tifs = [f"/vsizip/{z}/{n}" for n in names]
        W, H, sh, used = _accumulate(tifs, {1: "rubber"}, step=20)
        print(f"    rubber: {len(used)} of {len(names)} rasters in the window")
        return {"vintage": "Rubber 2021 (v1.0)", "_files": [self.FILE], "lon0": LON[0], "lat0": LAT[1], "deg": DEG,
                "cols": W, "rows_n": H, "encoding": "chr(48 + round(share*50))", "rubber": _share_rows(sh["rubber"])}


# Parent company → owner group (for the plaque). First match wins; anything else keeps its own cleaned name.
GROUPS = [
    (r"SD Guthrie|Sime Darby", "SD Guthrie"),
    (r"\bFGV\b|Felda", "FGV"),
    (r"\bIOI\b|Pamol", "IOI"),
    (r"\bKLK\b|Kuala Lumpur Kepong", "KLK"),
    (r"PPB Oil Palms|Wilmar", "Wilmar (PPB)"),
    (r"Genting", "Genting"),
    (r"FELCRA", "FELCRA"),
    (r"Hap Seng|Jeroco", "Hap Seng"),
    (r"United Plantations", "United Plantations"),
    (r"Boustead", "Boustead"),
    (r"\bTHP\b|TH Plantations", "TH Plantations"),
    (r"Mahamurni|Johor Plantations|Kulim", "Johor Plantations"),
    (r"Sarawak Oil Palms|\bSOP\b", "Sarawak Oil Palms"),
    (r"\bTSH\b", "TSH"),
    (r"\bIJM\b", "IJM"),
    (r"Ta Ann", "Ta Ann"),
    (r"Kwantas", "Kwantas"),
    (r"Kim Loong", "Kim Loong"),
    (r"\bQL\b", "QL Resources"),
    (r"\bTDM\b", "TDM"),
    (r"RISDA", "RISDA"),
    (r"Jaya Tiasa", "Jaya Tiasa"),
]
RSPO_CODES = re.compile(r"^(IP|MB|SG|IP;MB|IP;SG|MB;SG|IP;MB;SG)?$")


def owner_group(parent: str | None, name: str) -> tuple[str | None, str | None]:
    text = f"{parent or ''} {name}"
    for pat, g in GROUPS:
        if re.search(pat, text, re.I):
            return g, g
    if not parent:
        return None, None
    clean = re.sub(r"\((?:M|Malaysia|Sabah|Sarawak|SOU \d+|related company)\)", "", parent, flags=re.I)
    clean = re.sub(r"\b(Sdn\.? Bhd\.?|Berhad|Bhd\.?|Incorporated)\b", "", clean, flags=re.I)
    clean = re.sub(r"\s{2,}", " ", clean).strip(" -,.")
    return clean or None, (clean[:22] + "…") if clean and len(clean) > 23 else clean


class Mills(Source):
    info = SourceInfo(
        id="mills",
        title="Palm oil mills with parent companies (P&G published mill list, October 2026)",
        publisher="Procter & Gamble, under the RSPO mill-disclosure requirement",
        homepage="https://us.pg.com/policies-and-practices/sustainable-palm-oil/",
        license="Published for transparency by the company; facts (mill names, owners, coordinates) reused with credit",
        description="Every Malaysian palm oil mill in P&G's global mill list: mill name, parent company, RSPO supply "
        "model and GPS coordinates (Universal Mill List id where one exists). Owners are grouped (e.g. every 'SD "
        "Guthrie Berhad … (SOU 28)' unit is SD Guthrie). Mills outside P&G's supply chain are not in the list.",
        used_for=["Palm oil mills on the map, labelled by owner group"],
    )
    URL = "https://s204.q4cdn.com/332108499/files/doc_downloads/2026/10/P-G-PALM-OIL-MILL-LIST_GLOBAL_OCT2026.pdf"
    FILE = "PG_palm_oil_mill_list_2026-10.pdf"

    def fetch(self, force=False):
        self.download(self.URL, self.FILE, force=force, expect_binary=True)

    def process(self):
        txt = subprocess.run(["pdftotext", "-layout", str(self.raw_dir / self.FILE), "-"], capture_output=True,
                             text=True, check=True).stdout
        rx = re.compile(r"^\s*(\d+)\s+(PO\d+|No UML ID)\s+(.+?)\s{2,}(.+?)\s{2,}(?:([A-Z]{2}(?:;[A-Z]{2})*)\s+)?"
                        r"(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+Malaysia")
        mills, seen = [], set()
        for ln in txt.splitlines():
            if "Malaysia" not in ln or not (m := rx.match(ln)):
                continue
            _, uml, name, parent, rspo, lat, lon = m.groups()
            name, parent = name.strip(), parent.strip()
            if RSPO_CODES.match(parent):  # an empty owner cell: the RSPO column slid left
                rspo, parent = parent or rspo, None
            key = (round(float(lat), 3), round(float(lon), 3), name.lower())
            if key in seen:
                continue
            seen.add(key)
            group, short = owner_group(parent, name)
            mills.append({"uml": None if uml.startswith("No") else uml, "name": name, "parent": parent,
                          "group": group, "group_short": short, "rspo": bool(rspo),
                          "lat": float(lat), "lon": float(lon)})
        print(f"    {len(mills)} Malaysian mills, {sum(1 for x in mills if not x['group'])} without an owner")
        return {"vintage": "P&G palm oil mill list, October 2026", "_files": [self.FILE], "mills": mills}
