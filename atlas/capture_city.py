"""Capture a city's City View as input images for Atlas.

    python3 atlas/capture_city.py 1401 --out atlas/worlds/kuala-lumpur/input --base http://127.0.0.1:8765

Opens the map (served locally, e.g. `uv run python -m pipeline serve`) in a headless Chrome, opens the City View
of the city with that id, hides every panel, bar and the city's own data chips, and saves 1280x720 PNGs of the map:
the city centred, and three views moved a few km west, east and south. Several views of one place
give Atlas parallax to work from ("the more it sees, the less it imagines"). Needs `pip install playwright` and
a Chrome or Chromium (set CHROME=/path/to/chrome if it isn't found).
"""
import argparse, asyncio, os, pathlib, shutil

HIDE = """
#topbar, .tl-bar, #lens-area, #minimap-wrap, #legend, .toast, .panel:not(.dock), #help, .cv-open { display: none !important; }
"""
DOCK_W = 470          # the City View dock at this window size (ext/cityView: >= 1500 px wide)
W, H = 1280, 720      # one of Atlas's camera grids

def chrome():
    for p in (os.environ.get("CHROME"), shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chromium-browser")):
        if p: return p
    return None

async def main(a):
    from playwright.async_api import async_playwright
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        exe = chrome()
        b = await p.chromium.launch(executable_path=exe, args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader"]) if exe else await p.chromium.launch()
        pg = await b.new_page(viewport={"width": W + DOCK_W, "height": H}, device_scale_factor=a.scale)
        await pg.add_init_script("localStorage.setItem('msiaciv.lang','en')")
        await pg.goto(f"{a.base}/#city={a.city}&view=city")
        await pg.wait_for_timeout(9000)                      # data, art and the border animation
        await pg.add_style_tag(content=HIDE)
        # the City View's data chips and labels: off, so Atlas sees the place and not the UI
        await pg.evaluate("for (const id of ['cityview-marks','cityview-marks-over']) try { __app.unregisterOverlay(id) } catch (e) {}")
        await pg.mouse.move(W - 5, H - 5)
        clip = {"x": 0, "y": 0, "width": W, "height": H}

        # the city's own centre (km on the map); views are flown to it so every run frames the same way
        xy = await pg.evaluate(f"(() => {{ const c = __app.cityById.get('{a.city}'); return [c.x, c.y]; }})()")
        for _ in range(a.zoom):
            await pg.keyboard.press("=")
            await pg.wait_for_timeout(500)

        async def shot(name, dx=0.0, dy=0.0):
            await pg.evaluate(f"__app.flyTo({xy[0] + dx}, {xy[1] + dy}, undefined, 0)")
            await pg.wait_for_timeout(1800)
            await pg.screenshot(path=str(out / f"{name}.png"), clip=clip)
            print("wrote", out / f"{name}.png")

        # four views of one place, moved a little between them (parallax for Atlas's depth)
        await shot("01-centre")
        await shot("02-west", -a.step, 0)
        await shot("03-east", a.step, 0)
        await shot("04-south", 0, a.step)
        await b.close()

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("city", help="city id from web/data/cities.json (Kuala Lumpur is 1401)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--zoom", type=int, default=1, help="times to zoom in (x1.5 each) from the City View framing")
    ap.add_argument("--step", type=float, default=8.0, help="km the side views move from the centre")
    ap.add_argument("--scale", type=float, default=1.0, help="device pixel ratio (the PNGs are W*scale wide)")
    asyncio.run(main(ap.parse_args()))
