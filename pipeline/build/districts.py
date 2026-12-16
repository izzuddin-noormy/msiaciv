"""City districts (strategy-game specialisations) from DOSM sector data.

DOSM publishes five sectors by district, not detailed industries, so the catalogue is small and each district's
rule is written into the file:

* Industrial zone  — manufacturing + mining workers, location quotient (LQ) vs Malaysia ≥ 1.25.
                     Specialities: Factories (manufacturing), Oil & gas (mining, LQ ≥ 3).
* Commercial hub   — services workers, LQ ≥ 1.1 (services are 60% of all jobs, so a small LQ is a big lead).
* Campus           — a public university's main campus is in the city (MOHE academic staff).
* Government plaza — the federal administrative capital (Putrajaya) and the state capitals' civil service is not
                     published, so only Putrajaya qualifies.
* Aqueduct & farms — agriculture workers, LQ ≥ 1.5 ("Farm country" badge); drawn with the Aqueduct glyph.

Workers by sector are estimates (sector GDP ÷ output per worker, see economy.py). `avg_pay` is not published by
district: null.
"""

from __future__ import annotations

import json

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web
from ..sources.datagovmy import table
from .economy import year_of
from .universities import UNIVERSITY_DISTRICT

REQUIRES = ["_economy", "cities.json", "dgm_education"]
PRODUCES = ["districts.json"]

CATALOG = [
    {"id": "commercial_hub", "name": "Commercial hub", "icon": "d-commercial-hub", "color": "#c9a23a",
     "naics": ["services"], "own": [], "sub": {"services": "Trade, finance & services"},
     "badge": {"id": "commercial", "label": "Services city", "labels": {"services": "Services city"}},
     "description": "Services: wholesale and retail trade, finance, transport, tourism, education, health and the public sector.",
     "caveat": "Workers estimated from DOSM sector GDP ÷ output per worker."},
    {"id": "industrial_zone", "name": "Industrial zone", "icon": "d-industrial-zone", "color": "#c0603a",
     "naics": ["manufacturing", "mining"], "own": [], "sub": {"manufacturing": "Factories", "mining": "Oil & gas"},
     "badge": {"id": "industrial", "label": "Factory town", "labels": {"manufacturing": "Factory town", "mining": "Oil town"}},
     "description": "Manufacturing (electronics, rubber gloves, palm-oil refining, petrochemicals…) and mining & quarrying (mostly oil and gas).",
     "caveat": "Workers estimated from DOSM sector GDP ÷ output per worker."},
    {"id": "campus", "name": "Campus", "icon": "d-campus", "color": "#4a7bd0", "naics": ["university"], "own": [],
     "sub": {"university": "Public university"},
     "badge": {"id": "scientific", "label": "College town", "labels": {"university": "College town"}},
     "description": "The main campus of a public university (MOHE). Size: its academic staff.", "caveat": None},
    {"id": "government_plaza", "name": "Government plaza", "icon": "d-government-plaza", "color": "#7a5bc4",
     "naics": ["federal"], "own": [], "sub": {"federal": "Federal administration"},
     "badge": {"id": "governmental", "label": "Capital city", "labels": {"federal": "Capital city"}},
     "description": "Putrajaya, the federal administrative capital.", "caveat": None},
    {"id": "aqueduct", "name": "Plantations & farms", "icon": "d-aqueduct", "color": "#5a9a3a", "naics": ["agriculture"],
     "own": [], "sub": {"agriculture": "Oil palm, rubber & farms"},
     "badge": {"id": "agricultural", "label": "Farm country", "labels": {"agriculture": "Farm country"}},
     "description": "Agriculture, forestry and fishing: in most of Malaysia, oil palm and rubber estates.",
     "caveat": "Workers estimated from DOSM sector GDP ÷ output per worker. Drawn with the waterworks glyph."},
]
RULE = {"min_lq": 1.25, "services_lq": 1.1, "agri_lq": 1.5, "oil_lq": 3.0, "min_jobs": 1000, "min_share": 0.01,
        "specialty_lq": 3.0, "specialty_jobs": 1000, "specialty_share": 0.005, "max_per_city": 5,
        "harbor_needs_water": False, "badge_lq": 3.0, "badge_share": 0.03, "college_share": 0.0,
        "text": "A district appears when its sector's share of the city's estimated workers, divided by Malaysia's "
                "share (the location quotient), is at least 1.25 (services 1.1, agriculture 1.5) with at least "
                "1,000 workers or 1% of the city's workers. Oil & gas counts as an Industrial zone speciality when "
                "mining's quotient is at least 3. A Campus needs a public university's main campus; the Government "
                "plaza is Putrajaya. Districts are ranked by workers above the national norm; the strongest gives "
                "the city its badge.",
        "county_note": "District (daerah) values use the same rule."}


def evaluate(jobs: dict, nat_share: dict, uni_staff: int, putrajaya: bool):
    emp = sum(v for v in jobs.values() if v is not None) if all(v is not None for v in jobs.values()) else None
    out = []
    if emp:
        def lq(keys):
            sh = sum(jobs[k] for k in keys) / emp
            ns = sum(nat_share[k] for k in keys)
            return sh / ns if ns else None, sum(jobs[k] for k in keys), sh

        for did, keys, thr in (("industrial_zone", ["manufacturing", "mining"], RULE["min_lq"]),
                               ("commercial_hub", ["services"], RULE["services_lq"]),
                               ("aqueduct", ["agriculture"], RULE["agri_lq"])):
            q, n, sh = lq(keys)
            subs = [(k, *lq([k])) for k in keys]
            best = max(subs, key=lambda s: s[1] or 0)
            via = None
            if q and q >= thr and (n >= RULE["min_jobs"] or sh >= RULE["min_share"]):
                via = "broad"
            elif did == "industrial_zone" and (lq(["mining"])[0] or 0) >= RULE["oil_lq"] and lq(["mining"])[1] >= RULE["min_jobs"]:
                via, best = "specialty", ("mining", *lq(["mining"]))
            if via:
                strength = round(max(n - n / q if q else 0, best[2] - best[2] / best[1] if best[1] else 0))
                out.append({"id": did, "lq": round(q, 2), "emp": round(n), "share": round(sh, 4), "avg_pay": None,
                            "sub": best[0], "sub_lq": round(best[1], 2) if best[1] else None, "sub_emp": round(best[2]),
                            "sub_lower_bound": False, "via": via, "strength": strength, "suppressed": 0, "lower_bound": False})
    if uni_staff:
        out.append({"id": "campus", "lq": None, "emp": uni_staff, "share": round(uni_staff / emp, 4) if emp else None,
                    "avg_pay": None, "sub": "university", "sub_lq": None, "sub_emp": uni_staff, "sub_lower_bound": False,
                    "via": "broad", "strength": uni_staff * 10, "suppressed": 0, "lower_bound": False})
    if putrajaya:
        out.append({"id": "government_plaza", "lq": None, "emp": None, "share": None, "avg_pay": None, "sub": "federal",
                    "sub_lq": None, "sub_emp": None, "sub_lower_bound": False, "via": "broad", "strength": 10 ** 9,
                    "suppressed": 0, "lower_bound": False})
    out.sort(key=lambda x: -x["strength"])
    return emp, out[: RULE["max_per_city"]]


def badge(dlist):
    if not dlist:
        return None
    d = dlist[0]
    cat = next(c for c in CATALOG if c["id"] == d["id"])
    label = cat["badge"]["labels"].get(d["sub"], cat["badge"]["label"]) if (d.get("sub_lq") or 0) >= RULE["specialty_lq"] or d["id"] in ("campus", "government_plaza") else cat["badge"]["label"]
    text = (f"{cat['sub'].get(d['sub'], cat['name'])}: {d['lq']:.1f}× Malaysia's share of workers" if d.get("lq")
            else cat["description"])
    return {"id": cat["badge"]["id"], "label": label, "district": d["id"], "basis": "dosm", "text": text}


def build() -> None:
    econ = load_interim("_economy")
    d = econ["districts"]
    cities = json.loads((WEB_DATA / "cities.json").read_text())
    keys = ["agriculture", "mining", "manufacturing", "construction", "services"]
    nat = {k: sum((v["jobs"] or {}).get(k) or 0 for v in d.values()) for k in keys}
    ntot = sum(nat.values())
    nat_share = {k: nat[k] / ntot for k in keys}
    rows = table(load_interim("dgm_education"), "lecturers_uni")
    uy = max(year_of(r["date"]) for r in rows)
    staff_by_geo = {}
    by_key = {(v["state_name"], v["name"]): g for g, v in d.items()}
    for r in rows:
        if year_of(r["date"]) == uy and r["citizenship"] == "all" and r["sex"] == "both" and r["university"] in UNIVERSITY_DISTRICT:
            g = by_key.get(UNIVERSITY_DISTRICT[r["university"]])
            if g:
                staff_by_geo[g] = staff_by_geo.get(g, 0) + (r["staff"] or 0)
    pj = next((g for g, v in d.items() if v["state_name"] == "W.P. Putrajaya"), None)

    out_c, out_d = {}, {}
    for c in cities:
        jobs = {k: (c["jobs"] or {}).get(k) for k in keys}
        emp, dl = evaluate(jobs, nat_share, sum(staff_by_geo.get(g, 0) for g in c["counties"]), pj in c["counties"])
        out_c[c["id"]] = {"emp": emp, "avg_pay": None, "counties": [len(c["counties"]), len(c["counties"])], "top": [],
                          "districts": dl, "badge": badge(dl)} if emp else None
    for g, v in d.items():
        jobs = {k: (v["jobs"] or {}).get(k) for k in keys}
        emp, dl = evaluate(jobs, nat_share, staff_by_geo.get(g, 0), g == pj)
        if emp:
            out_d[g] = {"emp": emp, "districts": [[x["id"], x["lq"], x["emp"]] for x in dl]}
    write_web("districts.json", {
        "version": 1, "vintage": f"DOSM GDP by district and productivity by state (estimated workers); MOHE {uy}",
        "year": econ["year"], "sources": ["dgm_gdp", "dgm_labour", "dgm_education"], "rule": RULE, "catalog": CATALOG,
        "industries": {k: {"title": k.capitalize(), "us_emp": nat[k]} for k in keys},
        "national": {"emp": ntot, "avg_pay": None}, "cities": out_c, "counties": out_d,
    })
    from collections import Counter
    print("    badges:", Counter((v["badge"] or {}).get("label") for v in out_c.values() if v).most_common())
