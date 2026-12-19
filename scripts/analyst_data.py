"""Build an independent, source-linked broker actions archive."""
from pathlib import Path
from datetime import date
import csv, json, math, gzip, argparse
from urllib.parse import urlparse
from analyst_sources import base, cache
import duckdb


def positive(x):
    if x is None or x == "":
        return None
    n = float(x)
    return n if n > 0 and math.isfinite(n) else None


def compile_actions(names):
    reports = json.loads((base / "data/analyst-reports.json").read_text())
    events = {}
    sources = {}
    checked = {}

    def add(row, url):
        day, key, firm, prior, rating, kind, before, after = row
        date.fromisoformat(day)
        if (
            not firm
            or key not in names
            or kind not in ("up", "down", "init", "main", "reit", "drop", "resume")
        ):
            raise ValueError(row)
        if urlparse(url).scheme != "https" or not urlparse(url).netloc:
            raise ValueError(url)
        before, after = positive(before), positive(after)
        if (
            kind == "main"
            and (not before or not after or before == after)
            and (not prior or prior == rating)
        ):
            return
        index = sources.setdefault(url, len(sources))
        event = [
            day,
            key,
            firm,
            prior or None,
            rating or None,
            kind,
            before,
            after,
            index,
        ]
        events[day, key, firm.strip().casefold(), kind] = event

    for path in sorted((cache / "us").glob("*.json")):
        item = json.loads(path.read_text())
        key = item["key"]
        if key not in names:
            continue
        checked[key] = item["checked"]
        for d, firm, old, new, kind, a, b in item["rows"]:
            if firm:
                add(
                    [d, key, firm, old, new, kind, a, b],
                    "https://finance.yahoo.com/quote/"
                    + key.split(":")[1].replace(".", "-")
                    + "/analysis/",
                )
    # Hand-checked historical changes take precedence over automated extraction.
    for path in sorted((cache / "asx").glob("*.json")):
        item = json.loads(path.read_text())
        for row in item["rows"]:
            if row[1] in names:
                add(row, item["url"])
    for row in reports["rows"]:
        if row[1] in names:
            add(row, reports["sources"][row[0]])
    for path in sorted((cache / "imports").glob("*.csv")):
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for r in csv.DictReader(stream):
                add(
                    [
                        r[k].strip()
                        for k in [
                            "date",
                            "listing",
                            "broker",
                            "prior_rating",
                            "rating",
                            "action",
                            "prior_target",
                            "target",
                        ]
                    ],
                    r["source"],
                )
    return (
        sorted(events.values(), key=lambda r: r[0], reverse=True),
        list(sources),
        checked,
    )


def revisions(root, names):
    result = []
    with duckdb.connect(
        str(root / "EODHD_db_codex/data/shared/fundamentals_12m.duckdb"), read_only=True
    ) as db:
        records = db.execute(
            """select exchange_name,ticker,day,details from earnings_trend_snapshot join security using(security_id)
        join listing_coverage using(ticker) where not delisted and kind='Common Stock'
        qualify row_number() over(partition by ticker,item order by day desc)=1 order by day desc, ticker,item"""
        ).fetchall()
        for exchange, ticker, day, raw in records:
            key = exchange + ":" + ticker.rsplit(".", 1)[0]
            if key not in names:
                continue
            d = json.loads(raw)
            values = [
                d.get(k)
                for k in [
                    "epsTrendCurrent",
                    "epsTrend7daysAgo",
                    "epsTrend30daysAgo",
                    "epsTrend60daysAgo",
                    "epsTrend90daysAgo",
                    "epsRevisionsDownLast30days",
                    "epsRevisionsUpLast30days",
                    "earningsEstimateNumberOfAnalysts",
                ]
            ]
            if not d.get("date") or values[0] is None:
                continue
            v = [
                float(x)
                if x not in (None, "", "NA") and math.isfinite(float(x))
                else None
                for x in values
            ]
            if any(x is not None and x != v[0] for x in v[1:5]) or v[5] or v[6]:
                result.append([str(day), key, d["date"], d.get("period"), *v])
    return result


def build(root, health=None):
    names = json.loads((cache / "listings.json").read_text())
    events, sources, checked = compile_actions(names)
    estimates = revisions(root, names)
    if not events or not estimates or not names:
        raise ValueError("Empty source detected. Previous archive retained.")
    out = base / "public/lab/analysts.gz"
    if health is None and (cache / "health.json").exists():
        health = json.loads((cache / "health.json").read_text())
    if health is not None:
        health["eps"] = max(row[0] for row in estimates)
    obj = dict(
        health=health,
        names=names,
        events=events,
        sources=sources,
        checked=checked,
        estimates=estimates,
    )
    tmp = out.with_suffix(".tmp")
    tmp.write_bytes(
        gzip.compress(
            json.dumps(obj, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    tmp.replace(out)
    print(
        len(events),
        "actions",
        len(checked),
        "US symbols checked",
        len(estimates),
        "EPS observations",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, default=base.parent)
    build(p.parse_args().root)
