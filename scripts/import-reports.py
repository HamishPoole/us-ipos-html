"""Import the paired offline snapshots produced by build_ipo_tracker_claude.py."""

import json
import random
from datetime import datetime
from tempfile import TemporaryDirectory
import fcntl
import re
from statistics import mean, median, quantiles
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
if (
    tracker["cutoff"] != winners["cutoff"]
    or len(eligible) != winners["kpi"]["n"]
    or successful != {row["t"] for row in winners["table"]}
):
    raise ValueError(
        "The two reports have different comparison cohorts or cutoff dates"
    )
# A symbol can be reused. Require an explicit listing match before publishing.
gics = json.loads((root / "data/gics.json").read_text())
pending = set()
for row in tracker["rows"] + winners["table"]:
    key = f"{row['t']}@{row['d']}"
    if key not in gics["listings"]:
        pending.add(key)
        row.update(
            sec="Awaiting classification",
            group="",
            industry="",
            subIndustry="",
            gics="",
            classification="Pending",
        )
        continue
    listing = gics["listings"][key]
    code = listing["code"]
    row["c"] = listing["issuer"]
    row["classification"] = listing["source"]
    if listing["source"] == "Shell" and code is None:
        row.update(
            sec="Ineligible (shell)", group="", industry="", subIndustry="", gics=""
        )
        continue
    if not code or not re.fullmatch(r"[0-9]{8}", code):
        raise ValueError(f"Invalid GICS code for {key}")
    row["gics"] = code
    for size, level in [(2, "sec"), (4, "group"), (6, "industry"), (8, "subIndustry")]:
        row[level] = gics["labels"][code[:size]]

# Rebuild both sector panels from exactly the same classified comparisons.
sectors = {}
for row in eligible:
    if row["gics"]:
        sectors.setdefault(row["sec"], []).append(row["r6"])
summaries = []
rates = []
rng = random.Random(42)
for sector, returns in sorted(sectors.items(), key=lambda pair: -len(pair[1])):
    n = len(returns)
    wins = sum(value > 0 for value in returns)
    rates.append(
        dict(
            b=sector, n=n, w=wins, rate=wins / n, lift=wins / n / winners["kpi"]["base"]
        )
    )
    if n >= 5:
        samples = [median(rng.choices(returns, k=n)) for _ in range(2000)]
        bounds = quantiles(samples, n=20)
        summaries.append(
            dict(
                b=sector,
                n=n,
                med=median(returns),
                lo=bounds[0],
                hi=bounds[-1],
                above=wins / n,
                mean=mean(returns),
            )
        )
panel = next(group for group in tracker["splits"] if group["id"] == "sector")
panel.update(
    title="GICS sector",
    sub="Six-month change by GICS sector (5+ comparisons, including inferred classifications)",
    rows=summaries,
)
profile = next(group for group in winners["profile"] if group["title"] == "Sector")
profile.update(title="GICS sector", rows=rates)

prices = {}
for row in eligible:
    price = row["of"]
    if price is None or price <= 0:
        continue
    point = prices.setdefault(price, {"price": price, "wins": 0, "count": 0})
    point["count"] += 1
    point["wins"] += int(row["r6"] > 0)
winners["offerPrices"] = [prices[p] for p in sorted(prices)]
winners["profile"] = [
    group for group in winners["profile"] if group["title"] != "Offer price"
]

output = root / "data"
with TemporaryDirectory(dir=output) as tmp, Path(__file__).open() as lock:
    stage = Path(tmp)
    for name, data in [("tracker", tracker), ("winners", winners)]:
        (stage / f"{name}.json").write_text(
            json.dumps(data, indent=2, allow_nan=False) + "\n"
        )
    fcntl.flock(lock, fcntl.LOCK_EX)
    research = reports / "research.json"
    evidence = json.loads(
        (research if research.exists() else output / "research.json").read_text()
    )
    expected_date = datetime.strptime(tracker["cutoff"], "%d %b %Y").date().isoformat()
    expected_keys = {row["t"] + "@" + row["d"] for row in tracker["rows"]}
    if evidence["cutoff"] != expected_date or set(evidence["rows"]) != expected_keys:
        raise ValueError(
            "Research and report cohorts differ. Use make refresh for a paired rebuild."
        )
    if research.exists():
        (stage / "research.json").write_bytes(research.read_bytes())
    current = output / "tracker.json"
    if current.exists():
        previous = json.loads(current.read_text())

        def cutoff(snapshot):
            return datetime.strptime(snapshot["cutoff"], "%d %b %Y")

        if cutoff(tracker) < cutoff(previous):
            raise ValueError("Incoming prices are older than the dashboard snapshot")
        keys = {(r["t"], r["d"]) for r in tracker["rows"]}
        missing = [
            (r["t"], r["d"]) for r in previous["rows"] if (r["t"], r["d"]) not in keys
        ]
        if missing:
            raise ValueError(f"Refresh would discard listings: {missing}")
    for path in stage.glob("*.json"):
        path.replace(output / path.name)
print(
    f"{len(tracker['rows'])} listings through {max(r['d'] for r in tracker['rows'])}, "
    f"prices through {tracker['cutoff']}, {len(eligible)} six-month comparisons"
)
if pending:
    print("Pending GICS:", ", ".join(sorted(pending)))
