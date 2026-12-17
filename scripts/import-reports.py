"""Import the paired offline snapshots produced by build_ipo_tracker_claude.py."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
reports = Path(sys.argv[1])


def extract(name):
    html = (reports / f"US_IPO_{name}_Claude.html").read_text()
    return json.loads(re.search(r"^const D = (.*);$", html, re.MULTILINE)[1])


tracker = extract("Tracker")
winners = extract("Winners")
eligible = [row for row in tracker["rows"] if row["u"]]
successful = {row["t"] for row in eligible if row["r6"] > 0}
if (tracker["cutoff"] != winners["cutoff"] or len(eligible) != winners["kpi"]["n"]
        or successful != {row["t"] for row in winners["table"]}):
    raise ValueError("The two reports have different comparison cohorts or cutoff dates")
prices = {}
for row in eligible:
    price = row["of"]
    if price is None or price <= 0:
        continue
    point = prices.setdefault(price, {"price": price, "wins": 0, "count": 0})
    point["count"] += 1
    point["wins"] += int(row["r6"] > 0)
winners["offerPrices"] = [prices[p] for p in sorted(prices)]
winners["profile"] = [group for group in winners["profile"] if group["title"] != "Offer price"]

for name, data in [("tracker", tracker), ("winners", winners)]:
    (root / "data" / f"{name}.json").write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
