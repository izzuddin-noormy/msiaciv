<p align="center">
  <img src="docs/icon.png" width="112" alt="msiaciv icon: Malaysia's flag in a gold hexagon">
</p>

<h1 align="center">Malaysia State of Civilisation Observability</h1>

<p align="center">
  <b>Pemerhatian Ketamadunan Malaysia</b> (msiaciv)<br>
  Malaysia as a living hex map, built only from government open data. Explore 160 districts, 222 parliament seats<br>
  and 600 state seats, play the years from 2000 to 2030, and bring your own organisation's data to ask "what if?".
</p>

<p align="center">
  <a href="https://msiaciv.vercel.app"><b>Open the live map</b></a> &nbsp;·&nbsp;
  <a href="#quick-start"><b>Run it locally</b></a> &nbsp;·&nbsp;
  <a href="#how-it-works"><b>How it works</b></a> &nbsp;·&nbsp;
  <a href="mcp/README.md"><b>Bring your own data (MCP)</b></a>
</p>

<p align="center">
  <img src="docs/hero.jpg" width="900" alt="msiaciv: the whole of Malaysia as a hex map, with the Kuala Lumpur city view and the 2015 to 2030 trend charts">
</p>

msiaciv ports Andrej Karpathy's [usaciv](https://karpathy.ai/usaciv) to Malaysia. Every statistic comes from Malaysian
government open data ([data.gov.my](https://data.gov.my) and [OpenDOSM](https://open.dosm.gov.my)). The base map
(relief, land cover, coastlines) comes from global public datasets. The in-app **Almanac** traces every number back to
its source file.

The renderer, art, lenses, City View, Advisors and Almanac are Karpathy's code (MIT), kept unchanged where possible.
The data pipeline (`pipeline/sources/`, `pipeline/build/`), the Malaysian wording, the Bahasa Malaysia translation,
the timeline, the seat lenses and the MCP data server are new.

## What it does

- **The real Malaysia, in hexes.** Peninsular Malaysia, Sarawak, Sabah and Labuan sit in their true positions, cut into
  6 km hexes. Terrain comes from ETOPO1 relief and ESA WorldCover; borders come from DOSM's own boundary files.
- **35 lenses.** Recolour the whole country by income, poverty, inequality, spending, unemployment, population, growth,
  age, ethnic groups, birth rate, life expectancy, doctors, pupils per teacher, water, forest, farmland, oil palm,
  rubber, cost of living and more.
- **Down to every seat.** Household income, spending, poverty, inequality, unemployment and population for all 222
  parliament seats and 600 state-assembly (DUN) seats. Turn on the seat boundaries, then point at a seat to see its card.
- **A timeline from 2000 to 2030.** Press play to watch published DOSM years give way to each series' recent trend.
  **Trends** shows every yearly series for the place in focus, marked as published, estimated or projected.
- **City View.** Open any of the 147 cities for its citizens by sector, age and ethnic group, its districts (industrial
  zone, commercial hub, campus, government plaza, plantations) and badges such as *Capital city* or *Oil town*.
- **Rail flows.** Average daily trips between Klang Valley stations (LRT, MRT, monorail and KTM Komuter) drawn as
  curved desire lines.
- **Your own data, over MCP.** A self-hosted data server lets an organisation load its own figures, build what-if
  scenarios and drive the map from an AI agent. Its data never reaches the public site.
- **Bahasa Malaysia and English.** The map opens in Bahasa Malaysia. The **BM | EN** switch in the top bar changes the
  language.
- **Honest by design.** A missing figure stays missing, and every lens states its source and its caveats.

The site is plain ES modules and Canvas 2D, with no framework and no build step. The pipeline uses only the Python
standard library, apart from two optional readers (`rasterio` and `pyarrow`).

## Lenses

<p align="center">
  <img src="docs/lenses.jpg" width="900" alt="Six lenses: income, poverty, population, cost of living, oil palm, and poverty by parliament seat">
</p>

Pick a lens from the lens bar at the bottom, or press <kbd>L</kbd> to cycle through them. Every lens has a legend
with a histogram. Drag the scale to keep only one range, and read the source and caveat under it.

| Group | Lenses |
|---|---|
| People | Population density, growth, median age, largest ethnic group, non-citizens, birth rate |
| Prosperity | Household income, poverty, inequality (Gini), spending, unemployment, real wages, cost of living |
| Health and learning | Life expectancy, death rate, doctors per 10,000, pupils per teacher |
| Land and water | Forest, open farmland, built-up, oil palm, palm estates, rubber, piped water, treated water |
| Parliament seats | Income, poverty, inequality, spending and unemployment by the 222 parliament seats |
| State seats (DUN) | The same five by the 600 state-assembly seats |

## The timeline: 2000 to 2030

<p align="center">
  <img src="docs/timeline.gif" width="760" alt="The population lens played from 2000 to 2030 on the timeline">
</p>

The bar under the top bar plays the map year by year. Published DOSM years come first. After that, each series
follows its recent trend, flattening over time, until 2030 (hatched on the map, dashed in the charts). Press
<kbd>Space</kbd> to play, or <kbd>[</kbd> and <kbd>]</kbd> to step a year. Click **Trends** for every yearly series of
the place in focus.

<p align="center">
  <img src="docs/screens/trends.jpg" width="820" alt="The Trends panel: population, GDP, income, poverty, unemployment and more, 2015 to 2030">
</p>

## Cities, seats and rail

<p align="center">
  <img src="docs/screens/city-view.jpg" width="820" alt="City View of Kuala Lumpur: 8.6 million people, GDP, citizens, workforce and generations">
</p>

**City View** opens a conurbation as a map of its own districts. Greater Kuala Lumpur (the Klang Valley), Penang,
Johor Bahru and Kota Kinabalu are merged into conurbations, which makes 147 cities in all.

<p align="center">
  <img src="docs/screens/seats-kl.jpg" width="408" alt="State-seat income lens over Kuala Lumpur, with the N.46 Pelabuhan Klang seat card">
  &nbsp;
  <img src="docs/screens/railflows.jpg" width="408" alt="Rail flows: daily trips between Klang Valley stations, converging on central Kuala Lumpur">
</p>

**Seat lenses** shade each hex by the seats it covers, weighted by population. Pointing at a seat shows its own
figures: residents, income, spending, poverty, Gini, unemployment and labour-force participation. **Rail flows**
(Map menu) draws every station pair with at least 200 trips a day. Point at a station to see its top five
destinations.

## Bring your own data

<p align="center">
  <img src="docs/screens/scenario.jpg" width="620" alt="Johor in a 2030 scenario, with the Organisation data panel connected to a local data server">
</p>

The [`mcp/`](mcp/README.md) folder is a self-hosted data server for organisations. It is an MCP server, so an AI agent
such as Claude can drive it too.

1. Run it on your own machine or cloud: `cd mcp && npm install && node server.js --http`.
2. Load your own figures (points, rows or yearly series) and build scenarios such as *Planned projects go ahead*.
3. On the map, click **Data** in the timeline bar and paste the server address and access token.
4. Play the timeline, and the scenario's numbers run beside the public trend to 2030.

Your data stays in the server's own folder (`msiaciv-data/`). The public map reads it only while your browser is
connected, and nothing is uploaded to msiaciv.vercel.app.

## AI world models (in progress)

Click a city and **View AI world model** opens a 3D world of it that you can walk around, made by
[World Labs' Atlas](https://docs.atlas.worldlabs.ai) from the map's own City View and drawn with
[Spark](https://sparkjs.dev). Each world is built once with [`atlas/`](atlas/README.md) and shipped as a `.spz` file,
so the site holds no API key. Kuala Lumpur, as an aerial skyline, is the first world being built.

## Quick start

```bash
git clone https://github.com/izzuddin-noormy/msiaciv
cd msiaciv
uv run python -m pipeline serve        # http://127.0.0.1:8765  (web/data is already included)
```

To rebuild the data from the government's files:

```bash
uv run python -m pipeline all          # fetch → process → build web/data → check
uv run python -m unittest discover -s tests
```

| | |
|---|---|
| Python | 3.11 or later, with [uv](https://docs.astral.sh/uv/). The standard library is enough to serve the map. |
| WorldCover tiles | `rasterio`, only to rebuild land cover: `uv run --with rasterio python -m pipeline process worldcover` |
| Parquet datasets | `pyarrow`, only to rebuild vehicle registrations, PriceCatcher and rail ridership |
| MCP server | Node.js 18 or later (`mcp/`) |
| Hosting | Any static host. `vercel.json` publishes `web/` as it is, and every push to `main` redeploys on Vercel. |

## Using it

| Do this | What happens |
|---|---|
| Click a hex | Selects its district and opens its state panel: people, yields, living standards, industries, cities |
| Click a city banner | Opens the city card, and **Open City View** opens its own map |
| Lens bar, or <kbd>L</kbd> / <kbd>Shift</kbd>+<kbd>L</kbd> | Changes the lens |
| Map menu | Roads, railways, mills, wonders, seat boundaries, rail flows |
| <kbd>Space</kbd>, <kbd>[</kbd>, <kbd>]</kbd> | Plays the timeline or steps it a year |
| **Trends** | Every yearly series for the place in focus, 2015 to 2030 |
| **Data** | Connects your organisation's data server |
| <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd> | Searches towns and states |
| Arrow keys / WASD, <kbd>+</kbd> <kbd>-</kbd> | Pans and zooms |
| **Advisors** | Economy, People, Prosperity, Knowledge, Land, Culture and the Explorer |
| **Almanac** | Every dataset, rule and caveat behind the numbers |
| **BM / EN** | Switches language |
| <kbd>?</kbd> | Help |

The URL keeps the view (`#lens=p_poverty&year=2030&at=…`), so **Share** gives a link to exactly what you see.

## How it works

```mermaid
flowchart LR
  A[data.gov.my and OpenDOSM<br>bulk CSV and Parquet] --> B[pipeline/sources<br>fetch, with sha256 manifests]
  G[ETOPO1, WorldCover,<br>Natural Earth, GTFS] --> B
  B --> C[data/interim<br>cleaned tables]
  C --> D[pipeline/build<br>hexes, cities, lenses,<br>seats, timeline, transit]
  D --> E[web/data/*.json]
  E --> F[web/<br>Canvas 2D map]
  H[mcp/ data server<br>your organisation's data] -. scenarios .-> F
```

### Bulk files, not the API

data.gov.my offers both, and the pipeline uses the **bulk files**:

| | Bulk files (`storage.dosm.gov.my`, `storage.data.gov.my`) | Open API (`api.data.gov.my`) |
|---|---|---|
| Rate limit | None stated | 4 requests per minute per API; 429 beyond |
| A whole dataset | One request | Many paged requests (no documented pagination) |
| Reproducibility | One file, sha256 recorded in `data/raw/<id>/manifest.json` | Responses can change |
| Format | CSV and Parquet | JSON rows |

Each catalogue entry links a complete CSV or Parquet file, so the pipeline downloads one file per dataset. Titles,
agencies, caveats and links come from the official catalogue metadata
([data-gov-my/datagovmy-meta](https://github.com/data-gov-my/datagovmy-meta)), vendored in
`pipeline/sources/meta/catalogue.json` (62 datasets), so the Almanac quotes the publisher.

### Yields

| Yield | Where it comes from |
|---|---|
| Gold | GDP (DOSM, constant 2015 ringgit) |
| Food, Production, Services | Workers by sector: sector GDP ÷ DOSM output per worker, scaled to Labour Force Survey employment |
| Science | School teachers (MOE) plus public-university academic staff (MOHE) |

### Data sources

| Source | Publisher | Used for |
|---|---|---|
| Population by state, district, parliament and state seat | DOSM | Population, growth, age, ethnic groups |
| GDP by state and by district, by sector; productivity by state | DOSM | Gold yield, workers by sector, districts, oil and plantation resources |
| Household Income & Expenditure Survey (district, state, parliament, DUN) | DOSM | Income, spending, poverty, inequality, seat lenses |
| Labour Force Survey (district, state, parliament, DUN; quarterly by state); wages | DOSM | Employment, unemployment, participation, real wages |
| Basic amenities, internet access, treated water | DOSM, SPAN | Water lenses |
| Life expectancy, births, deaths; hospital beds; healthcare staff | DOSM, JPN, MOH | Health lenses |
| Schools, teachers, enrolment; university academic staff | MOE, MOHE | Science yield, education lens, campuses |
| Crops; minerals; forest reserves; fish; timber | DOA, MAFS, JMG, JPSM, DOF via DOSM | Fruit and vegetable resources, Land advisor |
| PriceCatcher item prices | KPDN | Cost-of-living basket of 20 everyday items |
| Vehicle registrations | JPJ | New cars per 1,000 people (national) |
| Rapid Rail and KTM Komuter ridership; GTFS Static feeds | Prasarana, KTMB, MOT | Rail flows |
| Administrative and electoral boundaries (GeoJSON) | DOSM | States, districts, seats, every hex's owner |
| Oil palm extent 2021 (Descals et al. 2024) | CREAF / JRC, Zenodo | Oil palm sites and lens |
| Rubber plantations 2021 (Wang et al. 2023, Nature) | RBG Edinburgh et al., Zenodo | Rubber sites and lens |
| Palm oil mill list with parent companies (Oct 2026) | Procter & Gamble (RSPO disclosure) | Mills labelled by owner group |
| ETOPO1 relief | NOAA NCEI | Relief, hill-shading, sea depth |
| WorldCover 2021 v200 | ESA | Land cover |
| Natural Earth 1:10m | Natural Earth | Neighbouring countries, rivers, roads, railways |

## Reading the map honestly

- **Workers by sector are estimates.** DOSM doesn't publish employment by sector below the state, so they're derived
  from sector GDP and output per worker. GDP and population are published figures.
- **District GDP is from 2020.** The latest year is the state's GDP split by each district's 2020 sector shares.
  Putrajaya's GDP is inside Kuala Lumpur's in DOSM's tables.
- **Projections are trends, not forecasts.** After the last published year, each series follows its recent trend and
  flattens over time. The Almanac gives the rule for each kind of figure.
- **Six districts created in 2023–24** (Membakut, Gedong, Sebuyau, Lingga, Pantu, Siburan) are folded into the
  districts they were carved from, because the boundary file predates them.
- **Car registrations are national only.** Since 2016, JPJ has filed most registrations under dealer e-registration
  rather than a state.
- **Missing stays missing.** A missing figure is null, never 0, and every lens states its caveat.
- **Wonders and conurbations follow rules.** The rules are written into the data files and shown in the app.

## Languages

<p align="center">
  <img src="docs/screens/bahasa.jpg" width="720" alt="The People advisor and growth lens in Bahasa Malaysia">
</p>

The site opens in Bahasa Malaysia. The **BM | EN** switch changes to English, and the choice is kept in
`localStorage` (key `msiaciv.lang`). `web/js/i18n.js` translates what reaches the screen (DOM text, tooltips and canvas
labels) from an English→Malay dictionary plus pattern rules, so the UI modules stay untouched. The Almanac's main
pages have native Malay text in `web/js/ui/pedia_ms.js`. Proper names (places, companies, datasets) aren't
translated. A long technical note with no full translation stays in English rather than being half-translated.

## Development

```
pipeline/
  sources/          downloaders: datagovmy.py, datagovmy_big.py (Parquet), dosm_geo.py,
                    etopo.py, worldcover.py, natural_earth.py, plantations.py, meta/catalogue.json
  build/            builders: world, districts, economy, citizens, lenses, electoral,
                    timeline, transit, plantations, resources, wonders, universities, infrastructure
  check.py          checks every file in web/data before it ships
web/
  index.html        the app shell
  js/main.js        map, camera, input, extension API (window.__app)
  js/render/        hex renderer, terrain, banners, icons
  js/ui/            panels, advisors, Almanac (pedia_ms.js: Malay pages)
  js/ext/           extensions: cityView, advisors, layers, timeline, electoral, transit
  js/timeline/      engine.js: trends, projections, scenarios
  js/i18n.js        Bahasa Malaysia / English
  data/             the built JSON the site loads
mcp/                self-hosted MCP data server for organisations (Node)
tests/              unit tests for the pipeline and the hex grid
docs/               DATA_CONTRACTS.md, PLAN.md, README images
```

Builders declare what they need (`REQUIRES`) and what they make (`PRODUCES`), and the pipeline finds and orders them
itself. An extension is one folder in `web/js/ext/`, registered in `web/js/ext/index.js`.

| Command | What it does |
|---|---|
| `uv run python -m pipeline fetch` | Downloads the raw files, with sha256 manifests |
| `uv run python -m pipeline process` | Cleans them into `data/interim/` |
| `uv run python -m pipeline build` | Writes `web/data/*.json` |
| `uv run python -m pipeline check` | Checks every built file (coverage, ranges, nulls) |
| `uv run python -m unittest discover -s tests` | Pipeline and hex-grid tests |
| `cd mcp && npm test` | End-to-end test of the data server with the example data |

## Limitations

- Sector employment and the latest district GDP are estimates, as explained above.
- Projections to 2030 extend recent trends. They aren't official forecasts.
- Seat figures come from DOSM's 2024 seat tables and are drawn on hexes, so a small seat can share a hex with its
  neighbours.
- Rail flows cover the Klang Valley in 2025 only.
- The map is built for desktop browsers. It works on phones, but the panels are cramped.

## Credits and license

Code: [MIT](LICENSE), © Andrej Karpathy (usaciv) and Mohd Izzuddin Bin Mohd Noor (msiaciv). Data: Malaysian government
open data under CC BY 4.0 (data.gov.my, OpenDOSM), ESA WorldCover (CC BY 4.0), and NOAA ETOPO1 and Natural Earth
(public domain). The look is inspired by turn-based 4X strategy games, and every glyph is original and drawn in code.
msiaciv isn't affiliated with any game publisher or with the Government of Malaysia.
