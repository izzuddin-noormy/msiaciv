# msiaciv — Malaysia as a strategy-game map

A port of Karpathy's [usaciv](https://karpathy.ai/usaciv) to Malaysia, built from data.gov.my / OpenDOSM.
Status: plan (16 Dec 2026). Source analysed: `usaciv-source.zip` (≈30k lines of JS, ≈11k lines of Python, 31 US sources).

## 1. How usaciv is built (what we keep)

- **Front end (`web/`)**: plain ES modules + Canvas 2D, no framework, no build step. Hex renderer, all tile art drawn in
  code, lenses, City View, Advisors, Almanac, share images. It reads 15 JSON files from `web/data/` whose shapes are
  fixed in `docs/DATA_CONTRACTS.md`.
- **Pipeline (`pipeline/`)**: standard-library Python. `sources/` (one module per publisher file → tidy interim JSON),
  `build/` (put interims onto the hex grid → `web/data/*.json`), `check.py` (contract validation, FAIL = exit 1),
  `catalog` (writes provenance for the Almanac automatically).

**Port strategy:** keep the front end and the data contracts almost unchanged; replace `sources/` and adapt `build/` so
they emit the same JSON shapes from Malaysian data. Then re-word the UI (states → negeri, counties → daerah, U.S. text,
SITE_URL, social cards). That is the shortest path to "as close as possible to what Karpathy did".

## 2. Bulk download vs. API — recommendation: **bulk files (Parquet/CSV)**

| | Bulk files (`storage.dosm.gov.my`, `storage.data.gov.my`) | Open API (`api.data.gov.my`) |
|---|---|---|
| Rate limit | None stated; static files on object storage | **4 requests/minute** per API (Data Catalogue, OpenDOSM, GTFS, Weather); 429 on excess |
| Completeness | Whole dataset in one request | Must page with `limit`/filters; no documented pagination; large tables need many calls |
| Speed for ~40 datasets | One pass, minutes | ≈10+ minutes minimum just for one call each, far more with paging |
| Reproducibility | Same file → sha256 in the manifest (matches usaciv's provenance model exactly) | Responses can change; harder to checksum |
| Format | Parquet (typed, small) and CSV | JSON rows |
| Freshness | Same refresh as the portal (`next_update` in metadata) | Same |
| Where API wins | — | Filtered slices on demand (e.g. one district), live GTFS/weather |

Decision: the pipeline downloads **CSV** (stdlib-only, like usaciv) from the `link_csv` of each dataset, cached with
sha256 in `data/raw/<id>/manifest.json`. The **catalogue itself** comes from the public metadata repo
`github.com/data-gov-my/datagovmy-meta` (368 dataset JSONs with title, geography, frequency, links, caveats), so
the Almanac can quote official titles, methodology and caveats verbatim-in-spirit. The API is used only for
**GTFS Static** (station and route geometry for rail lines), which has no bulk-file equivalent; that is a handful of
calls, well inside 4/min.

Catalogue shape (from the metadata repo): 368 datasets; 221 national-only; 95 with state; **32 with district**;
6 parliament; 6 DUN. Hosts: 207 on storage.dosm.gov.my, 161 on storage.data.gov.my.

## 3. Geography mapping (US → Malaysia)

| usaciv | msiaciv | Source |
|---|---|---|
| 48 states | **16 negeri** (13 states + 3 FTs) | DOSM `administrative_1_state.geojson` |
| 3,100 counties | **160 daerah** (districts) | DOSM `administrative_2_district.geojson` |
| — (bonus) | 222 parliament, 600 DUN seats as extra lens geographies | DOSM `electoral_0_parlimen`, `electoral_1_dun` |
| 536 CBSAs (cities) | **Cities = conurbations built from districts** (Klang Valley = KL + Petaling + Gombak + Hulu Langat + Klang + Sepang + Putrajaya; Penang; Johor Bahru–Kulai; Ipoh/Kinta; Kuching; Kota Kinabalu…), plus every other district seat as a town | DOSM district list + a published rule in the data file |
| Albers, 25 km hexes, 117×90 | **Two-part map** (Peninsula + Borneo, true positions, sea between) at **≈8–10 km hexes**, ~170×70 | Equal-area projection centred on 108°E |

Boundaries come from DOSM's own repo (`github.com/dosm-malaysia/data-open/datasets/geodata`), already verified reachable.

## 4. Data sources → features

**Government (data.gov.my / OpenDOSM)**

| Feature | Dataset IDs |
|---|---|
| Population, top bar, growth, pop series | `population_state`, `population_district` (2020–2026, by sex/age/ethnicity), `population_malaysia` |
| **Gold** (GDP) | `gdp_state_real_supply` (state × sector, to 2025), `gdp_district_real_supply` (district × 5 sectors, 2015–2020) |
| **Food / Production / Science / Culture** yields | District GDP by sector (agriculture; mining + manufacturing + construction; services) plus state employment by sector; Science from `schools_district`, `teachers_district`, `lecturers_uni` |
| Income, poverty, inequality, spending lenses | `hh_income_district`, `hh_poverty_district`, `hh_inequality_district`, `hies_district` (+ parlimen/DUN variants) |
| Labour lenses | `lfs_district` (u_rate, p_rate), `lfs_parlimen`, `lfs_dun`, `wages_state` |
| Citizens (City View) | `population_district` age/sex/ethnicity pyramids; `lfs_district` |
| Amenities / “broadband” lens | `hh_access_amenities` (district), `hh_access_internet` (state) |
| Health / wellbeing lens | `life_expectancy_district`, `hospital_beds`, `deaths_district_sex`, `births_district_sex` |
| Safety lens | `crime_district` |
| Education | `schools_district`, `enrolment_school_district`, `completion_school_district` |
| Agricultural **resources** (palm oil, rubber, paddy, cocoa) | `crops_district_area`, `crops_district_production`, `crops_state` |
| Mining / oil & gas resources | `mineral_extraction` (state) |
| Fisheries (harbour districts) | `fish_landings`, `fishing_vessels` |
| Forest lens, protected land | `forest_reserve_state`, `timber_production` |
| Rail lines, stations, ridership trade arcs | GTFS Static API (KTMB, Prasarana), `ridership_od_*` (origin–destination flows ≈ FAF5 trade arcs) |
| Local authorities | `local_authority_sex` |

**Not on data.gov.my (needed for the map itself; all public, no keys)** — same as usaciv:
ETOPO1 relief (NOAA ERDDAP), land cover (ESA WorldCover 2021 instead of NLCD), Natural Earth (coast, rivers, roads,
neighbouring Thailand/Indonesia/Singapore/Brunei).

**Gaps vs. usaciv** (honest list): no military-installation open data (drop the Military advisor or limit to public
lists); no power-plant inventory on data.gov.my (Suruhanjaya Tenaga publishes one; optional); no port tonnage table
(MOT publishes; optional); no religion census by district on the portal (DOSM 2020 census tables are PDFs — skip);
no airport passenger table on the portal. Wonders → UNESCO sites (Kinabalu, Mulu, Melaka & George Town, Lenggong),
national parks, research universities (5 RUs) by a published rule.

## 5. Build phases

1. **Skeleton** — repo with usaciv code, renamed; `pipeline/sources/datagovmy.py` (generic catalogue-driven CSV
   source) + `dosm_geo.py`; `world` builder retargeted (projection, two-part grid, ETOPO, WorldCover, Natural Earth).
   Milestone: Malaysia terrain map renders with negeri borders.
2. **Economy** — states, districts (as "counties"), cities/conurbations, yields, top bar, lenses (income, poverty,
   unemployment, density, growth). Milestone: banners + lenses working.
3. **City View & Advisors** — citizens from age/sex/ethnicity, districts from sector GDP shares, Economy / People /
   Prosperity / Knowledge / Land advisors; Explorer over 160 districts and 222 parlimen.
4. **Resources & infrastructure** — palm oil/rubber/paddy from crops, minerals, rail from GTFS, highways from Natural
   Earth, ridership arcs as trade routes, wonders.
5. **Polish & ship** — UI text, Almanac (auto from catalogue metadata, bilingual titles possible), `check` passing,
   OG image, deploy to Vercel as a static site.

## 6. Deployment

Static site (`web/`) → GitHub repo → Vercel project **msiaciv** (gives `msiaciv.vercel.app` if the subdomain is free;
fallbacks: `msia-civ`, `malaysiaciv`, `civmalaysia`, `negericiv`). `vercel.json` with cache headers for `/data/*.json`.

## 7. Network access needed

The build environment currently blocks these hosts; they must be allowed (claude.ai → Settings → Capabilities):
`storage.dosm.gov.my`, `storage.data.gov.my`, `api.data.gov.my`, `coastwatch.pfeg.noaa.gov` (ETOPO),
`esa-worldcover.s3.eu-central-1.amazonaws.com`, `naciscdn.org` (Natural Earth). For a CLI deploy also `api.vercel.com`.
