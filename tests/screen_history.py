from datetime import date, timedelta
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from screener import historic


class HistoricalScreens(unittest.TestCase):
    def test_annual_windows(self):
        eps = dict(
            zip(
                [date(y, 12, 31) for y in range(2015, 2026)],
                [10, 9.5, 10, 10, 9, 10, 11, 12, 13, 14, 20],
            )
        )
        prices = {
            date(y, 1, 1) + timedelta(days=i): 22
            for y in range(2021, 2026)
            for i in range(200)
        }
        asof = date(2026, 4, 1)
        data = historic(eps, prices, asof)
        self.assertEqual(data["growth"], 2)
        self.assertEqual(data["drops"], 2)
        self.assertEqual(data["peak"], 2)
        prices.pop(date(2022, 1, 1))
        self.assertNotIn("peak", historic(eps, prices, asof))
        eps.pop(date(2018, 12, 31))
        self.assertNotIn("drops", historic(eps, prices, asof))
        self.assertNotIn("growth", historic(eps, prices, asof))
