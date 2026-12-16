"""ESA WorldCover 2021 land cover, rendered by the Terrascope WMS to a ~1 km grid and decoded here (stdlib only)."""

from __future__ import annotations

import struct
import zlib

from ..core.source import Source, SourceInfo

LAYER = "WORLDCOVER_2021_MAP"
LON, LAT = (98.0, 121.0), (-1.0, 9.0)
DEG = 0.01  # ~1.1 km pixels
W, H = round((LON[1] - LON[0]) / DEG), round((LAT[1] - LAT[0]) / DEG)
# Two tiles (WMS servers cap image size); west and east halves.
TILES = [(LON[0], (LON[0] + LON[1]) / 2), ((LON[0] + LON[1]) / 2, LON[1])]
URL = (
    "https://services.terrascope.be/wms/v2?service=WMS&version=1.1.1&request=GetMap&layers={layer}&styles="
    "&srs=EPSG:4326&bbox={x0},{y0},{x1},{y1}&width={w}&height={h}&format=image/png"
)

# WorldCover class → (official colour, one character for the interim rows)
CLASSES = {
    10: ("#006400", "t", "Tree cover"), 20: ("#ffbb22", "s", "Shrubland"), 30: ("#ffff4c", "g", "Grassland"),
    40: ("#f096ff", "c", "Cropland"), 50: ("#fa0000", "u", "Built-up"), 60: ("#b4b4b4", "b", "Bare / sparse vegetation"),
    70: ("#f0f0f0", "i", "Snow and ice"), 80: ("#0064c8", "w", "Permanent water bodies"),
    90: ("#0096a0", "f", "Herbaceous wetland"), 95: ("#00cf75", "m", "Mangroves"), 100: ("#fae6a0", "o", "Moss and lichen"),
}


def _rgb(hexs):
    return tuple(int(hexs[i:i + 2], 16) for i in (1, 3, 5))


PALETTE = {_rgb(c): ch for c, ch, _ in CLASSES.values()}


def decode_png(data: bytes):
    """(width, height, rows of (r,g,b) tuples) for an 8-bit PNG (greyscale, RGB, RGBA or palette)."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "not a PNG"
    pos, idat, plte, trns = 8, b"", None, None
    while pos < len(data):
        n, typ = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", body)
        elif typ == b"PLTE":
            plte = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif typ == b"tRNS":
            trns = body
        elif typ == b"IDAT":
            idat += body
        elif typ == b"IEND":
            break
    if depth != 8 or interlace:
        raise ValueError(f"unsupported PNG (depth {depth}, interlace {interlace})")
    bpp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ctype]
    raw = zlib.decompress(idat)
    stride = w * bpp
    prev = bytearray(stride)
    rows, p = [], 0
    for _ in range(h):
        f = raw[p]
        line = bytearray(raw[p + 1:p + 1 + stride])
        p += 1 + stride
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = line
        if ctype == 3:
            px = [plte[v] if not (trns and v < len(trns) and trns[v] == 0) else None for v in line]
        elif ctype == 0:
            px = [(v, v, v) for v in line]
        elif ctype == 4:
            px = [(line[i], line[i], line[i]) if line[i + 1] else None for i in range(0, stride, 2)]
        elif ctype == 2:
            px = [tuple(line[i:i + 3]) for i in range(0, stride, 3)]
        else:
            px = [tuple(line[i:i + 3]) if line[i + 3] else None for i in range(0, stride, 4)]
        rows.append(px)
    return w, h, rows


def _nearest(rgb):
    if rgb is None:
        return "."
    ch = PALETTE.get(rgb)
    if ch:
        return ch
    best, bd = ".", 1e9
    for c, k in PALETTE.items():
        d = sum((x - y) ** 2 for x, y in zip(c, rgb))
        if d < bd:
            best, bd = k, d
    return best if bd < 900 else "."


class WorldCover(Source):
    info = SourceInfo(
        id="worldcover",
        title="ESA WorldCover 2021 (10 m land cover)",
        publisher="European Space Agency (ESA), served by VITO Terrascope",
        homepage="https://esa-worldcover.org/",
        license="CC BY 4.0. © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium",
        description="Global 10 m land cover from Sentinel-1 and -2 (2021), rendered by the Terrascope map service at "
        "~1 km (0.01°) and read back as classes from the official colours. Each hex's biome (rainforest, mangrove, "
        "farmland, built-up…) and its land-cover shares come from about 100 pixels sampled inside it. Oil palm and "
        "rubber estates are tree cover in WorldCover; the map's plantations come from DOA crop statistics instead.",
        used_for=["Hex land cover (biomes)", "Forest / cropland / built-up shares"],
    )

    def _name(self, k):
        return f"worldcover_2021_{k}_{DEG}.png"

    def fetch(self, force=False):
        for k, (x0, x1) in enumerate(TILES):
            url = URL.format(layer=LAYER, x0=x0, y0=LAT[0], x1=x1, y1=LAT[1], w=round((x1 - x0) / DEG), h=H)
            self.download(url, self._name(k), force=force, expect_binary=True)

    def process(self):
        rows = None
        for k in range(len(TILES)):
            w, h, px = decode_png((self.raw_dir / self._name(k)).read_bytes())
            chars = ["".join(_nearest(p) for p in r) for r in px]
            rows = chars if rows is None else [a + b for a, b in zip(rows, chars)]
        legend = {ch: code for code, (_, ch, _) in CLASSES.items()}
        legend["."] = 0
        return {
            "vintage": "ESA WorldCover 2021 v200, ~1 km rendering",
            "_files": [self._name(k) for k in range(len(TILES))],
            "lon0": LON[0], "lat0": LAT[1], "deg": DEG,  # pixel (0,0) top-left corner
            "cols": len(rows[0]), "rows_n": len(rows),
            "legend": legend,
            "classes": {code: name for code, (_, _, name) in CLASSES.items()},
            "rows": rows,
        }
