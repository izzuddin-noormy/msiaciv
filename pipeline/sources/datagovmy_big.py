"""data.gov.my datasets published as many files (one per year or month), summarised as they are read.

Vehicles: every car and motorcycle registration since 2000 (JPJ), one Parquet file per year; kept as new
registrations per state per year.

PriceCatcher: KPDN's price records of everyday items at about 3,000 premises, one Parquet file per month. One month
per year is read (June 2022–2025, and the latest complete month), with the premise and item lookups; kept as the
median price of each item in each district for that month.

Rail ridership: Prasarana Rapid Rail (Klang Valley LRT, MRT, monorail) daily origin–destination counts and KTM Komuter
hourly origin–destination counts, one file per year; kept as average daily trips between each pair of stations for
the latest full year, plus each station's average daily entries.

Parquet needs pyarrow (pip install pyarrow); everything else in the pipeline is the standard library.
"""

from __future__ import annotations

import datetime as dt
import statistics
from collections import defaultdict

from ..core.source import Source
from .datagovmy import META, DataGovMy


def _pq(path, columns=None):
    try:
        import pyarrow.parquet as pq
    except ImportError as e:  # pragma: no cover
        raise SystemExit("this source reads Parquet: pip install pyarrow") from e
    return pq.read_table(path, columns=columns)


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else str(v)


class Vehicles(DataGovMy):
    DATASETS = ["registration_transactions_car", "registration_transactions_motorcycle"]
    info = None
    KINDS = {"registration_transactions_car": "cars", "registration_transactions_motorcycle": "motorcycles"}

    def editions(self, ds):
        return sorted(int(y) for y in META[ds]["link_editions"])

    def fetch(self, force=False):
        for ds in self.DATASETS:
            for y in self.editions(ds):
                url = META[ds]["link_parquet"].replace("YYYY-MM-DD", str(y))
                self.download(url, f"{self.KINDS[ds]}_{y}.parquet", force=force or y >= dt.date.today().year, expect_binary=True)

    def process(self):
        out, files = {}, []
        for ds in self.DATASETS:
            kind = self.KINDS[ds]
            counts = defaultdict(lambda: defaultdict(int))  # state → year → n
            last = None
            for y in self.editions(ds):
                f = f"{kind}_{y}.parquet"
                files.append(f)
                t = _pq(self.raw_dir / f, ["date_reg", "state"])
                for d, st in zip(t.column("date_reg").to_pylist(), t.column("state").to_pylist()):
                    counts[st or "Unknown"][d.year if hasattr(d, "year") else int(str(d)[:4])] += 1
                    last = max(last, d) if last and d else (d or last)
            out[kind] = {st: dict(ys) for st, ys in counts.items()}
            out[kind + "_last_date"] = _iso(last)
            print(f"    {kind}: {sum(sum(v.values()) for v in counts.values()):,} registrations to {_iso(last)}")
        return {"vintage": f"JPJ registrations to {out['cars_last_date']}", "_files": files, "data": out}


Vehicles.info = Vehicles.make_info(
    "dgm_vehicles", "Car and motorcycle registrations by state (JPJ), every transaction since 2000",
    ["New vehicles per 1,000 residents (timeline)"],
)


class PriceCatcher(DataGovMy):
    DATASETS = ["pricecatcher", "lookup_premise", "lookup_item"]
    info = None

    def months(self):
        eds = sorted(META["pricecatcher"]["link_editions"])
        this = dt.date.today().strftime("%Y-%m")
        complete = [e for e in eds if e < this]
        picks = [e for e in complete if e.endswith("-06")]
        if complete and complete[-1] not in picks:
            picks.append(complete[-1])
        return picks

    def fetch(self, force=False):
        for ds in ("lookup_premise", "lookup_item"):
            self.download(META[ds]["link_parquet"], f"{ds}.parquet", force=force, expect_binary=True)
        for m in self.months():
            self.download(META["pricecatcher"]["link_parquet"].replace("YYYY-MM-DD", m), f"pricecatcher_{m}.parquet",
                          force=force, expect_binary=True)

    def process(self):
        prem = _pq(self.raw_dir / "lookup_premise.parquet").to_pylist()
        items = _pq(self.raw_dir / "lookup_item.parquet").to_pylist()
        where = {r["premise_code"]: (r["state"], r["district"], r["premise_type"]) for r in prem}
        out = {"items": {r["item_code"]: {k: r[k] for k in ("item", "unit", "item_group", "item_category")} for r in items},
               "months": {}}
        files = ["lookup_premise.parquet", "lookup_item.parquet"]
        for m in self.months():
            f = f"pricecatcher_{m}.parquet"
            files.append(f)
            t = _pq(self.raw_dir / f, ["premise_code", "item_code", "price"])
            prices = defaultdict(list)  # (state, district, item) → prices
            for pc, ic, pr in zip(t.column("premise_code").to_pylist(), t.column("item_code").to_pylist(), t.column("price").to_pylist()):
                w = where.get(pc)
                if w and pr is not None and pr > 0:
                    prices[(w[0], w[1], ic)].append(pr)
            med = defaultdict(dict)
            for (st, di, ic), ps in prices.items():
                med[f"{st}|{di}"][str(ic)] = [round(statistics.median(ps), 3), len(ps)]
            out["months"][m] = med
            print(f"    pricecatcher {m}: {t.num_rows:,} price records, {len(med)} districts")
        return {"vintage": f"PriceCatcher {', '.join(self.months())}", "_files": files, "data": out}


PriceCatcher.info = PriceCatcher.make_info(
    "dgm_pricecatcher", "PriceCatcher: prices of everyday items at shops and markets across Malaysia (KPDN)",
    ["Cost-of-living lens (basket of everyday items)"],
)


class Ridership(DataGovMy):
    DATASETS = ["ridership_od_rapidrail_daily", "ridership_od_komuter"]
    info = None
    FILE = {"ridership_od_rapidrail_daily": "rapidrail_{y}_daily.parquet", "ridership_od_komuter": "komuter_{y}.parquet"}

    def year(self, ds):
        eds = sorted(int(y) for y in META[ds]["link_editions"])
        full = [y for y in eds if y < dt.date.today().year]
        return full[-1] if full else eds[-1]

    def fetch(self, force=False):
        for ds in self.DATASETS:
            y = self.year(ds)
            self.download(META[ds]["link_parquet"].replace("YYYY-MM-DD", str(y)), self.FILE[ds].format(y=y),
                          force=force, expect_binary=True)

    def process(self):
        out, files = {}, []
        for ds in self.DATASETS:
            y = self.year(ds)
            f = self.FILE[ds].format(y=y)
            files.append(f)
            t = _pq(self.raw_dir / f, ["date", "origin", "destination", "ridership"])
            pair = defaultdict(float)
            days = set()
            for d, o, de, r in zip(*(t.column(c).to_pylist() for c in ("date", "origin", "destination", "ridership"))):
                days.add(d)
                if o and de and r and o != de and "All" not in o and "All" not in de:
                    pair[(o, de)] += r
            n = max(1, len(days))
            key = "rapidrail" if "rapidrail" in ds else "komuter"
            out[key] = {"year": y, "days": n, "pairs": [[o, d, round(v / n, 1)] for (o, d), v in pair.items() if v / n >= 1]}
            print(f"    {key} {y}: {len(pair):,} station pairs over {n} days")
        return {"vintage": "; ".join(f"{k} {v['year']}" for k, v in out.items()), "_files": files, "data": out}


Ridership.info = Ridership.make_info(
    "dgm_ridership", "Rail ridership between stations: Rapid Rail (LRT, MRT, monorail) and KTM Komuter",
    ["Rail flows layer"],
)


class RailStations(Source):
    """Station coordinates from the official GTFS Static feeds that data.gov.my's transport API serves
    (api.data.gov.my/gtfs-static → the operators' files on Amazon S3)."""

    FEEDS = {
        "rapidrail": "https://openapi-malaysia-transport.s3.ap-southeast-1.amazonaws.com/prasarana/gtfs_rapid_rail_kl.zip",
        "ktmb": "https://openapi-malaysia-transport.s3.ap-southeast-1.amazonaws.com/ktmb/gtfs_ktmb.zip",
    }

    def fetch(self, force=False):
        for k, url in self.FEEDS.items():
            self.download(url, f"{k}.zip", force=force, expect_binary=True)

    def process(self):
        import csv
        import io
        import zipfile
        out = {}
        for k in self.FEEDS:
            z = zipfile.ZipFile(self.raw_dir / f"{k}.zip")
            name = next(n for n in z.namelist() if n.endswith("stops.txt") and "__MACOSX" not in n)
            rows = list(csv.DictReader(io.StringIO(z.read(name).decode("utf-8-sig"))))
            out[k] = [{"id": r["stop_id"], "name": r["stop_name"], "lat": float(r["stop_lat"]), "lon": float(r["stop_lon"]),
                       "category": r.get("category") or "", "route": r.get("route_id") or ""} for r in rows if r.get("stop_lat")]
            print(f"    {k}: {len(out[k])} stops")
        return {"vintage": "GTFS Static (Prasarana, KTMB)", "_files": [f"{k}.zip" for k in self.FEEDS], "data": out}


from ..core.source import SourceInfo  # noqa: E402

RailStations.info = SourceInfo(
    id="rail_gtfs", title="Rail station locations (GTFS Static: Prasarana Rapid Rail, KTMB)",
    publisher="Prasarana Malaysia and KTMB via data.gov.my (api.data.gov.my/gtfs-static)",
    homepage="https://developer.data.gov.my/realtime-api/gtfs-static", license="Creative Commons Attribution 4.0 (CC BY 4.0), Government of Malaysia open data",
    description="Stops of the Rapid Rail KL (LRT, MRT, monorail, BRT) and KTMB networks with their coordinates, used to place "
                "the stations of the rail ridership data.",
    used_for=["Rail flows layer (station positions)"],
)
