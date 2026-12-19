"""Optional local filing and vendor archives for the IPO path builder."""
from collections import defaultdict

import gzip
import json
import re
from filing_fields import clean
from prospectuses import plain
from ipo_statements import annual_summary


def history(root, rows, dates):
    import duckdb

    sec = root / "finance_models/united_states/ipos/sec_filings"
    manifest = sec / "corporate_filing_manifest.parquet"
    events, releases = defaultdict(list), defaultdict(list)
    windows = {
        t: (
            r["d"],
            dates[min(len(dates) - 1, dates.index(r["d"]) + min(120, len(r["p"]) - 1))],
        )
        for t, r in rows.items()
    }

    def add(t, day, form, acc, path, year):
        if not path.is_file():
            return
        if path.suffix == ".gz":
            text = gzip.open(path, "rt", errors="replace").read()
        else:
            text = plain(path.read_bytes())
        if form == "6-K":
            if not re.search(
                r"(?:financial|quarterly|annual|interim) results", text, re.I
            ):
                return
            releases[t].append([day, form, acc])
        facts = annual_summary(clean(text), year)
        if facts:
            events[t].append(
                dict(
                    filed=day,
                    periodYear=year - 1,
                    label=form + " · " + facts["period"],
                    accessions=[acc],
                    income=facts["income"],
                    sales=facts["sales"],
                )
            )

    if manifest.exists():
        for t, listing, form, stamp, acc, file in duckdb.execute(
            """select ticker,ipo_date,form,filing_date,accession_number,file_path from read_parquet(?)
        where status='downloaded' and (form='6-K' or (form='8-K' and contains(items,'2.02'))) order by filing_date,accession_number""",
            [str(manifest)],
        ).fetchall():
            day = str(stamp)
            if (
                t not in windows
                or str(listing) != windows[t][0]
                or not str(listing) <= day <= windows[t][1]
            ):
                continue
            if form == "8-K":
                releases[t].append([day, form, acc])
            # Only annual statements. A release may merely reference a missing exhibit.
            add(t, day, form, acc, root / file, stamp.year)
    profiles = root / "data/ipo_refresh/profiles.parquet"
    vendor = defaultdict(list)
    if profiles.exists():
        matches = {
            (t, str(d))
            for t, d in duckdb.execute(
                "select ticker,eodhd_ipo from read_parquet(?)", [str(profiles)]
            ).fetchall()
        }
        for name in ["eodhd", "shared/fundamentals_12m"]:
            file = root / "EODHD_db_codex/data" / (name + ".duckdb")
            if not file.exists():
                continue
            with duckdb.connect(str(file), read_only=True) as db:
                for symbol, end, filed, net, sales in db.execute(
                    """select ticker,period_end,filing_date,netIncome,totalRevenue from income_statement
                where frequency='yearly' and not placeholder and currency='USD' and ends_with(ticker,'.US')
                and filing_date>=period_end and netIncome is not null order by filing_date,period_end"""
                ).fetchall():
                    t = symbol[:-3]
                    if (
                        t not in windows
                        or (t, windows[t][0]) not in matches
                        or str(filed) > windows[t][1]
                    ):
                        continue
                    vendor[t].append(
                        dict(
                            filed=str(filed),
                            end=str(end),
                            label="EODHD FY " + str(end),
                            income=float(net) / 1e6,
                            sales=float(sales) / 1e6 if sales else None,
                        )
                    )
    return events, releases, vendor, add


def cover_shares(archive, records):
    ciks = {r.get("cik") for r in records}
    if len(ciks) != 1 or not all(ciks):
        return []
    path = archive / "lab" / f"CIK{int(ciks.pop()):010}.json"
    if not path.exists():
        return []
    facts = json.load(gzip.open(path)).get("facts", {})
    entries = (
        facts.get("dei", {})
        .get("EntityCommonStockSharesOutstanding", {})
        .get("units", {})
        .get("shares", [])
    )
    counts = defaultdict(set)
    for f in entries:
        counts[f["accn"], f["end"]].add(f["val"])
    return [
        dict(
            kind="Balance",
            form=f["form"],
            acc=f["accn"],
            filed=f["filed"],
            end=f["end"],
            shares=f["val"] / 1e6,
        )
        for f in entries
        if len(counts[f["accn"], f["end"]]) == 1
    ]
