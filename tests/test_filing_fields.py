"""Run with python3 -m unittest discover -s tests."""

import unittest
from scripts.filing_fields import preliminary, terms, financials


class ProspectusTests(unittest.TestCase):
    def test_markup_inside_share_count(self):
        for headline, expected in [
            ("3, 90 0,000 Shares of Common Stock", 3900000),
            ("5 ,000,000 Class A Ordinary Shares", 5000000),
            ("1, 0 50,000 Ordinary Shares", 1050000),
        ]:
            self.assertEqual(terms(headline, 10, {}, 2022)["sold"], expected)

    def test_preliminary_headline_supersedes_fee_table(self):
        cover = (
            "Includes 600,000 shares that the underwriters may purchase. "
            "PRELIMINARY PROSPECTUS 4,000,000 shares "
            "We are selling 3,000,000 shares. The initial public offering "
            "price is between $12 and $14 per share."
        )
        self.assertEqual(
            preliminary(cover), {"low": 12, "high": 14, "proposed": 4000000}
        )

    def test_combined_offering(self):
        cover = (
            "1,340,000 Class A Ordinary Shares by the Company "
            "660,000 Class A Ordinary Shares by the Selling Shareholder"
        )
        self.assertEqual(terms(cover, 4, {}, 2025)["sold"], 2000000)

    def test_units_and_warrants(self):
        result = terms(
            "1,400,000 Units Each Consisting of one share and a warrant. "
            "42,000 Shares of Common Stock Underlying Warrants",
            4,
            {},
            2024,
        )
        self.assertTrue(result["unit"])
        self.assertNotIn("sold", result)

    def test_post_issue_share_count_ignores_overallotment(self):
        text = (
            "Common stock outstanding immediately after this offering "
            "42,269,537 shares (or 43,252,937 shares if exercised)"
        )
        self.assertEqual(terms(text, 10, {}, 2021)["outstanding"], 42269537)
        self.assertNotIn("outstanding", terms("Class A " + text, 10, {}, 2021))

    def test_unequal_vote_evidence(self):
        text = "Class A has one vote per share. Class B has ten votes per share."
        self.assertTrue(terms(text, 10, {}, 2021)["unequal"])
        self.assertNotIn(
            "unequal", terms(text.replace("ten votes", "one vote"), 10, {}, 2021)
        )

    def test_rolling_financials(self):
        statement = (
            "Year Ended 2022 2023 Six Months Ended 2023 2024 (in thousands) "
            "Total revenue $ 800 1000 450 600 Operating loss (10) (30) (15) (12) "
            "Net loss (20) (40) (20) (30)"
        )
        self.assertEqual(
            financials(statement, 2024),
            {"sales": 1.15, "period": "LTM", "income": -0.05, "op": -0.027},
        )
