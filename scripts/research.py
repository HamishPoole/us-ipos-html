"""Build compact, listing-keyed research inputs from local and public archives."""

from collections import Counter
from pathlib import Path
import gzip
import json
import re
import pandas as pd
import numpy as np
import duckdb

from prospectuses import filings, plain
from filing_fields import clean, financials, preliminary, terms

PROJECT = Path(__file__).resolve().parents[1]
CACHE = PROJECT / ".research"
# Listing-specific evidence can include confirmed auctions and de-SPACs.
OVERRIDES = json.loads((PROJECT / "data/listing-evidence.json").read_text())


def source_inputs():
    if any(
        not (CACHE / name).exists()
        for name in ("rank.xls", "monthly.xlsx", "sp.csv", "cpi.csv")
    ):
        raise SystemExit(
            "Run make sources to cache the public series and IPO filing covers before refreshing."
        )
    ranks = pd.read_excel(CACHE / "rank.xls", index_col=0).dropna(how="all")
    ranks = ranks[~ranks.index.duplicated()].to_dict(orient="index")
    history = pd.read_excel(CACHE / "monthly.xlsx", header=None).iloc[:, :6]
    months = {}
    for i, (month, year, first, gross, net, heat) in history.iterrows():
        if i < 240 or pd.isna(net) or pd.isna(year):
            continue
        if month != i % 12 + 1 or year != (1960 + i // 12) % 100:
            raise ValueError(f"Unexpected Ritter monthly date in row {i + 1}")
        key = f"{1960 + i // 12}-{i % 12 + 1:02}"
        months[key] = [
            int(net),
            float(heat)
            if pd.notna(heat) and str(heat).replace(".", "").isdigit()
            else None,
            float(first)
            if isinstance(first, (int, float)) and pd.notna(first)
            else None,
        ]
    prices = pd.read_csv(CACHE / "sp.csv", index_col=0).iloc[:, 0].dropna().to_dict()
    cpi = pd.read_csv(CACHE / "cpi.csv", index_col=0).iloc[:, 0].dropna()
    return ranks, months, prices, {k[:7]: v for k, v in cpi.items()}


def extract_sec(root, rows, ranks):
    results = {}
    for ticker, doc, choices in filings(root, rows):
        row = rows[ticker]
        result = {}
        state = doc.get("stateOfIncorporationDescription") or ""
        if any(form == "F-1/A" for _, form, _ in choices):
            result["origin"] = "Foreign"
        elif (
            state
            and len(doc.get("stateOfIncorporation") or "") == 2
            and doc["stateOfIncorporation"]
            in "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split()
        ):
            result["origin"] = "US"
        for day, form, url in choices:
            accession = url.split("/")[-2]
            path = CACHE / "filings" / (accession + ".gz")
            if path.exists():
                text = clean(gzip.open(path).read().decode())
            else:
                folder = "corporate_documents" if form == "424B4" else "documents"
                local = (
                    root
                    / "finance_models/united_states/ipos/sec_filings"
                    / folder
                    / ticker
                    / f"{day}_{accession}.htm"
                )
                if not local.exists():
                    continue
                with local.open("rb") as f:
                    text = clean(plain(f.read(524288)))
            if "initial public offering" not in text[:15000].lower():
                continue
            if form == "424B4":
                if re.search(
                    r"this prospectus relates to the resale", text[:900], re.I
                ):
                    continue
                if "final" in result:
                    continue
                result.update(terms(text, row["of"], ranks, row["y"]))
                result["final"] = accession
            elif "low" not in result:
                info = preliminary(text)
                if info:
                    result.update(info)
                    result["pre"] = accession
            if "sales" not in result or form == "424B4":
                stats = financials(text, row["y"])
                if stats:
                    result.update(stats)
                    result["statement"] = accession
        results[ticker] = result
    return results


def build(root, stage, listings, chosen, days, cutoff):
    ranks, months, market, cpi = source_inputs()
    matches = pd.read_excel(
        root / "reference/ritter/IPO-age.xlsx", keep_default_na=False
    )
    matches = matches[matches["offer date"] >= 20210801]
    by_ticker = {t: g for t, g in matches.groupby("Ticker")}
    rows = {
        r.ticker: dict(t=r.ticker, d=str(r.ipo.date()), y=r.ipo.year, of=r.offer)
        for r in listings.itertuples()
    }
    sec = extract_sec(root, rows, ranks)
    histories = {t: g.set_index("date").close for t, g in chosen.groupby("ticker")}
    dates = sorted((root / "data/ipo_refresh").glob("????-??-??/*.parquet"))
    split_events = {}
    if dates:
        for ticker, day in duckdb.execute(
            """
            select ticker, max(date) from read_parquet(?,union_by_name=true)
            where "Stock Splits">0 and date<=? group by ticker
        """,
            [[str(p) for p in dates], cutoff],
        ).fetchall():
            split_events[ticker] = pd.Timestamp(day)
    output = {}
    for r in listings.itertuples():
        t = r.ticker
        day = str(r.ipo.date())
        data = sec.get(t, {})
        data.update(OVERRIDES.get(t + "@" + day, {}))
        method = data.setdefault(
            "method", "Traditional" if data.get("final") else "Unknown"
        )
        no_offer = method in ("Direct", "De-SPAC")
        if no_offer:
            for field in ("proposed", "low", "high", "sold", "fee", "lead", "rank"):
                data.pop(field, None)
        if t in by_ticker:
            group = by_ticker[t]
            dates = pd.to_datetime(group["offer date"].astype(str), format="%Y%m%d")
            match = group[(r.ipo - dates).dt.days.between(-1, 5)]
            if len(match) == 1:
                _, name, _, _, adr, vc, dual, shares, _, perm, founding = match.iloc[
                    0, :11
                ]
                data["matched"] = True
                data["crsp"] = str(perm).isdigit() and int(perm) > 0
                if adr == 2:
                    data["origin"] = "ADR"
                if adr in (3, 4, 5, 6, 7):
                    data["fund"] = True
                if vc in (0, 1, 2):
                    data["vc"] = int(vc)
                if dual in (0, 1):
                    data["dual"] = int(dual)
                if str(founding).isdigit() and 1700 <= int(founding) <= r.ipo.year:
                    data["founded"] = int(founding)
                if shares > 0 and adr != 2 and not no_offer and pd.notna(r.offer):
                    data["cap"] = round(shares * r.offer / 1e6, 3)
        outstanding = data.pop("outstanding", None)
        if (
            outstanding
            and outstanding >= data.get("sold", 0)
            and "cap" not in data
            and data.get("dual") == 0
            and not data.get("unequal")
            and data.get("origin") != "ADR"
            and not data.get("unit")
            and not no_offer
            and pd.notna(r.offer)
        ):
            data["cap"] = round(outstanding * r.offer / 1e6, 3)
            data["secCap"] = True
        month = day[:7]
        if month in cpi:
            data["inflation"] = round(cpi["2024-12"] / cpi[month], 5)
        if t in histories and r.usable:
            close = histories[t].loc[r.ipo : cutoff].sort_index()
            split = pd.to_datetime(r.last_split, errors="coerce")
            data["close"] = round(r.day1, 6)
            data["open"] = round(r.open1, 6) if pd.notna(r.open1) else None
            if (
                pd.notna(r.offer)
                and r.offer > 0
                and not no_offer
                and not split > r.ipo
                and not split_events.get(t, r.ipo) > r.ipo
                and 0.25 < r.day1 / r.offer < 6
            ):
                data["pop"] = round(r.day1 / r.offer - 1, 6)
                recovery = close[close >= r.offer]
                if len(recovery):
                    data["recovery"] = int(
                        days.searchsorted(recovery.index[0]) - days.searchsorted(r.ipo)
                    )
            bench = []
            drawdowns = []
            volatility = []
            path = close / close.cummax() - 1
            # Missing sessions break the return chain. Do not treat a multi-day
            # price move as a one-day return.
            log_returns = np.log(
                close.reindex(days[(days >= r.ipo) & (days <= cutoff)])
            ).diff()
            for n in [1, 3, 6, 12, 36, 60]:
                target = days[
                    days.searchsorted(r.ipo + pd.DateOffset(months=n), "right") - 1
                ]
                end = str(target.date())
                valid = target <= cutoff and target in close.index
                sample = log_returns.loc[:target].dropna() if valid else []
                volatility.append(
                    round(float(sample.std() * np.sqrt(252)), 4)
                    if len(sample) >= 10
                    else None
                )
                if valid and n == 60:
                    data["r60"] = round(float(close[target] / r.day1 - 1), 6)
                bench.append(
                    round(market[end] / market[day] - 1, 6)
                    if valid and day in market and end in market
                    else None
                )
                drawdowns.append(
                    round(float(path.loc[:target].min()), 5) if valid else None
                )
            data.update(bench=bench, dd=drawdowns, vol=volatility)
        output[t + "@" + day] = data
    result = {"monthly": months, "rows": output, "cutoff": str(cutoff.date())}
    (stage / "research.json").write_text(
        json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n"
    )
    print(Counter(k for item in output.values() for k in item))
