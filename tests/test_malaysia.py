"""Malaysia-specific pipeline logic: name joins, projection, sector-job estimates, district rules."""

import unittest

from pipeline.build.districts import evaluate
from pipeline.build.economy import sector_jobs
from pipeline.core import names
from pipeline.core.geo import MAP_SCALE, MapProjection


class Names(unittest.TestCase):
    def test_aliases_and_merges(self):
        self.assertEqual(names.key("Perak", "Larut & Matang"), ("Perak", "Larut Dan Matang"))
        self.assertEqual(names.key("Perak", "Kinta (Ipoh)"), ("Perak", "Kinta"))
        self.assertEqual(names.key("Sarawak", "Siburan"), ("Sarawak", "Kuching"))  # carved out in 2024
        self.assertEqual(names.key("W.P. Kuala Lumpur", "Keramat"), ("W.P. Kuala Lumpur", "W.P. Kuala Lumpur"))
        self.assertIsNone(names.key("Johor", "All Districts"))
        self.assertIsNone(names.key("Sabah", "Supra"))


class Projection(unittest.TestCase):
    def test_round_trip_and_scale(self):
        p = MapProjection(0, 0, 0)
        lon, lat = p.inverse(*p(101.69, 3.14))
        self.assertAlmostEqual(lon, 101.69, places=6)
        self.assertAlmostEqual(lat, 3.14, places=6)
        x0, _ = p(101.0, 3.0)
        x1, _ = p(102.0, 3.0)
        self.assertAlmostEqual((x1 - x0) / MAP_SCALE, 111.0, delta=1.5)  # one degree of longitude near the equator


class Jobs(unittest.TestCase):
    def test_scaled_to_employed_and_zero_sector(self):
        gdp = {"p1": 0.0, "p2": 10.0, "p3": 50.0, "p4": 10.0, "p5": 100.0}
        prod = {"p1": 1.0, "p2": 10.0, "p3": 5.0, "p4": 1.0, "p5": 2.0}
        j = sector_jobs(gdp, prod, 1000)
        self.assertEqual(j["agriculture"], 0)
        self.assertAlmostEqual(sum(j.values()), 1000, delta=2)
        self.assertGreater(j["services"], j["manufacturing"])

    def test_missing_input_is_null(self):
        j = sector_jobs({"p1": 1.0}, {"p1": 1.0}, 100)
        self.assertTrue(all(v is None for v in j.values()))


class DistrictRule(unittest.TestCase):
    NAT = {"agriculture": 0.1, "mining": 0.01, "manufacturing": 0.2, "construction": 0.09, "services": 0.6}

    def test_oil_town(self):
        jobs = {"agriculture": 1000, "mining": 3000, "manufacturing": 5000, "construction": 2000, "services": 9000}
        _, ds = evaluate(jobs, self.NAT, 0, False)
        iz = next(d for d in ds if d["id"] == "industrial_zone")
        self.assertEqual(iz["sub"], "mining")

    def test_putrajaya_is_first(self):
        jobs = {"agriculture": 10, "mining": 0, "manufacturing": 100, "construction": 500, "services": 9000}
        _, ds = evaluate(jobs, self.NAT, 0, True)
        self.assertEqual(ds[0]["id"], "government_plaza")


if __name__ == "__main__":
    unittest.main()
