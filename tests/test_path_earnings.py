import gzip, json, unittest
from pathlib import Path


class ChartEarnings(unittest.TestCase):
    def test_as_of_data(self):
        base = Path(__file__).resolve().parents[1]
        with gzip.open(base / "public/lab/path-earnings.gz") as stream:
            x = json.load(stream)
        rows = json.loads((base / "data/tracker.json").read_text())["rows"]
        for row in rows:
            if not row.get("p"):
                continue
            k = row["t"] + "@" + row["d"]
            r = x["stocks"][k]
            self.assertEqual(x["dates"][r["start"]], row["d"])
            record = None
            changes = dict(r["changes"])
            for i, px in enumerate(r["closes"]):
                day = x["dates"][r["start"] + i]
                record = changes.get(i, record)
                if record:
                    self.assertLessEqual(record["filed"], day)
                if px and row["p"][i] is not None:
                    self.assertAlmostEqual(
                        px / r["closes"][0] - 1, row["p"][i], delta=0.001, msg=k
                    )


class DatedSources(unittest.TestCase):
    def test_quarters(self):
        from scripts.ipo_statements import quarterly_years

        rows = [
            dict(
                kind="Q",
                form="10-Q",
                filed=stamp,
                end=stamp,
                acc=stamp,
                income=i,
                sales=20,
            )
            for i, stamp in enumerate(
                ["2024-03-31", "2024-06-30", "2024-09-30", "2024-12-31"]
            )
        ]
        rows[-1]["filed"] = "2025-02-15"
        self.assertEqual(list(quarterly_years(rows[:-1])), [])
        (record,) = quarterly_years(rows)
        self.assertEqual(
            (record["income"], record["sales"], record["filed"]), (6, 80, "2025-02-15")
        )
        rows[1]["end"] = "2024-04-10"
        self.assertEqual(list(quarterly_years(rows)), [])

    def test_prospectus_annual_columns(self):
        from scripts.ipo_statements import annual_summary

        text = "Year Ended Six Months Ended 2020 2021 2021 2022 (in thousands) Statements of Operations Revenue $ 2,000 $ 3,000 $ 1,000 $ 1,005 Net loss $ (500) $ (200) $ (100) $ (150) "
        result = annual_summary(text, 2022)
        self.assertEqual(result["income"], -0.2)
        self.assertEqual(result["sales"], 3)
        self.assertIsNone(annual_summary("Pro forma " + text, 2022))

    def test_full_statement_sales(self):
        from scripts.ipo_statements import annual_summary

        header = "Years ended 2025 2024 (in thousands) Statement of operations "
        footer = " Net income $ 300 $ 200 Deferred revenue $ 123 $ 456"
        self.assertIsNone(annual_summary(header + footer, 2026)["sales"])
        rows = "Resource sales $ 100 $ 50 Total revenues $ 2,000 $ 1,000"
        self.assertEqual(annual_summary(header + rows + footer, 2026)["sales"], 2)
