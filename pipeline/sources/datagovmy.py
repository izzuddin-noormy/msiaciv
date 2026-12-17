"""data.gov.my / OpenDOSM datasets, downloaded in full as CSV (no API key, no rate limit).

Why files and not the Open API: api.data.gov.my allows 4 requests per minute per API and has no documented
pagination, while every catalogue entry links one complete CSV/Parquet file on storage.dosm.gov.my or
storage.data.gov.my. One request per dataset, cached with sha256 like every other source.

Each Source below groups a few related datasets. Their titles, agencies, caveats and links come from the official
catalogue metadata (github.com/data-gov-my/datagovmy-meta, vendored in meta/catalogue.json at commit META_COMMIT),
so the Almanac quotes the publisher's own description. Entries added in December 2026 (electoral seats, state
series, vehicles, PriceCatcher, rail ridership) come from that repository at commit a7c37c0 (noted per entry).

process() keeps every row of each dataset as tidy records: {dataset_id: {"columns": [...], "rows": [[...], ...]}}
with numbers parsed (empty → None). Builders do all the joining.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

from ..core.source import Source, SourceInfo

META_COMMIT = "14ac25a7028e89db3a3c7ba8bfd95fe6190226c2"
META = json.loads((Path(__file__).parent / "meta" / "catalogue.json").read_text(encoding="utf-8"))
LICENSE = "Creative Commons Attribution 4.0 (CC BY 4.0), Government of Malaysia open data"

AGENCIES = {
    "DOSM": "Department of Statistics Malaysia (DOSM)",
    "MOE": "Ministry of Education (MOE)",
    "MOHE": "Ministry of Higher Education (MOHE)",
    "MOH": "Ministry of Health (MOH)",
    "PDRM": "Royal Malaysia Police (PDRM)",
    "JPN": "National Registration Department (JPN)",
    "MAFS": "Ministry of Agriculture and Food Security (MAFS)",
    "DOA": "Department of Agriculture (DOA)",
    "JMG": "Department of Mineral and Geoscience (JMG)",
    "Perhutanan": "Forestry Department (JPSM)",
    "Perikanan": "Department of Fisheries (DOF)",
    "KPKT": "Ministry of Local Government Development (KPKT)",
    "JPJ": "Road Transport Department (JPJ)",
    "KPDN": "Ministry of Domestic Trade and Cost of Living (KPDN)",
    "SPAN": "National Water Services Commission (SPAN)",
    "Prasarana": "Prasarana Malaysia",
    "KTMB": "Keretapi Tanah Melayu (KTMB)",
    "MOT": "Ministry of Transport (MOT)",
    "NRES": "Ministry of Natural Resources and Environmental Sustainability (NRES)",
}


def _num(v: str):
    v = v.strip()
    if v == "" or v.upper() in ("NA", "NAN", "NULL", "-"):
        return None
    try:
        f = float(v)
    except ValueError:
        return v
    return int(f) if f.is_integer() and "." not in v and "e" not in v.lower() else f


def _file(ds: str) -> str:
    return f"{ds}.csv"


class DataGovMy(Source):
    """Base: subclasses set `info` and DATASETS."""

    DATASETS: list[str] = []

    def keep(self, ds: str, row: dict) -> bool:
        """Override to drop rows nobody uses (keeps interims small)."""
        return True

    @classmethod
    def make_info(cls, id: str, title: str, used_for: list[str]) -> SourceInfo:
        metas = [META[d] for d in cls.DATASETS]
        agencies = []
        for m in metas:
            for a in m.get("data_source") or []:
                name = AGENCIES.get(a, a)
                if name not in agencies:
                    agencies.append(name)
        desc = " ".join(
            f"{m['title_en']} (`{d}`, data as of {m['data_as_of']}): {m['description_en'].strip()}"
            + (f" Caveat: {m['caveat_en'].strip()}" if (m.get("caveat_en") or "").strip() else "")
            for d, m in zip(cls.DATASETS, metas)
        )
        return SourceInfo(
            id=id,
            title=title,
            publisher=", ".join(agencies) + " via data.gov.my",
            homepage="https://data.gov.my/data-catalogue/" + cls.DATASETS[0],
            license=LICENSE,
            description=desc,
            used_for=used_for,
        )

    def fetch(self, force=False):
        for ds in self.DATASETS:
            self.download(META[ds]["link_csv"], _file(ds), force=force)

    def process(self):
        out, vint = {}, []
        for ds in self.DATASETS:
            with open(self.raw_dir / _file(ds), newline="", encoding="utf-8-sig") as f:
                r = csv.reader(f)
                cols = next(r)
                rows = [[_num(v) for v in row] for row in r if row and self.keep(ds, dict(zip(cols, row)))]
            out[ds] = {"columns": cols, "rows": rows}
            vint.append(f"{ds} {META[ds]['data_as_of']}")
            print(f"    {ds}: {len(rows):,} rows, columns {cols}")
        return {"vintage": "; ".join(vint), "_files": [_file(d) for d in self.DATASETS], "datasets": out}


def table(interim: dict, ds: str) -> list[dict]:
    """Rows of one dataset from a datagovmy interim, as dicts."""
    t = interim["datasets"][ds]
    cols = t["columns"]
    return [dict(zip(cols, row)) for row in t["rows"]]


# --- the groups ------------------------------------------------------------------------------------


class Population(DataGovMy):
    DATASETS = ["population_malaysia", "population_state", "population_district", "population_parlimen"]
    info = None

    def keep(self, ds, row):
        # The files cross sex × age × ethnic group. Keep the margins (all ages by ethnic group, all ethnic groups
        # by age), not the full cross.
        return row.get("age") == "overall" or row.get("ethnicity") == "overall"


Population.info = Population.make_info(
    "dgm_population", "Population tables: Malaysia, states, districts, parliament seats",
    ["Population of states, districts and cities", "Growth", "Citizens by age, sex and ethnic group", "Density lens"],
)


class Gdp(DataGovMy):
    DATASETS = ["gdp_state_real_supply", "gdp_district_real_supply", "gdp_gni_annual_nominal", "productivity_state"]
    info = None


Gdp.info = Gdp.make_info(
    "dgm_gdp", "GDP by state and district, by economic sector; labour productivity by state",
    ["Gold yield (GDP)", "Food, Production and Commerce yields (jobs by sector = sector GDP ÷ output per worker)",
     "GDP by sector in the City View"],
)


class Income(DataGovMy):
    DATASETS = ["hies_district", "hh_income_district", "hh_poverty_district", "hh_inequality_district",
                "hh_income_state", "hh_poverty_state", "hh_income_parlimen", "hh_poverty_parlimen"]
    info = None


Income.info = Income.make_info(
    "dgm_income", "Household Income & Expenditure Survey: income, spending, poverty, inequality",
    ["Income, poverty, inequality and spending lenses", "City and state panels"],
)


class Labour(DataGovMy):
    DATASETS = ["lfs_district", "lfs_state_sex", "lfs_parlimen", "wages_state"]
    info = None


Labour.info = Labour.make_info(
    "dgm_labour", "Labour Force Survey by district, state and parliament seat; wages by state",
    ["Employed persons", "Unemployment and participation lenses", "Wages"],
)


class Amenities(DataGovMy):
    DATASETS = ["hh_access_amenities", "hh_access_internet"]
    info = None


Amenities.info = Amenities.make_info(
    "dgm_amenities", "Household access to piped water, sanitation, electricity and the internet",
    ["Basic amenities lens", "Internet access by state"],
)


class Health(DataGovMy):
    DATASETS = ["life_expectancy_district", "hospital_beds", "births_district_sex", "deaths_district_sex"]
    info = None


Health.info = Health.make_info(
    "dgm_health", "Life expectancy, births and deaths by district; hospital beds",
    ["Life expectancy lens", "Birth rate lens", "Hospital beds"],
)


class Education(DataGovMy):
    DATASETS = ["schools_district", "teachers_district", "enrolment_school_district", "completion_school_district",
                "lecturers_uni"]
    info = None


Education.info = Education.make_info(
    "dgm_education", "Schools, teachers, enrolment and completion by district; university academic staff",
    ["Science yield (teachers and lecturers)", "Education lenses", "Universities"],
)


class Crime(DataGovMy):
    DATASETS = ["crime_district"]
    info = None


Crime.info = Crime.make_info("dgm_crime", "Crimes by police district", ["Crime lens"])


class Land(DataGovMy):
    DATASETS = ["crops_district_area", "crops_district_production", "crops_state", "mineral_extraction",
                "forest_reserve_state", "fish_landings", "timber_production"]
    info = None


Land.info = Land.make_info(
    "dgm_land", "Crops by district, minerals, forest reserves, timber and fish landings by state",
    ["Agricultural resources (oil palm, rubber, paddy…)", "Mineral resources", "Land advisor", "Forest lens"],
)


class LocalGov(DataGovMy):
    DATASETS = ["local_authority_sex"]
    info = None


LocalGov.info = LocalGov.make_info("dgm_localgov", "Local authority councillors by sex", ["Local authorities list"])


class Electoral(DataGovMy):
    DATASETS = ["population_dun", "hh_income_dun", "hh_expenditure_dun", "hh_poverty_dun", "hh_inequality_dun",
                "hh_expenditure_parlimen", "hh_inequality_parlimen", "lfs_dun"]
    info = None

    def keep(self, ds, row):
        if ds == "population_dun":
            return row.get("sex") == "both" and row.get("age") == "overall" and row.get("ethnicity") == "overall"
        return True


Electoral.info = Electoral.make_info(
    "dgm_electoral", "Population, household income, spending, poverty, inequality and labour force by parliament and state seat",
    ["Parliament and state-seat (DUN) lenses", "Seat boundaries layer"],
)


class StateSeries(DataGovMy):
    DATASETS = ["lfs_qtr_state", "wages_real_state", "births_annual_state", "deaths_state", "life_expectancy_state",
                "water_access", "healthcare_staff"]
    info = None


StateSeries.info = StateSeries.make_info(
    "dgm_state", "Yearly state series: quarterly labour force, real wages, births, deaths, life expectancy, treated water, healthcare staff",
    ["Timeline from 2000", "Wages, water access, doctors and nurses lenses"],
)
