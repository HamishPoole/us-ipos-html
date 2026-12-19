from collections import defaultdict, Counter
import statistics, json, sys, gzip, math
from pathlib import Path
import pandas as pd
from lab_data import load, save, base, cache
from ownership_sources import identifiers, extract
from ownership import positions, short


def calendar():
    out = []
    for path in sorted(cache.glob("calendar*.json")):
        doc = load(path).get("data") or {}
        for name, field in [
            ("priced", "pricedDate"),
            ("filed", "filedDate"),
            ("withdrawn", "withdrawDate"),
            ("upcoming", "expectedPriceDate"),
        ]:
            part = doc.get(name) or {}
            for r in part.get("upcomingTable", part).get("rows") or []:
                if not r.get(field):
                    continue
                out.append(
                    [
                        str(pd.Timestamp(r[field]).date()),
                        name,
                        r["companyName"],
                        r.get("proposedTickerSymbol"),
                        r.get("proposedExchange"),
                        r.get("proposedSharePrice"),
                        r.get("sharesOffered"),
                        r.get("dollarValueOfSharesOffered"),
                        r["dealID"],
                    ]
                )
    save("calendar", sorted(out, key=lambda r: r[0], reverse=True))


# Reviewed CIKs only, preserving independent advisers with similar names.
families = {
    c: "Vanguard"
    for c in "0000102909 0001767306 0000933478 0001811242 0002100119 0002100121 0001550100 0001680208 0001984256 0000947529".split()
}
families.update({"0001364742": "BlackRock", "0002012383": "BlackRock"})


def audit(root):
    folder = base / "public/ownership"
    history = load(folder / "history.gz")
    cutoff = pd.Timestamp(history["cutoff"])
    rows = {
        r["t"]: r for r in json.loads((base / "data/tracker.json").read_text())["rows"]
    }
    ids, _, _ = identifiers(root, rows)
    meta, h = extract(root, ids)
    # Recompute each historical quarter including delayed filings as of archive end.
    revised, _ = positions(meta, h, cutoff, include_late=True)
    totals = revised.groupby(["ticker", "period"]).shares.sum().to_dict()
    previous = {}
    runs = {}
    weights = defaultdict(list)
    results = {}
    for p in history["periods"]:
        day = p["date"]
        detail = load(folder / (day + ".gz"))
        current = {}
        added = defaultdict(list)
        result = {}
        for item in p["rows"]:
            t = item["t"]
            old = previous.get(t, {})
            active = {a[0]: a for a in detail[t] if a[2]}
            current[t] = active
            byfamily = Counter()
            balance = 0
            overlap = 0
            buys = 0
            drift = []
            relative = []
            value_change = price_change = quantity_change = 0
            paired = 0
            for c, status, n, prior, usd, w, _, _ in detail[t]:
                if n:
                    byfamily[families.get(c, c)] += n
                if status in ["New", "Initial"] and w:
                    if weights[c]:
                        relative.append(w / statistics.median(weights[c]))
                    added[c].append(w)
                if n and prior and c in old:
                    paired += 1
                    before = old[c]
                    dp = usd / n - before[4] / prior
                    dn = n - prior
                    value_change += usd - before[4]
                    quantity_change += dn * before[4] / prior
                    price_change += prior * dp
                    runs[c, t] = (runs.get((c, t), 0) + 1) if n > prior else 0
                    if runs[c, t] >= 3:
                        buys += 1
                    if w and before[5]:
                        drift.append(w - before[5])
                else:
                    runs[c, t] = 0
                if c in old and n:
                    overlap += min(n / item["shares"], old[c][2] / sum0[t])
            total = totals.get((t, pd.Timestamp(day)), 0)
            result[t] = dict(
                families=len(byfamily),
                familyTop=short(
                    sum(v for _, v in byfamily.most_common(5)) / item["shares"]
                ),
                churn=short(1 - overlap) if old else None,
                buyers=buys,
                material=short(statistics.median(relative)) if relative else None,
                revised=int(total),
                paired=paired,
                quantity=round(quantity_change),
                price=round(price_change),
                interaction=round(value_change - price_change - quantity_change),
            )
        for c, values in added.items():
            weights[c].extend(values)
        previous = current
        sum0 = {r["t"]: r["shares"] for r in p["rows"]}
        results[day] = result
    save("audit", results)


if __name__ == "__main__":
    calendar()
    audit(Path(sys.argv[1]).resolve())
