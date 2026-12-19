"""Build the session chart's dated SEC inputs. Monetary values in USD millions."""
import argparse
import gzip
import json
from datetime import date
from pathlib import Path
from prospectuses import filings
from path_history import history, cover_shares
from ipo_statements import extract, quarterly_years
from collections import defaultdict

BASE = Path(__file__).resolve().parents[1]
LAB = BASE / "public/lab"


def load(file):
    with gzip.open(file) as f:
        return json.load(f)


def reports(row, info, financials, filing_dates):
    t = row["t"]
    events = []
    source = "CCHH" if t == "FDVS" else t
    records = [
        f
        for f in financials.get(source, [])
        if (t != "FDVS" or f["cik"] == 2074123)
        and (t != "AGLT" or f["end"] >= "2026-11-04")
    ]
    events.extend(quarterly_years(records))
    for f in records:
        if f["kind"] != "FY" or f["form"].startswith(("DEF", "PRE")):
            continue
        if not any(k in f for k in ("income", "sales")):
            continue
        events.append(
            dict(
                filed=f["filed"],
                end=f["end"],
                label="SEC FY " + f["end"],
                accessions=[f["acc"]],
                **{k: f[k] for k in ("eps", "income", "sales", "operating") if k in f}
            )
        )
    acc = info.get("statement")
    if acc in filing_dates and info.get("income") is not None:
        events.append(
            dict(
                filed=filing_dates[acc],
                accessions=[acc],
                label="Prospectus " + info["period"],
                income=info["income"],
                sales=info.get("sales"),
                operating=info.get("op"),
            )
        )
    if t == "AGLT" and row["d"] == "2026-11-04":
        # Agility operating business, not Churchill's standalone statements.
        # https://www.sec.gov/Archives/edgar/data/2074973/000121390026109058/ea0297114-07.htm
        events.append(
            dict(
                filed="2026-10-13",
                end="2025-12-31",
                label="FY 2025 · merger proxy",
                accessions=["000121390026109058"],
                income=-138.086332,
                sales=1.781967,
                operating=-140.176010,
            )
        )
    return sorted(events, key=lambda f: (f["filed"], f.get("end", "")))


def asof(events, day):
    periods = {}
    offer = None
    for f in events:
        if f["filed"] > day:
            break
        if "end" not in f:
            offer = f
        elif 0 <= (date.fromisoformat(day) - date.fromisoformat(f["end"])).days <= 550:
            # Keep each disclosure intact. Do not splice partial revisions together.
            old = periods.get(f["end"])
            if not old or f.get("income") is not None:
                periods[f["end"]] = f
    complete = [d for d, v in periods.items() if v.get("income") is not None]
    annual = periods[max(complete or periods)] if periods else None
    if offer and (
        not annual or offer["filed"] >= annual["filed"] or annual.get("income") is None
    ):
        return offer
    return annual


def share_updates(row, info, records):
    # The research pipeline suppresses pop when the price series has split
    # adjustments or the listing has no comparable offer price.
    if (
        info.get("pop") is None
        or info.get("dual")
        or info.get("unequal")
        or info.get("unit")
        or info.get("origin") == "ADR"
    ):
        return []
    changes = []
    latest = row["d"]
    for f in sorted(records, key=lambda x: (x["filed"], x["end"])):
        if f["kind"] != "Balance" or f["form"] not in (
            "10-Q",
            "10-K",
            "20-F",
            "10-Q/A",
            "10-K/A",
            "20-F/A",
        ):
            continue
        if latest <= f["end"] <= f["filed"] and (f.get("shares") or 0) > 0:
            latest = f["end"]
            changes.append([f["filed"], f["shares"], f["acc"]])
    return changes


def build(root):
    prices = load(LAB / "prices.gz")
    financials = load(LAB / "financials.gz")
    dataset = json.loads((BASE / "data/tracker.json").read_text())
    research = json.loads((BASE / "data/research.json").read_text())["rows"]
    rows = {r["t"]: r for r in dataset["rows"] if r.get("p")}
    dates = prices["dates"]
    archive = BASE / ".research"
    filing_dates = {}
    sources = defaultdict(list)
    for ticker, doc, choices in filings(root, rows):
        for day, form, url in choices:
            acc = url.split("/")[-2]
            filing_dates[acc] = day
            path = archive / "filings" / (acc + ".gz")
            if (
                path.exists()
                or form == "424B4"
                or (
                    root
                    / "finance_models/united_states/ipos/sec_filings/documents"
                    / ticker
                    / (day + "_" + acc + ".htm")
                ).exists()
            ):
                sources[ticker].append((day, form, acc, path))
    for path in (archive / "ipo-docs").glob("*_*.htm.gz"):
        ticker, day = path.name.split(".htm.gz")[0].split("_")
        if (
            ticker not in rows
            or abs(
                (date.fromisoformat(rows[ticker]["d"]) - date.fromisoformat(day)).days
            )
            > 5
        ):
            continue
        doc = load(path.parent / (ticker + ".json.gz"))["filings"]["recent"]
        for form, stamp, number in zip(
            doc["form"], doc["filingDate"], doc["accessionNumber"]
        ):
            if stamp == day and form == "424B4":
                sources[ticker].append((day, form, number, path))
    extra, releases, vendor, add = history(root, rows, dates)
    result = {}
    for t, row in rows.items():
        key = t + "@" + row["d"]
        info = research.get(key, {})
        events = reports(row, info, financials, filing_dates)
        for day, form, number, path in sources[t]:
            if number == info.get("statement") and info.get("income") is not None:
                continue
            if not path.exists():
                continue
            facts = extract(path, row["y"])
            if facts:
                events.append(
                    dict(
                        filed=day,
                        label="Prospectus " + facts["period"] + " · " + form,
                        accessions=[number],
                        income=facts["income"],
                        sales=facts.get("sales"),
                    )
                )
        events.sort(key=lambda f: f["filed"])
        if not asof(events, row["d"]) and t not in ("FDVS", "AGLT"):
            for day, form, number, _ in sources[t]:
                if form == "424B4" and number == info.get("final"):
                    add(
                        t,
                        day,
                        "Full 424B4",
                        number,
                        root
                        / "us-ipos-html-improve/.research/prospectus_full"
                        / (number + ".txt.gz"),
                        row["y"],
                    )
                path = (
                    root
                    / "finance_models/united_states/ipos/sec_filings/documents"
                    / t
                    / (day + "_" + number + ".htm")
                )
                add(t, day, form, number, path, row["y"])
        extra[t].sort(key=lambda f: f["filed"])
        # Do not let a later release displace a newer financial year.
        recovered = []
        for event in extra[t]:
            if not recovered or event["periodYear"] >= recovered[-1]["periodYear"]:
                recovered.append(event)
        start = dates.index(row["d"])
        closes = {
            i - start: close
            for i, _, close, _ in prices["bars"].get(t, [])
            if 0 <= i - start <= 120
        }
        share_source = None
        shares = None
        known = row["d"]
        if info.get("pop") is not None and info.get("cap") and row.get("of"):
            shares = info["cap"] / row["of"]
            if info.get("secCap"):
                known = filing_dates.get(info.get("final"))
                if not known:
                    shares = None
                share_source = "SEC prospectus"
            else:
                share_source = "Ritter IPO shares"
        if key == "AGLT@2026-11-04":
            # https://www.sec.gov/Archives/edgar/data/2074973/000121390026116898/ea0311204-8k_churchill11.htm
            share_source = "SEC merger 8-K"
            shares, known = 242.089880, "2026-11-06"
        if key == "FDVS@2026-12-04":
            # https://www.sec.gov/Archives/edgar/data/2074123/000121390026125486/ea031087701ex99-1.htm
            share_source = "SEC consolidation 6-K"
            shares, known = 8.094825, "2026-12-04"
        changes = []
        previous = None
        for i, day in enumerate(dates[start : start + 121]):
            record = asof(events, day) or asof(recovered, day) or asof(vendor[t], day)
            if previous != record:
                changes.append([i, record])
                previous = record
        result[key] = dict(
            start=start,
            releases=releases[t],
            changes=changes,
            shares=shares,
            shareSource=share_source,
            shareUpdates=share_updates(
                row,
                info,
                financials.get(t, []) + cover_shares(archive, financials.get(t, [])),
            )
            if not shares
            else [],
            known=known,
            closes=[
                closes.get(i)
                for i in range(min(len(row["p"]), 121, len(dates) - start))
            ],
        )
    if not filing_dates or not any(s["changes"] for s in result.values()):
        raise ValueError(
            "Missing SEC filing index or earnings. Retaining previous archive."
        )
    out = LAB / "path-earnings.gz"
    tmp = out.with_suffix(".tmp")
    tmp.write_bytes(
        gzip.compress(
            json.dumps(
                dict(dates=dates, stocks=result), separators=(",", ":"), allow_nan=False
            ).encode(),
            mtime=0,
        )
    )
    tmp.replace(out)
    print(
        len(result),
        "paths,",
        sum(bool(r["changes"]) for r in result.values()),
        "with annual or prospectus data",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, default=BASE.parent)
    build(p.parse_args().root)
