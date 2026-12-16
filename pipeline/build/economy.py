"""The economy: districts, states, cities (towns and conurbations) and the nation, from DOSM tables.

Yields (defined once in YIELDS, exported to nation.json so the UI and the Almanac describe exactly this):

* Gold       = GDP, RM per year at constant 2015 prices (DOSM). District GDP is only published for 2015–2020, so a
               district's latest-year GDP is its state's latest GDP for each of the five sectors, split among the
               state's districts in proportion to their 2020 GDP in that sector.
* Food       = workers in agriculture (incl. forestry and fishing)
* Production = workers in mining, manufacturing and construction
* Culture    = workers in services ("Services" in the UI: trade, finance, government, tourism, …)
               Workers by sector are not published below the state, so for each state and sector:
               workers = sector GDP ÷ DOSM's output per worker (productivity_state). A district's employed persons
               (Labour Force Survey) are then split across sectors in the proportions of its own sector GDP ÷ the
               state's output per worker.
* Science    = school teachers (MOE, primary + secondary) plus public-university academic staff (MOHE),
               where they teach.

Every figure is real data or a rule written here; a missing input stays null.
"""

from __future__ import annotations

import math
from collections import defaultdict

from ..core import names
from ..core.store import load_interim, save_interim, write_web
from ..sources.datagovmy import META, table
from .mapkit import add_ranks, footprints, label_anchor, land_shares, nearest_land

REQUIRES = ["_world", "dosm_geo", "dgm_population", "dgm_gdp", "dgm_income", "dgm_labour", "dgm_amenities",
            "dgm_health", "dgm_education", "dgm_land"]
PRODUCES = ["_economy", "cities.json", "states.json", "nation.json", "counties.json"]

SECTORS = {
    "p1": ("agriculture", "Agriculture, forestry & fishing"),
    "p2": ("mining", "Mining & quarrying (incl. oil & gas)"),
    "p3": ("manufacturing", "Manufacturing"),
    "p4": ("construction", "Construction"),
    "p5": ("services", "Services"),
}
SECTOR_KEYS = [k for k, _ in SECTORS.values()]
INDUSTRIES = {k: label for k, label in SECTORS.values()} | {"import_duties": "Import duties (national and state totals only)"}

YIELDS = [
    {"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Food", "color": "#7fbf3f", "unit": "workers",
     "industries": ["agriculture"],
     "description": "Workers in agriculture, forestry & fishing (incl. oil palm and rubber estates). Estimated: "
     "sector GDP ÷ DOSM output per worker in the state, scaled to the Labour Force Survey's employed persons."},
    {"key": "production", "icon": "y-production", "emoji": "⚙️", "label": "Production", "color": "#d9823b",
     "unit": "workers", "industries": ["manufacturing", "construction", "mining"],
     "description": "Workers in manufacturing, construction and mining (incl. oil & gas). Estimated the same way "
     "as Food."},
    {"key": "gold", "icon": "y-gold", "emoji": "💰", "label": "Gold", "color": "#f2c94c", "unit": "usd",
     "industries": [],
     "description": "Gross domestic product per year in ringgit at constant 2015 prices, counted where the work is "
     "done (DOSM GDP by state and by district). District GDP is published for 2015–2020 only: a district's "
     "latest figure is its state's latest GDP in each sector, split by the district's 2020 share of that sector. "
     "W.P. Putrajaya is inside W.P. Kuala Lumpur in DOSM's GDP tables."},
    {"key": "science", "icon": "y-science", "emoji": "🔬", "label": "Science", "color": "#4fa3e0",
     "unit": "workers", "industries": [],
     "description": "School teachers in government primary and secondary schools (MOE) plus academic staff of "
     "the public universities (MOHE), counted where they teach."},
    {"key": "culture", "icon": "y-culture", "emoji": "🛎️", "label": "Services", "color": "#b07ce0",
     "unit": "workers", "industries": ["services"],
     "description": "Workers in the services sector: trade, transport, finance, tourism, education, health and "
     "government. Estimated the same way as Food."},
]

# Conurbations: districts whose towns form one built-up area are one "city". First district = the city's seat.
METROS = {
    "Kuala Lumpur": ["W.P. Kuala Lumpur", "Petaling", "Gombak", "Ulu Langat", "Klang", "Sepang", "W.P. Putrajaya"],
    "George Town": ["Timur Laut", "Barat Daya", "Seberang Perai Utara", "Seberang Perai Tengah", "Seberang Perai Selatan"],
    "Johor Bahru": ["Johor Bahru", "Kulai"],
    "Kota Kinabalu": ["Kota Kinabalu", "Penampang", "Putatan"],
}
METRO_STATE = {"Kuala Lumpur": "W.P. Kuala Lumpur", "George Town": "Pulau Pinang", "Johor Bahru": "Johor",
               "Kota Kinabalu": "Sabah"}
METRO_RULE = ("Each administrative district is a city, named after its main town. Districts whose towns form one "
              "continuous built-up area are merged into one conurbation: Greater Kuala Lumpur (Klang Valley: "
              "Kuala Lumpur, Petaling, Gombak, Hulu Langat, Klang, Sepang, Putrajaya), Penang (George Town and "
              "Seberang Perai), Johor Bahru (with Kulai) and Kota Kinabalu (with Penampang and Putatan).")

# The main town of districts not named after it.
SEATS = {
    ("Perak", "Kinta"): "Ipoh", ("Perak", "Larut Dan Matang"): "Taiping", ("Perak", "Manjung"): "Seri Manjung",
    ("Perak", "Hilir Perak"): "Teluk Intan", ("Perak", "Batang Padang"): "Tapah", ("Perak", "Kerian"): "Parit Buntar",
    ("Perak", "Perak Tengah"): "Seri Iskandar", ("Perak", "Hulu Perak"): "Gerik", ("Perak", "Muallim"): "Tanjung Malim",
    ("Perak", "Kuala Kangsar"): "Kuala Kangsar", ("Perak", "Selama"): "Selama", ("Perak", "Bagan Datuk"): "Bagan Datuk",
    ("Kedah", "Kota Setar"): "Alor Setar", ("Kedah", "Kuala Muda"): "Sungai Petani", ("Kedah", "Kubang Pasu"): "Jitra",
    ("Kedah", "Padang Terap"): "Kuala Nerang", ("Kedah", "Langkawi"): "Kuah", ("Kedah", "Bandar Baharu"): "Serdang",
    ("Kedah", "Kota Setar "): "Alor Setar",
    ("Perlis", "Perlis"): "Kangar",
    ("Selangor", "Ulu Selangor"): "Kuala Kubu Bharu", ("Selangor", "Kuala Langat"): "Banting",
    ("Selangor", "Sabak Bernam"): "Sabak", ("Selangor", "Kuala Selangor"): "Kuala Selangor",
    ("Melaka", "Melaka Tengah"): "Melaka", ("Melaka", "Alor Gajah"): "Alor Gajah", ("Melaka", "Jasin"): "Jasin",
    ("Negeri Sembilan", "Seremban"): "Seremban", ("Negeri Sembilan", "Port Dickson"): "Port Dickson",
    ("Pahang", "Lipis"): "Kuala Lipis", ("Pahang", "Rompin"): "Kuala Rompin", ("Pahang", "Cameron Highlands"): "Tanah Rata",
    ("Terengganu", "Hulu Terengganu"): "Kuala Berang", ("Terengganu", "Setiu"): "Bandar Permaisuri",
    ("Terengganu", "Kemaman"): "Chukai",
    ("Kelantan", "Jeli"): "Jeli",
    ("W.P. Labuan", "W.P. Labuan"): "Labuan", ("W.P. Kuala Lumpur", "W.P. Kuala Lumpur"): "Kuala Lumpur",
    ("W.P. Putrajaya", "W.P. Putrajaya"): "Putrajaya",
}


def year_of(d) -> int:
    return int(str(d)[:4])


def latest(rows: list[dict], *, where=lambda r: True) -> tuple[int, list[dict]]:
    rows = [r for r in rows if where(r)]
    y = max(year_of(r["date"]) for r in rows)
    return y, [r for r in rows if year_of(r["date"]) == y]


def by_district(rows, value, where=lambda r: True, agg=None):
    """{(state, district): value} for the latest year of `rows` matching `where`. agg='sum' adds duplicates
    (e.g. districts merged by names.MERGED_INTO); otherwise duplicates are added too when they are counts."""
    y, rows = latest(rows, where=where)
    out: dict = defaultdict(float)
    seen = defaultdict(int)
    for r in rows:
        k = names.key(r["state"], r["district"])
        v = value(r)
        if k is None or v is None:
            continue
        out[k] += v
        seen[k] += 1
    if agg != "sum":
        out = {k: v / seen[k] for k, v in out.items()}  # averages for rates
    return y, dict(out)


def pop_tables(pop_i):
    """District, state and national population series (persons) for both sexes, all ages, all ethnic groups."""
    def total(r):
        return r["sex"] == "both" and r["age"] == "overall" and r["ethnicity"] == "overall"

    dist: dict = defaultdict(lambda: defaultdict(float))
    for r in table(pop_i, "population_district"):
        if total(r) and (k := names.key(r["state"], r["district"])):
            dist[k][year_of(r["date"])] += r["population"] * 1000
    state: dict = defaultdict(dict)
    for r in table(pop_i, "population_state"):
        if total(r):
            state[names.state(r["state"])][year_of(r["date"])] = r["population"] * 1000
    nation = {year_of(r["date"]): r["population"] * 1000 for r in table(pop_i, "population_malaysia") if total(r)}
    return dist, state, nation


def growth_rate(series: dict, y0: int, y1: int):
    a, b = series.get(y0), series.get(y1)
    if not a or not b:
        return None
    g = b / a - 1
    return round(g, 4) if abs(g) <= 0.25 else None


def gdp_model(gdp_i):
    """State GDP by sector (latest year, RM), district GDP by sector (apportioned, RM), productivity (RM/worker)."""
    st_rows = [r for r in table(gdp_i, "gdp_state_real_supply") if r["series"] == "abs"]
    gy = max(year_of(r["date"]) for r in st_rows)
    state = defaultdict(dict)
    for r in st_rows:
        if year_of(r["date"]) == gy and r["value"] is not None:
            state[names.state(r["state"])][r["sector"]] = r["value"] * 1e6
    d_rows = [r for r in table(gdp_i, "gdp_district_real_supply") if r["series"] == "abs"]
    dy = max(year_of(r["date"]) for r in d_rows)
    dist20 = defaultdict(dict)
    for r in d_rows:
        if year_of(r["date"]) == dy and r["value"] is not None and (k := names.key(r["state"], r["district"])):
            dist20[k][r["sector"]] = dist20[k].get(r["sector"], 0) + r["value"] * 1e6
    # Apportion: district share of its state's sector total in the district year.
    st_tot20 = defaultdict(lambda: defaultdict(float))
    for (s, _), secs in dist20.items():
        for sec, v in secs.items():
            st_tot20[s][sec] += v
    dist = {}
    for (s, d), secs in dist20.items():
        out = {}
        for sec in SECTORS:
            tot = st_tot20[s].get(sec)
            sv = state.get(s, {}).get(sec)
            if not secs.get(sec) and sec in secs:
                out[sec] = 0.0  # no output in this sector (Kuala Lumpur's farms, Labuan's mines)
            else:
                out[sec] = sv * secs.get(sec, 0) / tot if tot and sv is not None else None
        dist[(s, d)] = out
    prod_rows = [r for r in table(gdp_i, "productivity_state") if r["series"] == "abs"]
    py = max(year_of(r["date"]) for r in prod_rows)
    prod = defaultdict(dict)
    for r in prod_rows:
        if year_of(r["date"]) == py:
            prod[names.state(r["state"])][r["sector"]] = r["output_employment"]
    return gy, dy, py, state, dist, prod


NATIONAL_PROD: dict = {}


def sector_jobs(gdp_secs: dict, prod: dict, employed: float | None):
    """{sector key: workers} from sector GDP ÷ output per worker, scaled to `employed` when given. A sector with
    no output has no workers; a state without a productivity figure for a sector uses the national one."""
    raw = {}
    for sec, (key, _) in SECTORS.items():
        g, p = gdp_secs.get(sec), (prod or {}).get(sec) or NATIONAL_PROD.get(sec)
        raw[key] = 0.0 if g == 0 else (g / p if g is not None and p else None)
    if any(v is None for v in raw.values()):
        return {k: None for k in SECTOR_KEYS}
    tot = sum(raw.values())
    scale = employed / tot if employed and tot else 1.0
    return {k: round(v * scale) for k, v in raw.items()}


def profile(*, population, employed, gdp_secs, gdp_total, gdp_year, prod, science, income, unemployment, extra=None):
    jobs = sector_jobs(gdp_secs or {}, prod or {}, employed) if gdp_secs else {k: None for k in SECTOR_KEYS}
    yields = {}
    for y in YIELDS:
        if y["key"] == "gold":
            yields["gold"] = round(gdp_total) if gdp_total is not None else None
        elif y["key"] == "science":
            yields["science"] = science
        else:
            vals = [jobs[k] for k in y["industries"]]
            yields[y["key"]] = None if any(v is None for v in vals) else sum(vals)
    by_ind = None
    if gdp_secs:
        by_ind = {key: (round(gdp_secs[sec]) if gdp_secs.get(sec) is not None else None) for sec, (key, _) in SECTORS.items()}
    return {
        "population": round(population) if population else None,
        "yields": yields,
        "jobs": jobs,
        "employed": round(employed) if employed else None,
        "median_income": income,          # median monthly household income, RM
        "median_rent": None, "home_value": None, "rent_burden": None,
        "unemployment": unemployment,
        "gdp": round(gdp_total) if gdp_total is not None else None,
        "gdp_year": gdp_year if gdp_total is not None else None,
        "gdp_by_industry": by_ind,
        "gdp_undisclosed": None,
        "gdp_estimated": None,
        **(extra or {}),
    }


def build() -> None:
    world = load_interim("_world")
    geo = load_interim("dosm_geo")
    pop_i, gdp_i = load_interim("dgm_population"), load_interim("dgm_gdp")
    inc_i, lab_i = load_interim("dgm_income"), load_interim("dgm_labour")
    edu_i, am_i, hl_i = load_interim("dgm_education"), load_interim("dgm_amenities"), load_interim("dgm_health")

    states_w = world["states"]                     # fips codes in world order
    geoids = world["counties"]                     # district geoids in world order
    dist_list = []
    for d in geo["districts"]:
        sc, dc = (int(v) for v in d["code"].split("_"))
        dist_list.append({"geoid": f"{sc:02d}{dc:02d}", "state": names.state(d["state"]), "name": d["name"]})
    by_geoid = {d["geoid"]: d for d in dist_list}
    key_of = {g: (by_geoid[g]["state"], by_geoid[g]["name"]) for g in geoids}
    geoid_of = {v: k for k, v in key_of.items()}
    state_meta = {f"{s['code']:02d}": s for s in geo["states"]}
    state_name = {f: names.state(state_meta[f]["name"]) for f in states_w}
    fips_of = {v: k for k, v in state_name.items()}

    # --- inputs ---------------------------------------------------------------------------------
    dpop, spop, npop = pop_tables(pop_i)
    pop_year = max(npop)
    years = sorted(npop)
    g0 = 2021 if 2021 in npop else years[0]
    gy, gdy, py, gdp_state, gdp_dist, prod = gdp_model(gdp_i)
    NATIONAL_PROD.clear()
    NATIONAL_PROD.update(prod.get("Malaysia") or {})

    lfs = table(lab_i, "lfs_district")
    ly, emp_d = by_district(lfs, lambda r: r["lf_employed"] * 1000 if r["lf_employed"] is not None else None, agg="sum")
    _, urate_d = by_district(lfs, lambda r: r["u_rate"] / 100 if r["u_rate"] is not None else None)
    _, prate_d = by_district(lfs, lambda r: r["p_rate"] / 100 if r["p_rate"] is not None else None)
    lfs_s_rows = [r for r in table(lab_i, "lfs_state_sex") if r["sex"] == "both"]
    lsy = max(year_of(r["date"]) for r in lfs_s_rows)
    lfs_s = {names.state(r["state"]): r for r in lfs_s_rows if year_of(r["date"]) == lsy}
    # States without districts: their one district takes the state's LFS figures.
    for st in names.SINGLE_DISTRICT:
        k = (st, st)
        r = lfs_s.get(st)
        if r and k not in emp_d:
            emp_d[k] = r["lf_employed"] * 1000
            urate_d[k] = r["u_rate"] / 100
            prate_d[k] = r["p_rate"] / 100

    hies = table(inc_i, "hies_district")
    iy, inc_med = by_district(hies, lambda r: r["income_median"])
    _, inc_mean = by_district(hies, lambda r: r["income_mean"])
    _, spend = by_district(hies, lambda r: r["expenditure_mean"])
    _, gini = by_district(hies, lambda r: r["gini"])
    _, pov = by_district(table(inc_i, "hh_poverty_district"), lambda r: r["poverty_absolute"] / 100 if r["poverty_absolute"] is not None else None)
    st_inc_rows = table(inc_i, "hh_income_state")
    siy = max(year_of(r["date"]) for r in st_inc_rows)
    st_inc = {names.state(r["state"]): r["income_median"] for r in st_inc_rows if year_of(r["date"]) == siy}
    st_pov_rows = table(inc_i, "hh_poverty_state")
    spy = max(year_of(r["date"]) for r in st_pov_rows)
    st_pov = {names.state(r["state"]): r["poverty_absolute"] / 100 for r in st_pov_rows if year_of(r["date"]) == spy and r["poverty_absolute"] is not None}

    ty, teachers = by_district(table(edu_i, "teachers_district"), lambda r: r["teachers"],
                               where=lambda r: r["sex"] == "both", agg="sum")
    _, students = by_district(table(edu_i, "enrolment_school_district"), lambda r: r["students"],
                              where=lambda r: r["sex"] == "both", agg="sum")
    _, schools = by_district(table(edu_i, "schools_district"), lambda r: r["schools"],
                             where=lambda r: r["stage"] in ("primary", "secondary"), agg="sum")
    uni_rows = table(edu_i, "lecturers_uni")
    uy = max(year_of(r["date"]) for r in uni_rows)
    lecturers = {r["university"]: r["staff"] for r in uni_rows
                 if year_of(r["date"]) == uy and r["citizenship"] == "all" and r["sex"] == "both" and r["university"] != "All Universities"}
    uni_state = {r["university"]: names.state(r["state"]) for r in uni_rows if r["university"] != "All Universities"}
    from .universities import UNIVERSITY_DISTRICT  # main campus district per university (a published list)
    lect_d = defaultdict(int)
    for u, n in lecturers.items():
        k = UNIVERSITY_DISTRICT.get(u)
        if k and n:
            lect_d[k] += n

    _, life = by_district(table(hl_i, "life_expectancy_district"), lambda r: r["life_expectancy"], where=lambda r: r["sex"] == "both")
    _, births = by_district(table(hl_i, "births_district_sex"), lambda r: r["rate"], where=lambda r: r["sex"] == "both")
    _, beds = by_district(table(hl_i, "hospital_beds"), lambda r: r["beds"], where=lambda r: r["type"] == "all", agg="sum")
    am = table(am_i, "hh_access_amenities")
    _, water_d = by_district(am, lambda r: r["piped_water"] / 100 if r["piped_water"] is not None else None)
    _, elec_d = by_district(am, lambda r: r["electricity"] / 100 if r["electricity"] is not None else None)
    _, sanit_d = by_district(am, lambda r: r["sanitation"] / 100 if r["sanitation"] is not None else None)

    # Ethnic composition and age (latest year) per district.
    eth = defaultdict(dict)
    ages = defaultdict(lambda: defaultdict(float))
    for r in table(pop_i, "population_district"):
        if year_of(r["date"]) != pop_year or r["sex"] != "both":
            continue
        k = names.key(r["state"], r["district"])
        if not k:
            continue
        if r["age"] == "overall" and r["ethnicity"] != "overall":
            eth[k][r["ethnicity"]] = eth[k].get(r["ethnicity"], 0) + r["population"] * 1000
        elif r["ethnicity"] == "overall" and r["age"] != "overall":
            ages[k][r["age"]] += r["population"] * 1000

    def median_age(hist):
        if not hist:
            return None
        bands = sorted(((85, 95) if a == "85+" else tuple(int(x) for x in a.split("-")), n) for a, n in hist.items())
        tot = sum(n for _, n in bands)
        acc = 0.0
        for (lo, hi), n in bands:
            if acc + n >= tot / 2 and n:
                return round(lo + (tot / 2 - acc) / n * (hi + 1 - lo), 1)
            acc += n
        return None

    # --- districts --------------------------------------------------------------------------------
    land_km2 = defaultdict(float)  # from hex counts: map units² → km² (approximate; for density only)
    from ..core.geo import MAP_SCALE
    hex_km2 = 3 * math.sqrt(3) / 2 * (world["grid"]["radius"] / MAP_SCALE) ** 2
    samples = world["county_samples"]
    for cell, smp in enumerate(samples):
        for k in smp:
            if k >= 0:
                land_km2[geoids[k]] += hex_km2 / 7
    rows_d = {}
    for g in geoids:
        k = key_of[g]
        series = dpop.get(k, {})
        p = series.get(pop_year)
        science = (teachers.get(k) or 0) + lect_d.get(k, 0) if (k in teachers or k in lect_d) else None
        rows_d[g] = {
            "geoid": g, "name": k[1], "state": state_meta[g[:2]]["abbr"], "state_name": k[0],
            "population": round(p) if p else None,
            "pop_series": {str(y): round(series[y]) if series.get(y) else None for y in years},
            "growth": growth_rate(series, g0, pop_year),
            "employed": emp_d.get(k), "unemployment": urate_d.get(k), "participation": prate_d.get(k),
            "gdp_secs": gdp_dist.get(k),
            "income": inc_med.get(k), "income_mean": inc_mean.get(k), "spending": spend.get(k),
            "gini": gini.get(k), "poverty": pov.get(k),
            "teachers": teachers.get(k), "lecturers": lect_d.get(k) or None, "science": science,
            "students": students.get(k), "schools": schools.get(k),
            "life": life.get(k), "births": births.get(k), "beds": beds.get(k),
            "piped_water": water_d.get(k), "electricity": elec_d.get(k), "sanitation": sanit_d.get(k),
            "ethnic": eth.get(k), "median_age": median_age(ages.get(k)), "ages": dict(ages.get(k, {})),
            "land_km2": round(land_km2[g], 1) or None,
        }
    def dprofile(g):
        r = rows_d[g]
        secs = r["gdp_secs"]
        if not secs and r["state_name"] == "W.P. Putrajaya":
            # Putrajaya's output is inside Kuala Lumpur's GDP: no GDP of its own, but its workers are split by
            # Kuala Lumpur's sector mix so the Food/Production/Services yields exist.
            kl = gdp_dist.get(("W.P. Kuala Lumpur", "W.P. Kuala Lumpur")) or {}
            jobs = sector_jobs(kl, prod.get("W.P. Kuala Lumpur") or {}, r["employed"])
            p = profile(population=r["population"], employed=r["employed"], gdp_secs=None, gdp_total=None,
                        gdp_year=gy, prod=None, science=r["science"], income=r["income"], unemployment=r["unemployment"])
            p["jobs"] = jobs
            for y in YIELDS:
                if y["industries"]:
                    p["yields"][y["key"]] = sum(jobs[k] for k in y["industries"]) if all(jobs[k] is not None for k in y["industries"]) else None
            return p
        tot = sum(v for v in secs.values() if v is not None) if secs and all(v is not None for v in secs.values()) else None
        return profile(population=r["population"], employed=r["employed"], gdp_secs=secs, gdp_total=tot, gdp_year=gy,
                       prod=prod.get(r["state_name"]), science=r["science"], income=r["income"],
                       unemployment=r["unemployment"])

    # --- cities -------------------------------------------------------------------------------------
    members: dict[str, list[str]] = {}
    city_names: dict[str, tuple[str, str]] = {}
    in_metro = set()
    for name, dists in METROS.items():
        gs = []
        for d in dists:
            st = d if d in names.SINGLE_DISTRICT else METRO_STATE[name]
            if d not in names.SINGLE_DISTRICT and (st, d) not in geoid_of:
                st = "Selangor" if name == "Kuala Lumpur" else st
            g = geoid_of.get((st, d))
            if g is None:
                raise RuntimeError(f"metro {name}: no district {d}")
            gs.append(g)
        members[gs[0]] = gs
        in_metro.update(gs)
        city_names[gs[0]] = (name, f"Greater {name}" if name != "George Town" else "Penang (George Town–Seberang Perai)")
    for g in geoids:
        if g not in in_metro:
            k = key_of[g]
            seat = SEATS.get(k, k[1].replace("W.P. ", ""))
            members[g] = [g]
            city_names[g] = (seat, f"{k[1]} District, {k[0]}" if k[0] not in names.SINGLE_DISTRICT else k[0])
    from ..core.hexgrid import HexGrid
    grid = HexGrid(**world["grid"])
    world_for_fp = {**world, "counties": geoids}
    fps = footprints(world_for_fp, members)
    grid_cols = world["grid"]["cols"]
    R = world["grid"]["radius"]

    def center(c):
        col, row = c % grid_cols, c // grid_cols
        return math.sqrt(3) * R * (col + 0.5 * (row & 1)), 1.5 * R * row

    developed = world["pct"]["developed"]
    cities = []
    taken = set()
    for cid, gs in members.items():
        cells = sorted(fps.get(cid, set()))
        seat_cells = [c for c in cells if geoids[world["county"][c]] == gs[0]] if cells else []
        pool = seat_cells or cells
        if pool:
            # the seat district's most built-up hex (ties: most central)
            mx = sum(center(c)[0] for c in pool) / len(pool)
            my = sum(center(c)[1] for c in pool) / len(pool)
            free = [c for c in pool if c not in taken] or pool
            cell = max(free, key=lambda c: (developed[c], -math.hypot(center(c)[0] - mx, center(c)[1] - my)))
        else:
            # a district smaller than a hex: the land cell holding most of its samples
            votes = defaultdict(int)
            k0 = geoids.index(gs[0])
            for c, smp in enumerate(samples):
                votes[c] += sum(1 for k in smp if k == k0)
            cell = max(votes, key=votes.get)
            if world["owner"][cell] < 0:
                x, y = center(cell)
                cell = nearest_land(grid, world["owner"], cell, x, y, -1)
        taken.add(cell)
        px, py_ = center(cell)
        dprofs = [dprofile(g) for g in gs]
        rs = [rows_d[g] for g in gs]

        def ssum(vals):
            return None if any(v is None for v in vals) else sum(vals)

        pop = ssum([r["population"] for r in rs])
        emp = ssum([r["employed"] for r in rs])
        jobs = {k: ssum([p["jobs"][k] for p in dprofs]) for k in SECTOR_KEYS}
        # Putrajaya has no GDP of its own (inside KL's): a metro's GDP is the sum of the members that have one.
        gdp = sum(p["gdp"] for p in dprofs if p["gdp"] is not None) if any(p["gdp"] is not None for p in dprofs) else None
        gdp_by = {k: (sum((p["gdp_by_industry"] or {}).get(k) or 0 for p in dprofs) if gdp is not None else None) for k in SECTOR_KEYS}
        sci = sum(r["science"] or 0 for r in rs) if any(r["science"] for r in rs) else None

        def wmean(key):
            vals = [(r[key], r["population"]) for r in rs if r[key] is not None and r["population"]]
            return round(sum(v * w for v, w in vals) / sum(w for _, w in vals), 4) if vals else None

        yields = {"gold": gdp, "science": sci}
        for y in YIELDS:
            if y["industries"]:
                yields[y["key"]] = ssum([jobs[k] for k in y["industries"]])
        series = {str(yv): ssum([r["pop_series"][str(yv)] for r in rs]) for yv in years}
        st_names = []
        for g in gs:
            a = state_meta[g[:2]]["abbr"]
            if a not in st_names:
                st_names.append(a)
        name, full = city_names[cid]
        cities.append({
            "id": cid, "name": name, "full": full, "states": st_names,
            "metro": len(gs) > 1 or (pop or 0) >= 250_000,
            "capital": cid == geoid_of[("W.P. Kuala Lumpur", "W.P. Kuala Lumpur")],
            "x": round(px, 1), "y": round(py_, 1), "cell": cell,
            "population": pop, "employed": emp, "yields": yields, "jobs": jobs,
            "median_income": round(wmean("income")) if wmean("income") is not None else None,
            "median_rent": None, "home_value": None, "rent_burden": None,
            "unemployment": wmean("unemployment"),
            "gdp": gdp, "gdp_year": gy if gdp is not None else None,
            "gdp_by_industry": gdp_by if gdp is not None else None, "gdp_undisclosed": None,
            "gdp_estimated": SECTOR_KEYS if gdp is not None else None,
            "growth": growth_rate({int(k): v for k, v in series.items() if v}, g0, pop_year),
            "growth_years": [g0, pop_year],
            "counties": sorted(gs),
            "footprint": sorted(set(cells) | {cell}),
            "pop_series": series,
            "poverty": wmean("poverty"), "gini": wmean("gini"), "life_expectancy": wmean("life"),
        })
    cities = [c for c in cities if c["population"]]
    cities.sort(key=lambda c: -c["population"])
    add_ranks(cities)
    write_web("cities.json", cities)

    # --- states -------------------------------------------------------------------------------------
    owner = world["owner"]
    states_out = []
    sci_state = defaultdict(int)
    for g, r in rows_d.items():
        if r["science"]:
            sci_state[g[:2]] += r["science"]
    for s_idx, f in enumerate(states_w):
        sname = state_name[f]
        meta = state_meta[f]
        series = spop.get(sname, {})
        lf = lfs_s.get(sname)
        secs = gdp_state.get(sname)
        if sname == "W.P. Putrajaya":
            secs = None  # inside Kuala Lumpur in DOSM's GDP tables
        tot = secs.get("p0") if secs else None
        prof = profile(
            population=series.get(pop_year), employed=lf["lf_employed"] * 1000 if lf else None,
            gdp_secs={k: secs.get(k) for k in SECTORS} if secs else None, gdp_total=tot, gdp_year=gy,
            prod=prod.get(sname), science=sci_state.get(f) or None, income=st_inc.get(sname),
            unemployment=round(lf["u_rate"] / 100, 4) if lf and lf["u_rate"] is not None else None,
        )
        states_out.append({
            "fips": f, "abbr": meta["abbr"], "name": meta["name"], **prof,
            "growth": growth_rate(series, g0, pop_year), "growth_years": [g0, pop_year],
            "pop_series": {str(y): round(series[y]) if series.get(y) else None for y in years},
            "poverty": st_pov.get(sname),
            "label": label_anchor(grid, owner, s_idx, meta["name"]),
            "land": land_shares(world, s_idx),
            "energy": None,
        })
    for key in [y["key"] for y in YIELDS]:
        have = sorted((s for s in states_out if s["yields"].get(key) is not None), key=lambda s: -s["yields"][key])
        for r, s in enumerate(have, 1):
            s.setdefault("ranks", {})[key] = r
    for s in states_out:
        s.setdefault("ranks", {})
        for key in [y["key"] for y in YIELDS]:
            s["ranks"].setdefault(key, None)
    write_web("states.json", states_out)

    # --- nation -------------------------------------------------------------------------------------
    nat_secs = gdp_state.get("Malaysia") or {}
    if not nat_secs:  # sum of states + supra
        for s, secs in gdp_state.items():
            for k, v in secs.items():
                nat_secs[k] = nat_secs.get(k, 0) + (v or 0)
    lf_n = lfs_s.get("Malaysia")
    emp_n = lf_n["lf_employed"] * 1000 if lf_n else sum(r["lf_employed"] * 1000 for st, r in lfs_s.items() if r["lf_employed"])
    if not lf_n:
        lab = sum(r["lf"] for r in lfs_s.values() if r["lf"])
        une = sum(r["lf_unemployed"] for r in lfs_s.values() if r["lf_unemployed"])
        lf_n = {"u_rate": 100 * une / lab if lab else None}
    nat = profile(
        population=npop[pop_year], employed=emp_n,
        gdp_secs={k: nat_secs.get(k) for k in SECTORS}, gdp_total=nat_secs.get("p0"), gdp_year=gy,
        prod=prod.get("Malaysia"), science=sum(sci_state.values()) or None, income=st_inc.get("Malaysia"),
        unemployment=round(lf_n["u_rate"] / 100, 4) if lf_n and lf_n.get("u_rate") is not None else None,
    )
    nat["growth"] = growth_rate(npop, g0, pop_year)
    nat["growth_years"] = [g0, pop_year]
    nat["poverty"] = st_pov.get("Malaysia")
    nat["gdp_by_industry"]["import_duties"] = round(nat_secs["p6"]) if nat_secs.get("p6") is not None else None
    write_web("nation.json", {
        "vintage": f"DOSM population estimates {pop_year}; Labour Force Survey {lsy}; HIES {siy}",
        "year": pop_year,
        "gdp_vintage": f"DOSM GDP by state, {gy} (constant 2015 prices); district shares {gdy}",
        "currency": "RM",
        "nation": nat,
        "yields": YIELDS,
        "industries": INDUSTRIES,
        "city_rule": METRO_RULE,
    })

    # --- districts table (counties.json) ----------------------------------------------------------
    city_of = {g: cid for cid, gs in members.items() for g in gs if cid in {c["id"] for c in cities}}
    pct = world["pct"]
    dsamp = defaultdict(list)
    for cell, smp in enumerate(samples):
        for k in smp:
            if k >= 0:
                dsamp[k].append(cell)
    fields = [
        ("geoid", "Code", "text", None, "neutral", "dosm_geo", "DOSM state code + district code."),
        ("name", "District", "text", None, "neutral", "dosm_geo", "Administrative district."),
        ("state", "State", "text", None, "neutral", "dosm_geo", "State or federal territory."),
        ("population", "Population", "int", "people", "neutral", "dgm_population", f"DOSM population estimate, {pop_year}."),
        ("land_km2", "Land area", "km2", "km²", "neutral", "dosm_geo", "Approximate: from the district's share of map hexes."),
        ("density", "Density", "float", "people / km²", "neutral", "dgm_population", "Population ÷ land area."),
        ("growth", "Growth", "pct", f"{g0}–{pop_year}", "neutral", "dgm_population", "Population change."),
        ("income", "Median income", "usd", "RM / month", "good", "dgm_income", f"Median monthly gross household income (HIES {iy})."),
        ("spending", "Spending", "usd", "RM / month", "neutral", "dgm_income", f"Mean monthly household consumption expenditure (HIES {iy})."),
        ("poverty", "Poverty", "pct", "households", "bad", "dgm_income", "Share of households below the poverty line income (absolute poverty)."),
        ("gini", "Gini", "float", "index", "bad", "dgm_income", "Gini coefficient of household income (0 = equal)."),
        ("unemployment", "Unemployment", "pct", "of labour force", "bad", "dgm_labour", f"Labour Force Survey {ly}."),
        ("participation", "Participation", "pct", "of working age", "neutral", "dgm_labour", f"Labour force participation rate, {ly}."),
        ("median_age", "Median age", "years", "years", "neutral", "dgm_population", "From 5-year age groups."),
        ("bumi_share", "Bumiputera", "pct", "of residents", "neutral", "dgm_population", "Malay and other Bumiputera, of all residents incl. non-citizens."),
        ("chinese_share", "Chinese", "pct", "of residents", "neutral", "dgm_population", "Chinese, of all residents."),
        ("indian_share", "Indian", "pct", "of residents", "neutral", "dgm_population", "Indian, of all residents."),
        ("noncitizen_share", "Non-citizens", "pct", "of residents", "neutral", "dgm_population", "Non-citizens, of all residents."),
        ("life", "Life expectancy", "years", "years at birth", "good", "dgm_health", "Life expectancy at birth, both sexes."),
        ("births", "Birth rate", "float", "per 1,000 people", "neutral", "dgm_health", "Crude birth rate."),
        ("beds", "Hospital beds", "int", "beds", "good", "dgm_health", "Hospital beds (all hospital types)."),
        ("teachers", "Teachers", "int", "teachers", "good", "dgm_education", f"Government school teachers, {ty}."),
        ("students_per_teacher", "Pupils per teacher", "float", "students / teacher", "bad", "dgm_education", "Enrolment ÷ teachers."),
        ("piped_water", "Piped water", "pct", "households", "good", "dgm_amenities", "Households with piped water."),
        ("electricity", "Electricity", "pct", "households", "good", "dgm_amenities", "Households with electricity."),
        ("gdp", "GDP", "usd", "RM / year", "good", "dgm_gdp", f"{gy}, constant 2015 prices; apportioned from state GDP by {gdy} district shares."),
        ("forest", "Forest", "pct", "of land", "neutral", "worldcover", "Tree cover and mangrove share of the district's hexes."),
        ("crop", "Cropland", "pct", "of land", "neutral", "worldcover", "Cropland share."),
        ("developed", "Built-up", "pct", "of land", "neutral", "worldcover", "Built-up share."),
        ("cbsa", "City", "text", None, "neutral", "dosm_geo", "The city or conurbation this district belongs to."),
        ("cell", "Hex", "int", None, "neutral", "dosm_geo", "A representative hex."),
    ]
    cols = [f[0] for f in fields]
    out_rows = []
    econ = {}
    for idx, g in enumerate(geoids):
        r = rows_d[g]
        p = dprofile(g)
        e = r["ethnic"] or {}
        etot = sum(e.values()) or None
        share = (lambda *ks: round(sum(e.get(k, 0) for k in ks) / etot, 4) if etot else None)
        cells = dsamp.get(idx, [])
        def landpct(k):
            return round(sum(pct[k][c] for c in cells) / len(cells) / 100, 3) if cells else None
        rep = max(cells, key=lambda c: (sum(1 for k in samples[c] if k == idx), developed[c])) if cells else None
        vals = {
            "geoid": g, "name": r["name"], "state": r["state"], "population": r["population"],
            "land_km2": r["land_km2"],
            "density": round(r["population"] / r["land_km2"], 1) if r["population"] and r["land_km2"] else None,
            "growth": r["growth"], "income": r["income"], "spending": r["spending"], "poverty": r["poverty"],
            "gini": r["gini"], "unemployment": r["unemployment"], "participation": r["participation"],
            "median_age": r["median_age"],
            "bumi_share": share("bumi_malay", "bumi_other"), "chinese_share": share("chinese"),
            "indian_share": share("indian"), "noncitizen_share": share("other_noncitizen"),
            "life": r["life"], "births": r["births"], "beds": round(r["beds"]) if r["beds"] else None,
            "teachers": round(r["teachers"]) if r["teachers"] else None,
            "students_per_teacher": round(r["students"] / r["teachers"], 1) if r["students"] and r["teachers"] else None,
            "piped_water": r["piped_water"], "electricity": r["electricity"], "gdp": p["gdp"],
            "forest": landpct("forest"), "crop": landpct("crop"), "developed": landpct("developed"),
            "cbsa": city_of.get(g), "cell": rep,
        }
        out_rows.append([vals[c] for c in cols])
        econ[g] = {**vals, "state_name": r["state_name"], "jobs": p["jobs"], "ethnic": r["ethnic"], "ages": r["ages"], "yields": p["yields"]}
    write_web("counties.json", {
        "vintage": f"DOSM {pop_year} population; HIES {iy}; LFS {ly}",
        "fields": [{"key": k, "label": l, "format": f, "unit": u, "higher_is": h, "source": s, "description": d}
                   for k, l, f, u, h, s, d in fields],
        "columns": cols,
        "rows": out_rows,
    })
    save_interim("_economy", {"year": pop_year, "growth_years": [g0, pop_year], "districts": econ,
                              "members": members, "fields": fields})
    print(f"    {len(cities)} cities ({sum(1 for c in cities if len(c['counties']) > 1)} conurbations), "
          f"{len(states_out)} states; population {pop_year}, GDP {gy}, LFS {ly}, HIES {iy}")
