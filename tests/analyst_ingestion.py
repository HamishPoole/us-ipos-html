import sys
import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import analyst_asx as asx
import analyst_sources as us
from analyst_schedule import config


def article(stamp):
    return f"""<link rel="canonical" href="{asx.HOST}/news/evening-wrap-example">
    <meta property="article:published_time" content="{stamp}">
    <table>
    <tr><th>Company</th><th>Broker</th><th>Action</th><th>Rating</th><th>Price Target</th></tr>
    <tr><td>CSL</td><td>A</td><td>Downgraded</td><td>Hold (from Buy)</td><td>$95 (from $110)</td></tr>
    <tr><td></td><td>B</td><td>Retained</td><td>Buy</td><td>95c (from $1)</td></tr>
    <tr><td></td><td>C</td><td>Retained</td><td>Buy</td><td>$5</td></tr>
    <tr><td>UNK</td><td>D</td><td>Initiated</td><td>Buy</td><td>$5</td></tr>
    </table>"""


class Ingestion(unittest.TestCase):
    def test_rows(self):
        report = asx.parse_report(article("2026-12-17T23:00:00Z"), {"ASX:CSL"})
        self.assertEqual(report["day"], "2026-12-18")
        self.assertEqual(len(report["issues"]), 1)
        self.assertEqual(len(report["rows"]), 2)
        self.assertEqual(report["rows"][0][3:], ["Buy", "Hold", "down", 110, 95])
        self.assertEqual(
            report["rows"][1][1:], ["ASX:CSL", "B", "Buy", "Buy", "main", 1, 0.95]
        )

    def test_cache(self):
        with TemporaryDirectory() as tmp, patch.object(
            asx, "cache", Path(tmp)
        ), patch.object(asx, "Reader") as reader:
            html = article(datetime.now(asx.SYDNEY).isoformat())
            pages = {asx.LATEST: html, asx.NEWS: "<urlset/>"}
            reader.return_value.fetch.side_effect = pages.__getitem__

            def run():
                return asx.scrape({"ASX:CSL"}, days=2)

            self.assertEqual(run()["updated"], 1)
            file = next((Path(tmp) / "asx").glob("*.json"))
            saved = file.read_bytes()
            self.assertEqual(run()["updated"], 0)
            for bad in ["<html/>", html.replace("Downgraded", "Unknown")]:
                pages[asx.LATEST] = bad
                self.assertTrue(run()["failed"])
                self.assertEqual(saved, file.read_bytes())

    def test_rotation(self):
        stocks = ["ASX:CSL", "NYSE:A", "NASDAQ:B", "NYSE:C", "NYSE:D"]
        attempts = {"NYSE:A": "2026-12-01", "NASDAQ:B": "2026-12-02"}
        self.assertEqual(
            us.plan(stocks, attempts, "2026-12-02", 3), ["NYSE:A", "NYSE:C", "NYSE:D"]
        )

    def test_throttle(self):
        import yfinance

        class RateLimitError(Exception):
            pass

        with TemporaryDirectory() as tmp, patch.object(
            us, "cache", Path(tmp)
        ), patch.object(yfinance, "set_tz_cache_location"), patch.object(
            yfinance, "Ticker", side_effect=RateLimitError
        ):
            result = us.download(["NYSE:A", "NYSE:B"], 2)
            self.assertEqual(result["attempted"], 1)
            self.assertEqual(result["stopped"], "rate limited")

    def test_schedule(self):
        for market, start, hour in [("us", 2, 9), ("asx", 1, 18)]:
            job = config(market, Path("/tmp/project/venv/bin/python"))
            self.assertEqual(
                job["ProgramArguments"][-3:], [market, "--root", "/tmp/project"]
            )
            self.assertEqual(
                [v["Weekday"] for v in job["StartCalendarInterval"]],
                list(range(start, start + 5)),
            )
            self.assertEqual(job["StartCalendarInterval"][0]["Hour"], hour)


class Buybacks(unittest.TestCase):
    def test_history_requires_eight_consecutive_years(self):
        from buybacks import history

        annual = {f"{year}-09-30": 10 for year in range(2018, 2027)}
        self.assertEqual(history(annual, "2026-12-09"), 80)
        del annual["2023-09-30"]
        self.assertIsNone(history(annual, "2026-12-09"))

    def test_separate_actions(self):
        from buybacks import parse_text

        rows = list(
            parse_text(
                "On January 1, 2026, the Board of Directors authorized an additional $5 billion share repurchase program. From January 2, 2026 through January 5, 2026, we repurchased 2 million shares for $100 million."
            )
        )
        self.assertEqual(
            {r["kind"]: r["amount"] for r in rows},
            {"Authorization reported": 5e9, "Dated purchases": 1e8},
        )
        self.assertEqual(
            list(parse_text("We may repurchase 1 million shares for $10 million.")), []
        )

    def test_period_matching_and_splits(self):
        import buybacks as b

        end = "2026-03-31"
        cost = dict(val=200, start="2026-01-01", end=end, accn="1")
        num = dict(cost, val=10)
        row = {
            b.retired: cost,
            b.cash: cost,
            b.pairs[b.retired]: num,
            b.shares: dict(val=90, end=end),
        }
        facts = {
            (1, end): row,
            (1, "2025-12-31"): {b.shares: dict(val=100, end="2025-12-31")},
        }

        def event():
            (one,) = b.frame_events(facts, {})
            return one

        self.assertEqual(event()["base"], 100)
        row[b.shares]["val"] = 900
        self.assertNotIn("base", event())
        num["start"] = "2026-01-15"
        self.assertNotIn("count", event())
