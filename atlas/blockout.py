"""Build a 3D blockout of a city from the map's own data, and render its depth from orbiting cameras for Atlas.

    python3 atlas/blockout.py 1401 --out atlas/worlds/kuala-lumpur/blockout

The blockout is a diorama: the city's hexes (web/data/cities.json footprint) become raised tiles with grooves between
them, lifted gently by the terrain (world.json elevation), with one ring of plain land around them. Each city hex
gets blocks of buildings: how many follows its built-up share (the "developed" lens), and how tall follows its
population density (the "density" lens). Kuala Lumpur also gets three landmark shapes. Atlas's atlasChisel then
paints the blockout (build-world.mjs --mode chisel); no colour is sent, only depth, so the data fixes the layout and
the prompt and the City View fix the look.

Writes <out>/frames.json (cameras, zMin/zMax) and <out>/depth-NN.png (16-bit inverted log depth, 0 = sky), plus
preview.png, a shaded contact sheet of the depth maps to check before spending credits.
Needs numpy, scipy, Pillow and a C compiler (raymarch.c is built on first use).
"""
import argparse, json, math, os, pathlib, subprocess, tempfile
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "web" / "data"
W_IMG, H_IMG = 1280, 720          # Atlas's 16:9 camera grid
HFOV = 58.0                        # degrees
M_PER_UNIT = 20.0                  # world.json units → metres: a hex of radius 25 becomes 500 m (a diorama, not true scale)
CELL = 3.0                         # heightmap resolution, metres

# Landmarks drawn on top of the data (Kuala Lumpur only): (name, hex, offset east/south in m, rings of
# (radius m, top height m)) from the base up. Shapes are approximate; their positions inside the hex are not surveyed.
LANDMARKS = {
    "1401": [
        ("Petronas Twin Towers", 13125, (-45, 0), [(26, 380), (19, 430), (6, 452)]),
        ("Petronas Twin Towers", 13125, (45, 0), [(26, 380), (19, 430), (6, 452)]),
        ("Merdeka 118", 13346, (0, 60), [(38, 420), (27, 560), (14, 620), (5, 679)]),
        ("KL Tower", 13124, (60, -40), [(55, 40), (11, 335), (20, 365), (4, 421)]),
    ],
}


def grid(world):
    g = world["grid"]
    R, cols = g["radius"], g["cols"]
    W, H = math.sqrt(3) * R, 1.5 * R
    def centre(i):
        r, c = divmod(i, cols)
        return W * (c + 0.5 * (r & 1)), H * r
    return R, centre


def build_heightmap(city, world, lenses, rng):
    R, centre = grid(world)
    Rm = R * M_PER_UNIT
    fp = json.loads(city["footprint"]) if isinstance(city["footprint"], str) else city["footprint"]
    lens = {l["id"]: l["values"] for l in lenses["lenses"]}
    dens, dev = lens["density"], lens["developed"]
    elev = world["elev"]
    cx0, cz0 = np.mean([centre(i)[0] for i in fp]), np.mean([centre(i)[1] for i in fp])
    pos = lambda i: ((centre(i)[0] - cx0) * M_PER_UNIT, (centre(i)[1] - cz0) * M_PER_UNIT)  # metres, x east, z south
    # one ring of land around the city
    fps = set(fp)
    cand = [i for i in range(world["grid"]["cols"] * world["grid"]["rows"])
            if math.hypot(*pos(i)) < 9000 and world["owner"][i] not in (None, -1) and not world["water"][i]]
    tiles = sorted(set(cand) | fps)
    centres = np.array([pos(i) for i in tiles])
    ext = np.abs(centres).max(axis=0) + Rm * 1.2
    nx, nz = int(2 * ext[0] / CELL), int(2 * ext[1] / CELL)
    x0, z0 = -ext[0], -ext[1]
    xs = x0 + (np.arange(nx) + 0.5) * CELL
    zs = z0 + (np.arange(nz) + 0.5) * CELL
    X, Z = np.meshgrid(xs, zs)
    tree = cKDTree(centres)
    dist, idx = tree.query(np.stack([X.ravel(), Z.ravel()], 1), k=2)
    owner = idx[:, 0].reshape(nz, nx)
    # distance to the hex edge ~ half the gap between the nearest and second-nearest centres
    edge = ((dist[:, 1] - dist[:, 0]) / 2).reshape(nz, nx)
    near = dist[:, 0].reshape(nz, nx)
    hm = np.zeros((nz, nx), np.float32)
    inside = near < Rm * 1.02
    for k, i in enumerate(tiles):
        m = owner == k
        base = (6.0 if i in fps else 2.0) + max(0, elev[i] or 0) * 0.12
        hm[m] = base
    hm[(edge < 9) & inside] -= 5.0          # grooves between tiles
    hm[~inside] = -30.0                     # beyond the ring: drops away (sky or far land, left to Atlas)
    # buildings
    dmax = max(dens[i] or 0 for i in fp)
    blocks = 0
    for i in fp:
        d = (dens[i] or 0) / dmax
        b = dev[i] or 0
        n = int(round(3 + 46 * b))
        tall = 18 + 240 * d ** 0.8 * (0.35 + b)
        hx, hz = pos(i)
        base = 6.0 + max(0, elev[i] or 0) * 0.12
        for _ in range(n):
            ang, rad = rng.uniform(0, 2 * np.pi), Rm * 0.78 * math.sqrt(rng.uniform(0, 1))
            bx, bz = hx + rad * math.cos(ang), hz + rad * math.sin(ang)
            w, dd = rng.uniform(30, 85), rng.uniform(30, 85)
            h = base + tall * rng.lognormal(0, 0.45)
            i0, i1 = int((bx - w / 2 - x0) / CELL), int((bx + w / 2 - x0) / CELL)
            j0, j1 = int((bz - dd / 2 - z0) / CELL), int((bz + dd / 2 - z0) / CELL)
            sl = hm[max(0, j0):max(0, j1), max(0, i0):max(0, i1)]
            np.maximum(sl, h, out=sl)
            blocks += 1
    marks = []
    for name, cell, (ox, oz), rings in LANDMARKS.get(str(city["id"]), []):
        if cell not in fps:
            continue
        hx, hz = pos(cell)
        lx, lz = hx + ox, hz + oz
        r2 = (X - lx) ** 2 + (Z - lz) ** 2
        base = 6.0 + max(0, elev[cell] or 0) * 0.12
        for rad, top in rings:
            m = r2 <= rad * rad
            hm[m] = np.maximum(hm[m], base + top)
        marks.append({"name": name, "x": round(lx), "z": round(lz), "height": rings[-1][1]})
    return hm, (nx, nz, x0, z0), {"tiles": len(tiles), "city_hexes": len(fp), "blocks": blocks, "landmarks": marks}


def look_at(pos, target):
    f = np.array(target, float) - pos
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    M = np.stack([r, u, -f], 1)       # camera-to-world, columns: right, up, back ("rub")
    t = np.trace(M)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        q = [(M[2, 1] - M[1, 2]) / s, (M[0, 2] - M[2, 0]) / s, (M[1, 0] - M[0, 1]) / s, s / 4]
    else:
        k = int(np.argmax(np.diag(M)))
        i, j = k, (k + 1) % 3; l = (k + 2) % 3
        s = math.sqrt(1 + M[i, i] - M[j, j] - M[l, l]) * 2
        q = [0, 0, 0, 0]
        q[i] = s / 4; q[j] = (M[j, i] + M[i, j]) / s; q[l] = (M[l, i] + M[i, l]) / s; q[3] = (M[l, j] - M[j, l]) / s
    q = np.array(q) / np.linalg.norm(q)
    return r, u, f, q


def cameras(n_low, n_high, dist, target, n_mid=0, n_near=0):
    out = []
    # the first camera is the viewer's opening shot: from the south, looking north over the centre
    for k in range(n_low):
        a = math.radians(90 + 360 * k / n_low)
        out.append((dist, 27.0, a))
    for k in range(n_high):
        a = math.radians(90 + 45 + 360 * k / n_high)
        out.append((dist * 0.92, 48.0, a))
    # closer rings, so the world stays sharp when you fly in: about 2 km and 1 km out (at real scale), lower down
    for k in range(n_mid):
        a = math.radians(90 + 15 + 360 * k / n_mid)
        out.append((dist * 0.42, 24.0, a))
    for k in range(n_near):
        a = math.radians(90 + 360 * k / n_near)
        out.append((dist * 0.24, 40.0, a))
    cams = []
    for d, el, az in out:
        e = math.radians(el)
        pos = np.array([target[0] + d * math.cos(e) * math.cos(az), target[1] + d * math.sin(e), target[2] + d * math.cos(e) * math.sin(az)])
        cams.append(pos)
    return cams


def main(a):
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    city = next(c for c in json.load(open(DATA / "cities.json")) if str(c["id"]) == a.city)
    world = json.load(open(DATA / "world.json"))
    lenses = json.load(open(DATA / "lenses.json"))
    hm, (nx, nz, x0, z0), info = build_heightmap(city, world, lenses, np.random.default_rng(a.seed))
    exe = pathlib.Path(tempfile.gettempdir()) / "msiaciv-raymarch"
    if not exe.exists():
        subprocess.run(["gcc", "-O3", "-march=native", "-ffast-math", "-fopenmp", "-o", str(exe), str(HERE / "raymarch.c"), "-lm"], check=True)
    tmp = pathlib.Path(tempfile.mkdtemp())
    hm.astype("<f4").tofile(tmp / "hm.f32")
    fx = (W_IMG / 2) / math.tan(math.radians(HFOV / 2))
    target = [0.0, 120.0, 0.0]
    frames, previews = [], []
    for k, pos in enumerate(cameras(a.low, a.high, a.dist, target, a.mid, a.near)):
        r, u, f, q = look_at(pos, target)
        (tmp / "p.txt").write_text(" ".join(map(str, [*pos, *r, *u, *f, fx, fx, W_IMG / 2, H_IMG / 2, W_IMG, H_IMG])))
        subprocess.run([str(exe), str(tmp / "hm.f32"), str(nx), str(nz), str(x0), str(z0), str(CELL), str(tmp / "p.txt"), str(tmp / "d.f32")], check=True)
        z = np.fromfile(tmp / "d.f32", "<f4").reshape(H_IMG, W_IMG)
        hit = z > 0
        zmin, zmax = float(z[hit].min()), float(z[hit].max())
        p = np.zeros_like(z)
        p[hit] = np.round(65535 * (1 - np.log(z[hit] / zmin) / math.log(zmax / zmin)))
        p[hit] = np.clip(p[hit], 1, 65535)
        name = f"depth-{k:02d}.png"
        Image.fromarray(p.astype(np.uint16)).save(out / name)
        frames.append({
            "depth": name, "zMin": zmin, "zMax": zmax, "coverage": round(float(hit.mean()), 3),
            "camera": {
                "extrinsics": {"position": [round(float(v), 3) for v in pos], "quaternion": [round(float(v), 6) for v in q], "coordinateSystem": "rub"},
                "intrinsics": {"fx": fx, "fy": fx, "cx": W_IMG / 2, "cy": H_IMG / 2, "width": W_IMG, "height": H_IMG},
            },
        })
        # preview: depth shaded nearer = brighter, sky dark blue
        sh = np.zeros((H_IMG, W_IMG, 3), np.uint8); sh[:] = (16, 28, 43)
        g = (p / 65535 * 220 + 25).astype(np.uint8)
        sh[hit] = np.stack([g, g, g], -1)[hit]
        previews.append(Image.fromarray(sh).resize((427, 240)))
        print(f"view {k:2d}: coverage {hit.mean():.0%}, depth {zmin:.0f}–{zmax:.0f} m")
    cols = 4
    sheet = Image.new("RGB", (427 * cols, 240 * math.ceil(len(previews) / cols)))
    for k, im in enumerate(previews):
        sheet.paste(im, ((k % cols) * 427, (k // cols) * 240))
    sheet.save(out / "preview.png")
    meta = {"city": a.city, "name": city["name"], "target": target, "metresPerHexRadius": world["grid"]["radius"] * M_PER_UNIT,
            "seed": a.seed, **info, "frames": frames}
    (out / "frames.json").write_text(json.dumps(meta, indent=2))
    print(f"{info['city_hexes']} city hexes, {info['blocks']} building blocks, {len(info['landmarks'])} landmarks → {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("city")
    ap.add_argument("--out", required=True)
    ap.add_argument("--low", type=int, default=8, help="cameras around the city at 27° elevation")
    ap.add_argument("--high", type=int, default=4, help="cameras at 48° elevation")
    ap.add_argument("--mid", type=int, default=12, help="cameras about 2 km out, at 24° elevation")
    ap.add_argument("--near", type=int, default=12, help="cameras about 1.2 km out, at 40° elevation (above the roofs, looking into the streets)")
    ap.add_argument("--dist", type=float, default=5000, help="camera distance from the centre, metres")
    ap.add_argument("--seed", type=int, default=7)
    main(ap.parse_args())
