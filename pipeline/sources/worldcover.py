"""ESA WorldCover 2021 v200 land cover: the official 10 m class tiles from the AWS open-data bucket, read at ~1 km.

The tiles are 3×3° Cloud-Optimized GeoTIFFs. fetch() downloads every tile that touches the map window (all-ocean
tiles do not exist and are skipped); process() reads each tile's built-in overview at 0.01° (~1.1 km) with nearest
sampling, so pixels keep exact class codes, and mosaics them. Reading GeoTIFF needs `rasterio` (the only non-stdlib
dependency of the pipeline, used by this source alone): `uv run --with rasterio python -m pipeline process worldcover`.
"""

from __future__ import annotations

import math

from ..core import fetch as _fetch
from ..core.source import Source, SourceInfo

BASE = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map"
LON, LAT = (98.0, 121.0), (-1.0, 9.0)
DEG = 0.01  # ~1.1 km pixels in the interim

CLASSES = {
    10: ("t", "Tree cover"), 20: ("s", "Shrubland"), 30: ("g", "Grassland"), 40: ("c", "Cropland"),
    50: ("u", "Built-up"), 60: ("b", "Bare / sparse vegetation"), 70: ("i", "Snow and ice"),
    80: ("w", "Permanent water bodies"), 90: ("f", "Herbaceous wetland"), 95: ("m", "Mangroves"),
    100: ("o", "Moss and lichen"),
}


def tiles():
    out = []
    for la in range(int(math.floor(LAT[0] / 3) * 3), int(LAT[1]), 3):
        for lo in range(int(math.floor(LON[0] / 3) * 3), int(LON[1]), 3):
            ns = f"{'N' if la >= 0 else 'S'}{abs(la):02d}"
            ew = f"{'E' if lo >= 0 else 'W'}{abs(lo):03d}"
            out.append((la, lo, f"ESA_WorldCover_10m_2021_v200_{ns}{ew}_Map.tif"))
    return out


class WorldCover(Source):
    info = SourceInfo(
        id="worldcover",
        title="ESA WorldCover 2021 v200 (10 m land cover)",
        publisher="European Space Agency (ESA) WorldCover consortium, AWS Open Data",
        homepage="https://esa-worldcover.org/",
        license="CC BY 4.0. © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium",
        description="Global 10 m land cover from Sentinel-1 and -2 (2021). The official class tiles are read at "
        "~1 km (0.01°) from their overviews with nearest sampling, so every pixel keeps its exact class. Each hex's "
        "biome (rainforest, mangrove, farmland, built-up…) and its land-cover shares come from about 100 pixels "
        "sampled inside it. Oil palm and rubber estates are tree cover in WorldCover; the map's plantations come "
        "from DOSM agriculture GDP instead.",
        used_for=["Hex land cover (biomes)", "Forest / cropland / built-up shares"],
    )

    def fetch(self, force=False):
        got = 0
        for _, _, name in tiles():
            if (self.raw_dir / name).exists() and not force:
                got += 1
                continue
            if not self.offline and not _fetch.url_exists(f"{BASE}/{name}"):
                continue  # all-ocean tile: not published
            self.download(f"{BASE}/{name}", name, force=force, expect_binary=True)
            got += 1
        print(f"    {got} WorldCover tiles")

    def process(self):
        import numpy as np
        import rasterio
        from rasterio.enums import Resampling

        W, H = round((LON[1] - LON[0]) / DEG), round((LAT[1] - LAT[0]) / DEG)
        grid = np.zeros((H, W), dtype=np.uint8)
        used = []
        per = round(3 / DEG)
        for la, lo, name in tiles():
            p = self.raw_dir / name
            if not p.exists():
                continue
            with rasterio.open(p) as s:
                a = s.read(1, out_shape=(per, per), resampling=Resampling.nearest)
            # tile covers lon lo..lo+3, lat la..la+3 (row 0 = north)
            c0 = round((lo - LON[0]) / DEG)
            r0 = round((LAT[1] - (la + 3)) / DEG)
            rs, cs = max(0, -r0), max(0, -c0)
            re_, ce = min(per, H - r0), min(per, W - c0)
            if re_ > rs and ce > cs:
                grid[r0 + rs:r0 + re_, c0 + cs:c0 + ce] = a[rs:re_, cs:ce]
                used.append(name)
        lut = {code: ch for code, (ch, _) in CLASSES.items()}
        table = np.array([ord(lut.get(v, ".")) for v in range(256)], dtype=np.uint8)
        chars = table[grid]
        rows = [r.tobytes().decode("ascii") for r in chars]
        legend = {ch: code for code, (ch, _) in CLASSES.items()}
        legend["."] = 0
        print(f"    mosaic {W}×{H} from {len(used)} tiles")
        return {
            "vintage": "ESA WorldCover 2021 v200, read at 0.01°",
            "_files": used,
            "lon0": LON[0], "lat0": LAT[1], "deg": DEG,  # pixel (0,0) top-left corner
            "cols": W, "rows_n": H,
            "legend": legend,
            "classes": {code: name for code, (_, name) in CLASSES.items()},
            "rows": rows,
        }
