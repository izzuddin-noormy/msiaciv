# Malaysia State of Civilisation Observability (msiaciv)

**Live: [msiaciv.vercel.app](https://msiaciv.vercel.app)**

A port of Andrej Karpathy's [usaciv](https://karpathy.ai/usaciv) to Malaysia. It is an open data visualiser of the
real Malaysia. Every statistic comes from Malaysian government open data
([data.gov.my](https://data.gov.my) and [OpenDOSM](https://open.dosm.gov.my)); the base map (relief, land cover,
coastlines) comes from global public datasets. Every number traces back to its file in the in-app **Almanac**.

The renderer, art, lenses, City View, Advisors and Almanac are Karpathy's code (MIT), unchanged where possible. What
is new is the data pipeline (`pipeline/sources/`, `pipeline/build/`) and the Malaysian wording.

## What's in it

- **The map.** Peninsular Malaysia, Sarawak, Sabah and Labuan in their true positions, cut into 6 km hexes (12 km
  corner to corner). Terrain from ETOPO1 relief and ESA WorldCover land cover; borders from DOSM's own boundary files.
- **States and districts.** The 13 states and 3 federal territories; all 160 administrative districts (daerah).
- **Cities.** Every district is a town named after its main town (Kinta → Ipoh, Kota Setar → Alor Setar…); districts
  that form one built-up area are merged into conurbations: Greater Kuala Lumpur (Klang Valley), Penang, Johor Bahru,
  Kota Kinabalu. 147 cities in all.
- **Yields.** Gold = GDP (DOSM, constant 2015 ringgit). Food, Production and Services = workers by sector,
  estimated as sector GDP ÷ DOSM output per worker, scaled to Labour Force Survey employment. Science = school
  teachers (MOE) + public-university academic staff (MOHE).
- **Lenses.** Population density, largest ethnic group, median age, growth, non-citizens, birth rate, income,
  poverty, inequality, spending, unemployment, pupils per teacher, life expectancy, piped water, forest, farmland,
  built-up.
- **City View.** Citizens by sector, age and ethnic group; districts (Industrial zone, Commercial hub, Campus,
  Government plaza, Plantations) from sector location quotients; badges such as *Capital city*, *Oil town*,
  *Factory town*, *Farm country*.
- **Resources and wonders.** Oil & gas and plantation districts (DOSM GDP by district), top fruit and vegetable
  districts (DOA), World Heritage sites, national parks, the five research universities, national landmarks.
- **Advisors.** Economy, People, Prosperity, Knowledge, Land, Culture and the Explorer.

## Getting the data: bulk files, not the API

data.gov.my offers both. The pipeline uses the **bulk files**:

| | Bulk files (`storage.dosm.gov.my`, `storage.data.gov.my`) | Open API (`api.data.gov.my`) |
|---|---|---|
| Rate limit | none stated | 4 requests per minute per API; 429 beyond |
| A whole dataset | one request | many paged requests (no documented pagination) |
| Reproducibility | one file, sha256 recorded in `data/raw/<id>/manifest.json` | responses can change |
| Format | CSV and Parquet | JSON rows |

Each catalogue entry links a complete CSV/Parquet file, so the pipeline downloads one CSV per dataset (standard
library only, like usaciv). Titles, agencies, caveats and links come from the official catalogue metadata
([github.com/data-gov-my/datagovmy-meta](https://github.com/data-gov-my/datagovmy-meta)), vendored in
`pipeline/sources/meta/catalogue.json`, so the Almanac quotes the publisher. The API is only worth it for the
real-time feeds (GTFS, weather), which this map does not use yet.

## Quick start

```bash
uv run python -m pipeline serve        # http://127.0.0.1:8765  (web/data is included)
uv run python -m pipeline all          # download → process → build web/data → check
uv run python -m unittest discover -s tests
```

Everything is standard-library Python except reading the WorldCover GeoTIFF tiles, which needs `rasterio`
(`uv run --with rasterio python -m pipeline process worldcover`). The site is `web/`: static ES modules and Canvas 2D,
no build step. `vercel.json` publishes `web/` as is.

## Data sources

| Source | Publisher | Used for |
|---|---|---|
| Population by state, district, parliament seat | DOSM | Population, growth, age, ethnic groups |
| GDP by state and by district, by sector; productivity by state | DOSM | Gold yield, workers by sector, districts, oil & plantation resources |
| Household Income & Expenditure Survey (district, state, parliament) | DOSM | Income, spending, poverty, inequality |
| Labour Force Survey (district, state, parliament); wages | DOSM | Employment, unemployment, participation |
| Basic amenities, internet access | DOSM | Piped water lens |
| Life expectancy, births, deaths by district; hospital beds | DOSM, JPN, MOH | Health lenses |
| Schools, teachers, enrolment by district; university academic staff | MOE, MOHE | Science yield, education lens, campuses, universities |
| Crops by district and state; minerals; forest reserves; fish; timber | DOA, MAFS, JMG, JPSM, DOF via DOSM | Fruit and vegetable resources, Land advisor |
| Administrative and electoral boundaries (GeoJSON) | DOSM | States, districts, every hex's owner |
| Oil palm extent 2021, industrial and smallholder (Descals et al. 2024) | CREAF / JRC, Zenodo | Oil palm sites and lenses |
| Rubber plantations 2021 (Wang et al. 2023, Nature) | RBG Edinburgh et al., Zenodo | Rubber sites and lens |
| Palm oil mill list with parent companies (Oct 2026) | Procter & Gamble (RSPO disclosure) | Mills labelled by owner group |
| ETOPO1 relief | NOAA NCEI | Relief, hill-shading, sea depth |
| WorldCover 2021 v200 (10 m tiles, AWS Open Data) | ESA | Land cover |
| Natural Earth 1:10m | Natural Earth | Neighbouring countries, rivers, roads, railways |

## Reading the map honestly

- **Workers by sector are estimates.** DOSM does not publish employment by sector below the state, so they are
  derived from sector GDP and output per worker. Gold (GDP) and population are published figures.
- **District GDP is from 2020.** The latest year is the state's GDP split by each district's 2020 sector shares.
  Putrajaya's GDP is inside Kuala Lumpur's in DOSM's tables.
- **Six districts created in 2023–24** (Membakut, Gedong, Sebuyau, Lingga, Pantu, Siburan) are folded into the
  districts they were carved from, because the boundary file predates them.
- **Missing stays missing** (null, never 0). Every lens states its caveat.
- **Wonders and conurbations are rules**, written into the data files and shown in the app.

## Credits and terms

Code: MIT ([LICENSE](LICENSE)), © Andrej Karpathy (usaciv) and the msiaciv port. Data: Malaysian government open data
under CC BY 4.0 (data.gov.my, OpenDOSM); ESA WorldCover (CC BY 4.0); NOAA ETOPO1 and Natural Earth (public domain).
The look is inspired by turn-based 4X strategy games; every glyph is original and drawn in code. Not affiliated with
any game publisher or with the Government of Malaysia.

## Languages

The site opens in Bahasa Malaysia; the BM | EN switch in the top bar changes to English (kept in `localStorage`,
key `msiaciv.lang`). `web/js/i18n.js` translates what reaches the screen (DOM text, tooltips, canvas labels) from an
English→Malay dictionary plus pattern rules, so the ~40 UI modules stay untouched; the Almanac's main pages have native
Malay text in `web/js/ui/pedia_ms.js`. Proper names (places, companies, datasets) are not translated, and a long
technical note with no full translation stays in English rather than being half-translated.

## Timeline, scenarios and organisation data

A timeline under the top bar plays the map from 2015 to 2030: published DOSM years, then each series' recent
trend (hatched). **Trends** shows every yearly series for the place in focus. `pipeline/build/timeline.py` writes
`web/data/timeline.json`; `web/js/timeline/engine.js` makes the projections and scenarios, and the same file is
used by the self-hosted data server in [`mcp/`](mcp/README.md), an MCP server that lets an organisation load its
own data, build what-if scenarios and drive the map from an AI agent. The organisation's data stays on its server.

## More public data (December 2026)

* **Electoral seats**: household income, spending, poverty, inequality, unemployment and population for the 222
  parliament and 600 state-assembly (DUN) seats (`pipeline/build/electoral.py`), as ten seat lenses, seat boundaries
  in the Map menu, and each seat's own figures under the pointer.
* **Timeline from 2000**: real wages, deaths, doctors per 10,000, treated water (by state), births and life expectancy
  from 2000/2001, unemployment from the quarterly LFS, and national new-car registrations. JPJ files most
  registrations since 2016 under dealer e-registration rather than a state, so cars are national only.
* **Cost of living**: a fixed basket of 20 everyday items priced in each district from KPDN's PriceCatcher records
  (June of each year since 2022).
* **Rail flows**: average daily trips between Klang Valley rail stations (Rapid Rail LRT/MRT/monorail and KTM Komuter,
  2025), placed with the operators' GTFS Static feeds.

The many-file datasets (vehicle registrations, PriceCatcher, rail ridership) are Parquet: `pip install pyarrow`.
