"""Timeline: every yearly figure the public tables give for each district, state and the nation, 2015 → latest.

Writes timeline.json, the history the map plays back and the base the projection engine (web/js/timeline/engine.js)
extends to 2030. Every value is either published or made by one rule written here; each series lists which of its
years are estimates, so the UI can mark them.

Measures (district level, with the years DOSM publishes):

* population    persons, 2020–2026 (DOSM district estimates). 2000–2019 are estimates: 2020 back-cast with the
                state's published yearly growth; a year whose growth is a rebasing step (Census 2010, Census 2020:
                more than 1.5 points from the state's median growth) uses that median instead.
* gdp           RM/yr at constant 2015 prices. 2015–2020 published by district; 2021–latest are estimates: the
                state's published GDP in each of the five sectors × the district's 2020 share of that sector.
* gdp_pc        gdp ÷ population (RM per person).
* income        median gross monthly household income, RM (HIES 2019, 2022, 2024).
* spending      mean monthly household consumption, RM (HIES 2022, 2024).
* poverty       share of households below the Poverty Line Income (HIES 2019, 2022, 2024).
* gini          Gini coefficient of household income (HIES 2019, 2022, 2024).
* unemployment  unemployed ÷ labour force (LFS 2018–latest).
* employed      employed persons (LFS 2018–latest).
* births        live births per 1,000 people (2020–latest).
* life          life expectancy at birth, both sexes (2021–latest).
* basket        cost of a fixed basket of 20 everyday items (BASKET: onions, garlic, ginger, potatoes, cucumber,
                carrots, tomatoes, chicken, fish, eggs, sugar, cooking oil, flour, sardines, instant noodles, coconut
                milk, Milo, chilli sauce) in each district, June of each year from 2022 (PriceCatcher, KPDN). For each
                item, the district's median price ÷ the median across districts; the district's price level is the
                geometric mean of those ratios over the items it has (at least 14); its basket cost = that level ×
                the basket at median prices. KPDN districts that fall in one administrative district are averaged,
                weighted by price records.

State-level measures (one figure per state, shared by its districts on the map; "level": "state"):

* wages         median monthly salary & wages of employees, RM at constant prices (2010–latest)
* deaths        deaths per 1,000 people (2000–latest)
* doctors       doctors per 10,000 people (MOH, 2014–2022)
* treated_water share of living quarters with treated water (2000–latest)
and, for states and the nation, births and life expectancy from 2000/2001 and unemployment from the quarterly LFS
(annual mean of the four quarters) where the annual series has no figure yet.
National only: cars, new car registrations per 1,000 people (JPJ, 2000–latest). JPJ files most registrations since
2016 under dealer e-registration ("Rakan Niaga") rather than a state, so registrations are not mapped by state.

Federal territories and Perlis take their state's LFS series (DOSM publishes them as states).
Hex shares (which districts cover which hex, and how much of each district) are exported too, so the browser can
recolour the map for any year exactly the way lenses.py does for the latest one.
"""

from __future__ import annotations

from collections import Counter, defaultdict

import math

from ..core import names
from ..core.geo import MAP_SCALE
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, save_interim, write_web
from ..sources.datagovmy import table

REQUIRES = ["_world", "_economy", "dgm_population", "dgm_gdp", "dgm_income", "dgm_labour", "dgm_health", "dgm_state", "dgm_vehicles", "dgm_pricecatcher"]
PRODUCES = ["timeline.json", "_timeline"]

FIRST_YEAR = 2000
HORIZON = 2030

MEASURES = [
    {"id": "population", "name": "Population", "unit": "people", "format": "int", "kind": "count", "higher_is": "neutral",
     "source": "dgm_population", "note": "DOSM district estimates from 2020; 2015–2019 back-cast with the state's growth."},
    {"id": "gdp", "name": "GDP", "unit": "RM / year (2015 prices)", "format": "usd", "kind": "money", "higher_is": "good",
     "source": "dgm_gdp", "note": "Published by district to 2020; later years split from state GDP by 2020 sector shares."},
    {"id": "gdp_pc", "name": "GDP per person", "unit": "RM per person", "format": "usd", "kind": "money",
     "higher_is": "good", "source": "dgm_gdp", "note": "GDP ÷ population."},
    {"id": "income", "name": "Income", "unit": "median household income, RM / month", "format": "usd", "kind": "money",
     "higher_is": "good", "source": "dgm_income", "note": "HIES rounds 2019, 2022, 2024."},
    {"id": "spending", "name": "Spending", "unit": "mean household spending, RM / month", "format": "usd",
     "kind": "money", "higher_is": "neutral", "source": "dgm_income", "note": "HIES rounds 2022, 2024."},
    {"id": "poverty", "name": "Poverty", "unit": "share of households in absolute poverty", "format": "pct",
     "kind": "rate", "higher_is": "bad", "source": "dgm_income", "note": "HIES rounds 2019, 2022, 2024."},
    {"id": "gini", "name": "Inequality", "unit": "Gini coefficient", "format": "float", "kind": "index",
     "higher_is": "bad", "source": "dgm_income", "note": "HIES rounds 2019, 2022, 2024."},
    {"id": "unemployment", "name": "Unemployment", "unit": "share of the labour force", "format": "pct",
     "kind": "rate", "higher_is": "bad", "source": "dgm_labour", "note": "Labour Force Survey by district."},
    {"id": "employed", "name": "Employed", "unit": "people", "format": "int", "kind": "count", "higher_is": "good",
     "source": "dgm_labour", "note": "Labour Force Survey by district."},
    {"id": "births", "name": "Birth rate", "unit": "live births per 1,000 people", "format": "float", "kind": "index",
     "higher_is": "neutral", "source": "dgm_health", "note": "JPN and DOSM vital statistics."},
    {"id": "life", "name": "Life expectancy", "unit": "years at birth", "format": "years", "kind": "index",
     "higher_is": "good", "source": "dgm_health", "note": "DOSM abridged life tables by district; states from 2001."},
    {"id": "basket", "name": "Cost of living", "unit": "RM for a basket of 20 everyday items", "format": "usd", "kind": "money",
     "higher_is": "bad", "source": "dgm_pricecatcher", "note": "PriceCatcher (KPDN) prices, June of each year."},
    {"id": "wages", "name": "Wages", "unit": "median monthly wage, RM (constant prices)", "format": "usd", "kind": "money",
     "higher_is": "good", "source": "dgm_state", "level": "state", "note": "Salaries & Wages Survey, real terms, by state."},
    {"id": "deaths", "name": "Death rate", "unit": "deaths per 1,000 people", "format": "float", "kind": "index",
     "higher_is": "neutral", "source": "dgm_state", "level": "state", "note": "Vital statistics by state."},
    {"id": "doctors", "name": "Doctors", "unit": "doctors per 10,000 people", "format": "float", "kind": "index",
     "higher_is": "good", "source": "dgm_state", "level": "state", "note": "MOH healthcare staff by state ÷ population."},
    {"id": "treated_water", "name": "Treated water", "unit": "share of living quarters with treated water", "format": "pct",
     "kind": "rate", "higher_is": "good", "source": "dgm_state", "level": "state", "note": "SPAN / DOSM, by state."},
    {"id": "cars", "name": "New cars", "unit": "new car registrations per 1,000 people", "format": "float", "kind": "index",
     "higher_is": "neutral", "source": "dgm_vehicles", "level": "nation", "note": "JPJ registrations, Malaysia."},
]


def year_of(d) -> int:
    return int(str(d)[:4])


def series_by(rows, value, *, key=lambda r: names.key(r["state"], r["district"]), where=lambda r: True, agg="mean"):
    """{key: {year: value}} over all years. Duplicate keys in a year (merged districts) are summed for counts and
    averaged for rates."""
    acc = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if not where(r):
            continue
        k, v = key(r), value(r)
        if k is None or v is None:
            continue
        acc[k][year_of(r["date"])].append(v)
    out = {}
    for k, ys in acc.items():
        out[k] = {y: (sum(vs) if agg == "sum" else sum(vs) / len(vs)) for y, vs in ys.items()}
    return out


def rnd(v, digits):
    return None if v is None else (round(v) if digits == 0 else round(v, digits))


DIGITS = {"population": 0, "gdp": 0, "gdp_pc": 0, "income": 0, "spending": 0, "poverty": 4, "gini": 3,
          "unemployment": 4, "employed": 0, "births": 1, "life": 1, "wages": 0, "deaths": 2, "doctors": 2,
          "treated_water": 4, "cars": 2, "basket": 2}


def pack(series: dict, est: set, mid: str) -> dict:
    """{"v": {year: value}, "est": [years]} with values rounded and years sorted."""
    ys = sorted(y for y in series if FIRST_YEAR <= y and series[y] is not None)
    out = {"v": {str(y): rnd(series[y], DIGITS[mid]) for y in ys}}
    e = sorted(y for y in est if y in series)
    if e:
        out["est"] = e
    return out


def build() -> None:
    world = load_interim("_world")
    econ = load_interim("_economy")
    pop_i, gdp_i = load_interim("dgm_population"), load_interim("dgm_gdp")
    inc_i, lab_i, hl_i = load_interim("dgm_income"), load_interim("dgm_labour"), load_interim("dgm_health")

    geoids = world["counties"]
    dists = econ["districts"]
    key_of = {g: (dists[g]["state_name"], dists[g]["name"]) for g in geoids if g in dists}
    # _economy's district names are the DOSM names; resolve through names.key like every other builder.
    key_of = {g: names.key(st, nm) or (st, nm) for g, (st, nm) in key_of.items()}
    state_of = {g: dists[g]["state"] for g in geoids if g in dists}           # state abbreviation (JHR)
    state_name_of = {g: dists[g]["state_name"] for g in geoids if g in dists}

    def total(r):
        return r["sex"] == "both" and r["age"] == "overall" and r["ethnicity"] == "overall"

    # --- population -----------------------------------------------------------------------------------------------
    pop_d = series_by(table(pop_i, "population_district"), lambda r: r["population"] * 1000, where=total, agg="sum")
    pop_s = series_by(table(pop_i, "population_state"), lambda r: r["population"] * 1000,
                      key=lambda r: names.state(r["state"]), where=total, agg="sum")
    pop_n = {year_of(r["date"]): r["population"] * 1000 for r in table(pop_i, "population_malaysia") if total(r)}

    # --- GDP (state by sector, all years; district by sector 2015–2020) ---------------------------------------------
    st_sec = defaultdict(lambda: defaultdict(dict))  # state → year → sector → RM
    for r in table(gdp_i, "gdp_state_real_supply"):
        if r["series"] == "abs" and r["value"] is not None:
            st_sec[names.state(r["state"])][year_of(r["date"])][r["sector"]] = r["value"] * 1e6
    d_sec = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))  # key → year → sector → RM
    for r in table(gdp_i, "gdp_district_real_supply"):
        if r["series"] == "abs" and r["value"] is not None and (k := names.key(r["state"], r["district"])):
            d_sec[k][year_of(r["date"])][r["sector"]] += r["value"] * 1e6
    dy = max(y for k in d_sec for y in d_sec[k])
    st_tot_dy = defaultdict(lambda: defaultdict(float))
    for (s, _), ys in d_sec.items():
        for sec, v in ys.get(dy, {}).items():
            st_tot_dy[s][sec] += v
    sectors = ["p1", "p2", "p3", "p4", "p5"]

    def gdp_series(k):
        out, est = {}, set()
        s = k[0]
        for y, secs in d_sec.get(k, {}).items():
            out[y] = sum(secs.get(p, 0.0) for p in sectors)
        for y, ssecs in st_sec.get(s, {}).items():
            if y <= dy:
                continue
            tot = 0.0
            ok = False
            for p in sectors:
                share_base = st_tot_dy[s].get(p)
                dv = d_sec.get(k, {}).get(dy, {}).get(p)
                sv = ssecs.get(p)
                if share_base and dv is not None and sv is not None:
                    tot += sv * dv / share_base
                    ok = True
            if ok:
                out[y] = tot
                est.add(y)
        return out, est

    # --- HIES, LFS, health ---------------------------------------------------------------------------------------
    inc = series_by(table(inc_i, "hh_income_district"), lambda r: r["income_median"])
    for k, ys in series_by(table(inc_i, "hies_district"), lambda r: r["income_median"]).items():
        for y, v in ys.items():
            inc.setdefault(k, {}).setdefault(y, v)
    spend = series_by(table(inc_i, "hies_district"), lambda r: r["expenditure_mean"])
    pov = series_by(table(inc_i, "hh_poverty_district"),
                    lambda r: r["poverty_absolute"] / 100 if r["poverty_absolute"] is not None else None)
    gini = series_by(table(inc_i, "hh_inequality_district"), lambda r: r["gini"])
    lfs = table(lab_i, "lfs_district")
    urate = series_by(lfs, lambda r: r["u_rate"] / 100 if r["u_rate"] is not None else None)
    emp = series_by(lfs, lambda r: r["lf_employed"] * 1000 if r["lf_employed"] is not None else None, agg="sum")
    lfs_st_rows = [r for r in table(lab_i, "lfs_state_sex") if r["sex"] == "both"]
    urate_s = series_by(lfs_st_rows, lambda r: r["u_rate"] / 100 if r["u_rate"] is not None else None,
                        key=lambda r: names.state(r["state"]))
    emp_s = series_by(lfs_st_rows, lambda r: r["lf_employed"] * 1000 if r["lf_employed"] is not None else None,
                      key=lambda r: names.state(r["state"]), agg="sum")
    # quarterly LFS: the annual mean of a state's quarters, for years the annual table has no figure yet
    st_i, veh_i = load_interim("dgm_state"), load_interim("dgm_vehicles")
    qacc = defaultdict(lambda: defaultdict(list))
    for r in table(st_i, "lfs_qtr_state"):
        st = names.state(r["state"])
        if st and r["u_rate"] is not None:
            qacc[st][year_of(r["date"])].append((r["u_rate"] / 100, (r["lf_employed"] or 0) * 1000))
    q_est = defaultdict(set)
    for st, ys in qacc.items():
        if st == "Malaysia":
            continue
        for y, qs in ys.items():
            if len(qs) == 4 and y not in urate_s.get(st, {}) and st in urate_s:
                urate_s[st][y] = sum(u for u, _ in qs) / 4
                emp_s.setdefault(st, {})[y] = sum(e for _, e in qs) / 4
                q_est[st].add(y)

    def state_series(ds, value, where=lambda r: True):
        out = defaultdict(dict)
        for r in table(st_i, ds):
            st = names.state(r["state"])
            v = value(r) if where(r) else None
            if st and v is not None:
                out[st][year_of(r["date"])] = v
        return out
    wages_s = state_series("wages_real_state", lambda r: r["wages_median_real"])
    births_s = state_series("births_annual_state", lambda r: r["rate"])
    deaths_s = state_series("deaths_state", lambda r: r["rate"])
    life_s = state_series("life_expectancy_state", lambda r: r["life_expectancy"], lambda r: r["sex"] == "both")
    water_s = state_series("water_access", lambda r: r["proportion"] / 100 if r["proportion"] is not None else None,
                           lambda r: r["strata"] == "overall")
    doctors_raw = state_series("healthcare_staff", lambda r: r["staff"], lambda r: r["type"] == "doctor")
    doctors_s = {st: {y: v / pop_s[st][y] * 1e4 for y, v in ys.items() if pop_s.get(st, {}).get(y)}
                 for st, ys in doctors_raw.items() if st in pop_s}
    if "Malaysia" in doctors_raw and pop_n:
        doctors_s["Malaysia"] = {y: v / pop_n[y] * 1e4 for y, v in doctors_raw["Malaysia"].items() if pop_n.get(y)}
    # --- PriceCatcher basket -----------------------------------------------------------------------------------
    pcat = load_interim("dgm_pricecatcher")["data"]
    BASKET = ["129", "1564", "95", "1131", "113", "109", "114", "1804", "1553", "2047", "1476", "1110", "1589", "266",
              "917", "191", "1976", "1611", "2114", "1070"]
    by_year = defaultdict(list)
    for mo in pcat["months"]:
        by_year[int(mo[:4])].append(mo)
    basket = defaultdict(dict)  # key → year → RM
    for y, mos in by_year.items():
        mo = next((m for m in mos if m.endswith("-06")), max(mos))
        dists_pc = pcat["months"][mo]
        nat = {}
        for ic in BASKET:
            ps = sorted(its[ic][0] for its in dists_pc.values() if ic in its)
            if ps:
                nat[ic] = ps[len(ps) // 2]
        full = sum(nat.values())
        acc = defaultdict(lambda: [0.0, 0.0])
        for kd, its in dists_pc.items():
            st, di = kd.split("|", 1)
            k = names.key(st, di)
            have = [ic for ic in BASKET if ic in its and ic in nat]
            if not k or len(have) < 14:
                continue
            lvl = math.exp(sum(math.log(its[ic][0] / nat[ic]) for ic in have) / len(have))
            w = sum(its[ic][1] for ic in have)
            acc[k][0] += lvl * w
            acc[k][1] += w
        for k, (sv, w) in acc.items():
            basket[k][y] = full * sv / w

    STATE_SERIES = {"wages": wages_s, "deaths": deaths_s, "doctors": doctors_s, "treated_water": water_s,
                    "births": births_s, "life": life_s}

    for st in names.SINGLE_DISTRICT:
        k = (st, st)
        if k not in urate and st in urate_s:
            urate[k] = {y: v for y, v in urate_s[st].items() if y >= 2018}
        if k not in emp and st in emp_s:
            emp[k] = {y: v for y, v in emp_s[st].items() if y >= 2018}
    births = series_by(table(hl_i, "births_district_sex"), lambda r: r["rate"], where=lambda r: r["sex"] == "both")
    life = series_by(table(hl_i, "life_expectancy_district"), lambda r: r["life_expectancy"],
                     where=lambda r: r["sex"] == "both")

    # --- districts ------------------------------------------------------------------------------------------------
    out_d = {}
    missing = Counter()
    for g in geoids:
        k = key_of.get(g)
        if k is None:
            continue
        s = state_name_of[g]
        rec = {}
        # population with back-cast
        p = dict(pop_d.get(k, {}))
        est = set()
        ss = pop_s.get(s, {})
        if p and 2020 in p and all(ss.get(y) for y in range(FIRST_YEAR - 1, 2021)):
            # Back-cast with the state's yearly growth. The state series jumps 2019→2020 (rebased on Census 2020),
            # so that one step uses the state's mean growth of 2015–2019 instead.
            rates = {y: ss[y] / ss[y - 1] for y in range(FIRST_YEAR + 1, 2021)}
            med = sorted(rates.values())[len(rates) // 2]
            for y, r in rates.items():
                if abs(r - med) > 0.015:  # a census rebasing step, not growth
                    rates[y] = med
            for y in range(2019, FIRST_YEAR - 1, -1):
                if y not in p:
                    p[y] = p[y + 1] / rates[y + 1]
                    est.add(y)
        if p:
            rec["population"] = pack(p, est, "population")
        else:
            missing["population"] += 1
        gs, gest = gdp_series(k)
        if gs:
            rec["gdp"] = pack(gs, gest, "gdp")
            if p:
                pc = {y: gs[y] / p[y] for y in gs if p.get(y)}
                rec["gdp_pc"] = pack(pc, gest | (est & set(pc)), "gdp_pc")
        for mid, src in (("basket", basket), ("income", inc), ("spending", spend), ("poverty", pov), ("gini", gini),
                         ("unemployment", urate), ("employed", emp), ("births", births), ("life", life)):
            ser = src.get(k)
            if ser:
                rec[mid] = pack(ser, set(), mid)
            else:
                missing[mid] += 1
        # births and life expectancy before the district series starts: the state's figure (an estimate for the district)
        for mid in ("births", "life"):
            st_ser = STATE_SERIES[mid].get(s, {})
            if not st_ser:
                continue
            have = {int(y): v for y, v in (rec.get(mid, {}).get("v") or {}).items()}
            first_d = min(have) if have else 9999
            add = {y: v for y, v in st_ser.items() if y < first_d and y >= FIRST_YEAR}
            if add:
                rec[mid] = pack({**add, **have}, set(add) | set(rec.get(mid, {}).get("est", [])), mid)
        out_d[g] = {"name": dists[g]["name"], "state": state_of[g], **rec}

    # --- states and nation ----------------------------------------------------------------------------------------
    abbr = {state_name_of[g]: state_of[g] for g in geoids if g in state_of}
    out_s = {}
    for s, ab in abbr.items():
        rec = {}
        if s in pop_s:
            rec["population"] = pack(pop_s[s], set(), "population")
        g_s = {y: sum(secs.get(p, 0.0) for p in sectors) for y, secs in st_sec.get(s, {}).items()}
        if any(g_s.values()):
            rec["gdp"] = pack({y: v for y, v in g_s.items() if v}, set(), "gdp")
            if s in pop_s:
                rec["gdp_pc"] = pack({y: v / pop_s[s][y] for y, v in g_s.items() if v and pop_s[s].get(y)}, set(), "gdp_pc")
        if s in urate_s:
            rec["unemployment"] = pack(urate_s[s], set(), "unemployment")
        if s in emp_s:
            rec["employed"] = pack(emp_s[s], set(), "employed")
        st_inc = {year_of(r["date"]): r["income_median"] for r in table(inc_i, "hh_income_state")
                  if names.state(r["state"]) == s and r["income_median"] is not None}
        if st_inc:
            rec["income"] = pack(st_inc, set(), "income")
        st_pov = {year_of(r["date"]): r["poverty_absolute"] / 100 for r in table(inc_i, "hh_poverty_state")
                  if names.state(r["state"]) == s and r["poverty_absolute"] is not None}
        if st_pov:
            rec["poverty"] = pack(st_pov, set(), "poverty")
        if s in q_est and "unemployment" in rec:
            rec["unemployment"]["est"] = sorted(set(rec["unemployment"].get("est", [])) | q_est[s])
        for mid, ser in STATE_SERIES.items():
            if ser.get(s):
                rec[mid] = pack(ser[s], set(), mid)
        out_s[ab] = {"name": s, **rec}

    nat = {"name": "Malaysia", "population": pack(pop_n, set(), "population")}
    g_n = defaultdict(float)  # every state plus "Supra" (activity DOSM does not assign to a state), all sectors
    for st, ys in st_sec.items():
        for y, secs in ys.items():
            g_n[y] += secs.get("p0") or sum(secs.get(p, 0.0) for p in sectors + ["p6"])
    if any(g_n.values()):
        nat["gdp"] = pack({y: v for y, v in g_n.items() if v}, set(), "gdp")
        nat["gdp_pc"] = pack({y: v / pop_n[y] for y, v in g_n.items() if v and pop_n.get(y)}, set(), "gdp_pc")
    if "Malaysia" not in urate_s:
        # No national row in lfs_state_sex: add up the states (unemployed = employed × u ÷ (1 − u)).
        acc = defaultdict(lambda: [0.0, 0.0])
        for st in abbr:
            for y, u in urate_s.get(st, {}).items():
                e = emp_s.get(st, {}).get(y)
                if e and u is not None and u < 1:
                    acc[y][0] += e
                    acc[y][1] += e * u / (1 - u)
        urate_s["Malaysia"] = {y: un / (e + un) for y, (e, un) in acc.items() if e}
        emp_s["Malaysia"] = {y: e for y, (e, _) in acc.items() if e}
    if "Malaysia" in urate_s:
        nat["unemployment"] = pack(urate_s["Malaysia"], set(), "unemployment")
        nat["employed"] = pack(emp_s["Malaysia"], set(), "employed")
    for mid, ser in STATE_SERIES.items():
        if ser.get("Malaysia"):
            nat[mid] = pack(ser["Malaysia"], set(), mid)
    cars = defaultdict(int)  # every registration, whatever office or dealer channel filed it
    for st, ys in veh_i["data"]["cars"].items():
        for y, n in ys.items():
            cars[int(y)] += n
    last_car = str(veh_i["data"]["cars_last_date"])[:10]
    cars_full = {y: n for y, n in cars.items() if str(y) < last_car[:4] or last_car[5:10] == "12-31"}
    nat["cars"] = pack({y: n / pop_n[y] * 1000 for y, n in cars_full.items() if pop_n.get(y)}, set(), "cars")
    n_inc = {year_of(r["date"]): r["income_median"] for r in table(inc_i, "hh_income_state")
             if names.state(r["state"]) == "Malaysia" and r["income_median"] is not None}
    if n_inc:
        nat["income"] = pack(n_inc, set(), "income")
    n_pov = {year_of(r["date"]): r["poverty_absolute"] / 100 for r in table(inc_i, "hh_poverty_state")
             if names.state(r["state"]) == "Malaysia" and r["poverty_absolute"] is not None}
    if n_pov:
        nat["poverty"] = pack(n_pov, set(), "poverty")

    # --- hex shares (as lenses.py) --------------------------------------------------------------------------------
    samples = world["county_samples"]
    total_hits = Counter(k for s in samples for k in s if k >= 0)
    small_by_cell: dict[int, list[int]] = {}
    for k, g in enumerate(geoids):
        if not total_hits[k] and dists.get(g, {}).get("cell") is not None:
            small_by_cell.setdefault(dists[g]["cell"], []).append(k)
    hexes = []  # flat [cell, district index, share of that district ×1e4, land samples, total samples]
    land = []
    for i, s in enumerate(samples):
        if not s:
            continue
        parts = [(k, hits / total_hits[k]) for k, hits in Counter(x for x in s if x >= 0).items()]
        parts += [(k, 1.0) for k in small_by_cell.get(i, [])]
        if not parts:
            continue
        land.extend([i, sum(1 for x in s if x >= 0), len(s)])
        for k, sh in parts:
            hexes.extend([i, k, round(sh * 1e4)])

    # state-measure lenses (lenses.py): each hex takes the population-weighted mean of its districts' state figures
    dpop = [out_d.get(g, {}).get("population", {}).get("v", {}) for g in geoids]
    dstate = [out_d.get(g, {}).get("state") for g in geoids]
    by_cell = defaultdict(list)
    for k in range(0, len(hexes), 3):
        by_cell[hexes[k]].append((hexes[k + 1], hexes[k + 2] / 1e4))
    state_lenses = {}
    for mid in ("wages", "deaths", "doctors", "treated_water"):
        recs = {ab: out_s[ab].get(mid, {}).get("v", {}) for ab in out_s}
        ys = sorted({int(y) for v in recs.values() for y in v})
        if not ys:
            continue
        yl = ys[-1]
        vals = [None] * len(samples)
        for cell, parts in by_cell.items():
            s_ = w_ = 0.0
            for di, sh in parts:
                rv = recs.get(dstate[di], {})
                yk = max((y for y in rv if int(y) <= yl and rv[y] is not None), key=int, default=None)
                v = rv.get(yk) if yk else None  # the state's latest figure (states publish to different years)
                w = (dpop[di].get(str(min(yl, 2026))) or dpop[di].get("2026") or 0) * sh
                if v is None or not w:
                    continue
                s_ += v * w
                w_ += w
            if w_:
                vals[cell] = round(s_ / w_, DIGITS[mid])
        allv = sorted(v for r in recs.values() for v in r.values() if v is not None)
        state_lenses[mid] = {"year": yl, "values": vals, "domain": [allv[0], allv[-1]] if allv else None}
    for mid in ("basket",):
        ys = sorted({int(y) for r in out_d.values() for y in (r.get(mid, {}).get("v") or {})})
        if not ys:
            continue
        yl = ys[-1]
        vals = [None] * len(samples)
        for cell, parts in by_cell.items():
            s_ = w_ = 0.0
            for di, sh in parts:
                v = out_d.get(geoids[di], {}).get(mid, {}).get("v", {}).get(str(yl))
                w = (dpop[di].get("2026") or 0) * sh
                if v is None or not w:
                    continue
                s_ += v * w
                w_ += w
            if w_:
                vals[cell] = round(s_ / w_, 2)
        allv = sorted(v for r in out_d.values() for v in (r.get(mid, {}).get("v") or {}).values() if v is not None)
        state_lenses[mid] = {"year": yl, "values": vals, "domain": [allv[len(allv) // 50], allv[-1 - len(allv) // 50]]}
    save_interim("_timeline", {"state_lenses": state_lenses})

    years_all = sorted({int(y) for rec in out_d.values() for m in rec.values() if isinstance(m, dict)
                        for y in m.get("v", {})})
    write_web("timeline.json", {
        "first_year": FIRST_YEAR,
        "last_actual": max(years_all),
        "horizon": HORIZON,
        "measures": MEASURES,
        "districts_order": geoids,
        "districts": out_d,
        "states": out_s,
        "nation": nat,
        "grid": world["grid"],
        "projection": {**world["projection"], "r_earth_km": 6371.0088},
        "hex_km2": round(1.5 * math.sqrt(3) * (HexGrid(**world["grid"]).radius / MAP_SCALE) ** 2, 3),
        "hex_shares": hexes,
        "hex_land": land,
        "notes": "Every figure is published by DOSM or made by the rule in pipeline/build/timeline.py; estimated "
                 "years are listed in each series' est.",
    })
    if missing:
        print("  timeline: districts without a series:", dict(missing))
