# AI world models with World Labs Atlas

Click a city on the map and, where one has been built, **View AI world model** opens a 3D world of it that you can
walk around. The worlds are made by [World Labs' Atlas](https://docs.atlas.worldlabs.ai) from the map's own City
View, and drawn in the browser with [Spark](https://sparkjs.dev) on three.js.

Each world is built **once, offline**, and shipped with the site as a `.spz` file. The public map never holds an
API key and nobody pays for a click.

```
capture_city.py  ──►  input/*.png  ──►  build-world.mjs  ──►  web/worlds/<slug>/<quality>.spz
(City View shots)                       (Atlas tasks)          + web/data/worlds.json
```

## Two ways to build

- **From the City View** (`--mode` left out): Atlas poses the City View shots and builds around them. The City View is
  a flat painting seen from straight above, so the result is a flat board with little height. Kept for reference.
- **From a data blockout** (`--mode chisel`, used for Kuala Lumpur): `blockout.py` turns the city's hexes into a 3D
  diorama from the map's own data (raised hex tiles; building blocks whose number follows the built-up share and whose
  height follows population density; the terrain; for Kuala Lumpur, approximate shapes of the Petronas Twin Towers,
  Merdeka 118 and KL Tower) and renders its depth from 12 cameras circling the city. Atlas's `atlasChisel` paints
  those views from the depth alone, styled after the City View, then `posedImages2Splats` builds the 3D world.

```bash
python3 atlas/blockout.py 1401 --out atlas/worlds/kuala-lumpur/blockout     # check blockout/preview.png
node atlas/build-world.mjs --city 1401 --slug kuala-lumpur --title "Aerial skyline" --mode chisel --quality draft
```

The blockout is built in metres at city scale. Atlas works best at a much smaller scale, so the cameras and depths are
shrunk by `--units` (default 0.02, so a 6 km city becomes a 120 m model) before they are sent. At full scale the
same request failed.

## What Atlas does (City View mode)

Atlas has no single "make a world" call. `build-world.mjs` chains four of its tasks:

| Step | Atlas task | What it makes |
|---|---|---|
| pose | `images2PosedRGBD` | A camera and a depth map for each City View image, in one shared 3D world |
| views | `atlasGenerate` | New views around the scene: the first camera turned 10°, 20° and 30° about the scene's centre, with depth |
| splats | `posedImages2Splats` | A Gaussian splat (`.spz`) from the input and generated views |
| publish | (download) | Saves the `.spz` under `web/worlds/` and marks the city ready in `web/data/worlds.json` |

A draft splat (`--quality draft`, refinement off) is the cheap way to check the shape. The refined splat
(`--quality refined`) costs 5,000 credits ($5) and takes about 15 to 25 minutes. Other tasks are billed from the
rate card in the Atlas platform.

## Build a city

1. **Serve the map** locally: `uv run python -m pipeline serve`.
2. **Capture the City View** (needs `pip install playwright` and Chrome or Chromium):

   ```bash
   python3 atlas/capture_city.py 1401 --out atlas/worlds/kuala-lumpur/input
   ```

   This saves four 1280×720 views of the city, centred and moved a few kilometres west, east and south, with the
   panels and data chips hidden. City ids are in `web/data/cities.json`.
3. **Add your API key.** Create one in the Atlas platform's Developers section with `tasks.create`,
   `operations.read`, `assets.create` and `assets.read`. Put it in `atlas/.atlas-key` (git-ignored) or the
   `WLT_API_KEY` environment variable. Never commit it.
4. **Build a draft**, look at it, then build the refined world:

   ```bash
   node atlas/build-world.mjs --city 1401 --slug kuala-lumpur --title "Aerial skyline" --quality draft
   node atlas/build-world.mjs --city 1401 --slug kuala-lumpur --title "Aerial skyline" --quality refined
   ```

   The refined run reuses the pose and views from the draft, so only the splat step runs again.
5. **Check it** on the local map, then commit `web/worlds/<slug>/` and `web/data/worlds.json`.

| Option | Default | What it does |
|---|---|---|
| `--prompt` | A description of the City View diorama | The scene description Atlas uses for new views and the splat |
| `--views` | 8 | New views to generate (up to 12) |
| `--turn` | 10 | Degrees between the generated cameras. Larger turns show more, but Atlas invents more. |
| `--stop pose\|views` | (none) | Stops after that step, to check its output in `atlas/worlds/<slug>/state.json` |
| `--dry-run` | off | Writes each request to `atlas/worlds/<slug>/*.request.json` without calling Atlas |
| `--mode chisel` | off | Paints the data blockout in `atlas/worlds/<slug>/blockout/` instead of posing the City View |
| `--units` | 0.02 | Chisel mode: scale applied to the blockout's cameras and depths |
| `--frames` | all | Chisel mode: send only the first N views (a cheap test) |
| `--seed` | 42 | Chisel mode: Atlas's random seed. Change it for another take with the same layout. |

Each step's operation and result are saved in `atlas/worlds/<slug>/state.json` (git-ignored, because it holds
signed download links). A rerun waits on an operation that is still running instead of starting a new one, and every
request carries an idempotency key, so an interrupted build never pays twice for the same step.

## Notes

- Atlas and three.js share one convention: Y up, cameras looking along −Z ("rub"). The viewer uses the splat and
  the recorded camera as they are, and starts at the City View camera, looking at the scene's centre.
- `web/vendor/` holds three.js 0.180, Spark 2.4.0 and two three.js add-ons (MIT), with their imports made
  relative so the site still needs no build step. They load only when a world opens.
- The worlds are AI impressions of the map's art, not surveys of the real cities, and the viewer says so.
- World Labs' older Marble "World API" will be discontinued on 8 January 2027. This uses the Atlas API
  (`https://api.atlas.worldlabs.ai/api/v2`) only.
