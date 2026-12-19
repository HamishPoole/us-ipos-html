"""Build point-in-time quarterly observations and on-demand position files."""
from collections import defaultdict
import gzip, json, math, re
import duckdb
import pandas as pd
from ownership_sources import identifiers, extract, cache


def positions(meta, h, cutoff, *, include_late=False):
    # Replace whole filings before matching securities. An omitted line in a
    # restatement removes the old position. Additive filings append new lines.
    meta = meta[
        (meta.period >= pd.Timestamp("2021-09-30")) & meta.period.dt.is_quarter_end
    ].copy()
    meta["asof"] = meta.period + pd.offsets.MonthEnd(2)
    meta = meta[
        (meta.filed <= (cutoff if include_late else meta["asof"]))
        & (meta.filed > meta.period)
        & (meta["asof"] <= cutoff)
    ]
    meta = meta.sort_values(["filed", "acc"])
    keys = ["period", "cik"]
    additive = meta.amendmenttype.eq("NEW HOLDINGS")
    version = (~additive).groupby([meta.period, meta.cik]).cumsum()
    meta = meta[
        (version > 0)
        & (version == version.groupby([meta.period, meta.cik]).transform("max"))
    ].copy()
    meta["scale"] = meta.filed.lt("2023-01-03").map({True: 1000, False: 1})
    meta["total"] *= meta.scale
    meta["portfolio"] = meta.groupby(keys).total.transform("sum")
    meta["known"] = meta.groupby(keys).filed.transform("max")
    data = h.merge(meta, on="acc", validate="many_to_one")
    data["usd"] = data.dollars * data.scale
    data = data.groupby(keys + ["ticker"], as_index=False).agg(
        shares=("shares", "sum"),
        usd=("usd", "sum"),
        portfolio=("portfolio", "first"),
        name=("name", "last"),
        known=("known", "max"),
    )
    return data[data.shares > 0], meta


def lockup(row, e):
    path = cache / "filings" / (e.get("final", "") + ".gz")
    if not path.exists():
        return
    text = gzip.open(path).read().decode()
    match = re.search(
        r"lock[ -]up agreements? (?:with (?:the underwriters|the Company) )?for a period of (?:\(i\) )?(90|180) days (?:after|from) the date of this prospectus",
        text,
        re.I,
    )
    if not match:
        return
    dates = set(
        pd.Timestamp(d)
        for d in re.findall(r"[A-Z][a-z]+ \d{1,2}, 20\d\d", text[:10000])
        if d.split()[0]
        in "January February March April May June July August September October November December".split()
    )
    dates = [d for d in dates if 0 <= (pd.Timestamp(row["d"]) - d).days <= 4]
    if len(dates) == 1:
        return dates[0] + pd.Timedelta(days=int(match[1]))


def short(x):
    return round(float(x), 6) if x is not None and math.isfinite(x) else None


def write(path, data):
    raw = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
    path.with_suffix(".gz").write_bytes(gzip.compress(raw, compresslevel=6, mtime=0))


def build(root, stage, chosen, days, cutoff):
    research = json.loads((stage / "research.json").read_text())
    evidence = {k.split("@")[0]: v for k, v in research["rows"].items()}
    # Include newly observed listings during the same archive refresh.
    rows = {k.split("@")[0]: {"d": k.split("@")[1]} for k in research["rows"]}
    ids, denoms, sec = identifiers(root, rows)
    raw, lines = extract(root, ids)
    data, meta = positions(raw, lines, cutoff)
    data = data[
        data.period
        >= pd.to_datetime(data.ticker.map({t: r["d"] for t, r in rows.items()}))
    ]
    prices = {
        t: g.set_index("date").close.sort_index()
        for t, g in chosen.groupby("ticker")
        if t != "ACDC"
    }
    sp = (
        pd.read_csv(cache / "sp.csv", index_col=0, parse_dates=True).iloc[:, 0].dropna()
    )
    events = defaultdict(dict)
    files = [
        str(f) for f in sorted((root / "data/ipo_refresh").glob("????-??-??/*.parquet"))
    ]
    if files:
        for t, d, x in duckdb.execute(
            'select ticker,date,"Stock Splits" from read_parquet(?,union_by_name=true) where "Stock Splits">0',
            [files],
        ).fetchall():
            events[t][pd.Timestamp(d)] = x
    for r in pd.read_parquet(root / "data/ipo_refresh/profiles.parquet").itertuples():
        if pd.notna(pd.to_datetime(r.last_split, errors="coerce")):
            parts = re.split("[:/]", str(r.split_factor))
            ratio = (
                float(parts[0]) / float(parts[1])
                if len(parts) == 2 and float(parts[1])
                else None
            )
            events[r.ticker].setdefault(pd.Timestamp(r.last_split), ratio)
    lockups = {}
    for t, r in rows.items():
        date = lockup(r, evidence[t])
        if date is None:
            continue
        i = days.searchsorted(date)
        close = prices.get(t, {})

        def change(a, b):
            return (
                short(close[days[b]] / close[days[a]] - 1)
                if days[a] in close and days[b] in close
                else None
            )

        lockups[t] = [
            str(date.date()),
            change(i - 21, i - 1),
            change(i - 1, i + 19),
            evidence[t]["final"],
        ]
    destination = stage / "ownership"
    destination.mkdir()
    snapshots = []
    previous = {}
    manager_events = []
    windows = []
    window_ids = {}

    def filing_window(ticker, quarter, disclosure):
        key = (ticker, quarter, disclosure)
        if key not in window_ids:
            start = days[days.searchsorted(disclosure, "right")]
            end = days[days.searchsorted(start + pd.DateOffset(months=6), "right") - 1]
            close = prices.get(ticker, {})
            ret = excess = None
            if end <= cutoff and start in close and end in close:
                ret = short(close[end] / close[start] - 1)
                if start in sp and end in sp:
                    excess = short(ret - (sp[end] / sp[start] - 1))
            window_ids[key] = len(windows)
            windows.append(
                [
                    ticker,
                    quarter,
                    str(disclosure.date()),
                    str(start.date()),
                    str(end.date()),
                    ret,
                    excess,
                ]
            )
        return window_ids[key]

    pending = []
    track = defaultdict(list)
    managers = {}
    for period, group in data.groupby("period"):
        asof = period + pd.offsets.MonthEnd(2)
        start = days[days.searchsorted(asof, "right")]
        end = days[days.searchsorted(start + pd.DateOffset(months=6), "right") - 1]
        quarter = str(period.date())
        for maturity, scores in pending:
            if maturity <= asof:
                for cik, won in scores:
                    track[cik].append(won)
        pending = [p for p in pending if p[0] > asof]
        scores = []
        current = {}
        observations = []
        detail = {}
        filing_dates = meta.loc[meta.period == period].set_index("cik").known.to_dict()
        known = set(filing_dates)
        for t, block in group.groupby("ticker"):
            ipo = pd.Timestamp(rows[t]["d"])
            old = previous.get(t)
            if old and old["period"] + pd.offsets.QuarterEnd() != period:
                old = None
            factors = [
                x
                for d, x in events[t].items()
                if period - pd.offsets.QuarterEnd() < d <= period
            ]
            factor = math.prod(factors) if all(factors) else None
            holders = {a.cik: a for a in block.itertuples()}
            oldholders = old["holders"] if old else {}
            amounts = sorted((a.shares for a in holders.values()), reverse=True)
            total = sum(amounts)
            hhi = sum((s / total) ** 2 for s in amounts)
            outstanding = denoms.get((t, quarter))
            # Published share counts can be restated on a post-split basis.
            # Omit ambiguous denominators when a split followed the report date.
            if (
                evidence[t].get("origin") == "ADR"
                or t in {"AHI", "NA", "BNOX", "MYNA", "SGLD"}
                or any(period < d <= cutoff for d in events[t])
            ):
                outstanding = None
            own = total / outstanding if outstanding and outstanding > 0 else None
            close = prices.get(t, {})
            ret = dd = excess = None
            if start in close and end in close and end <= cutoff:
                path = close.loc[start:end]
                ret = short(close[end] / close[start] - 1)
                dd = short((path / path.cummax() - 1).min())
                if start in sp and end in sp:
                    excess = short(ret - (sp[end] / sp[start] - 1))
            first = ipo + pd.offsets.QuarterEnd(0) == period
            new = holders.keys() - oldholders.keys()
            exits = (oldholders.keys() - holders.keys()) & known
            retained = holders.keys() & oldholders.keys()
            demand = total / (old["total"] * factor) - 1 if old and factor else None
            streak = (
                (old["streak"] or 0) + 1
                if demand and demand > 0
                else 0
                if demand is not None
                else None
            )
            history = [
                sum(track[c]) / len(track[c])
                for c in holders
                if len(track.get(c, ())) >= 5
            ]
            tenures = {}
            positions_list = []
            for c in sorted(holders.keys() | exits):
                a = holders.get(c)
                before = oldholders.get(c)
                if a:
                    managers[c] = a.name
                    tenures[c] = old["tenures"][c] + 1 if before else 1
                status = (
                    "Exit"
                    if not a
                    else "Held"
                    if before
                    else "Initial"
                    if first
                    else "New"
                    if old
                    else "Observed"
                )
                if a and status in ("Initial", "New") and ret is not None:
                    scores.append((c, ret > 0))
                if status in ("Initial", "New", "Exit"):
                    manager_events.append(
                        [c, filing_window(t, quarter, filing_dates[c]), status]
                    )
                positions_list.append(
                    [
                        c,
                        status,
                        a.shares if a else 0,
                        short(before.shares * factor) if before and factor else None,
                        int(a.usd) if a else 0,
                        short(a.usd / a.portfolio) if a and a.portfolio > 0 else None,
                        str(filing_dates[c].date()),
                        tenures.get(c, 0),
                    ]
                )
            detail[t] = sorted(positions_list, key=lambda a: (-a[2], a[0]))
            current[t] = dict(
                period=period,
                holders=holders,
                tenures=tenures,
                total=total,
                largest=amounts[0] / total,
                own=own,
                streak=streak,
            )
            observations.append(
                dict(
                    t=t,
                    n=len(holders),
                    shares=total,
                    source=("SEC" if (t, quarter) in sec else "EODHD") if own else None,
                    outstanding=int(outstanding) if own else None,
                    own=short(own),
                    delta=short(own - old["own"])
                    if old and own and old["own"]
                    else None,
                    growth=short(len(holders) / len(oldholders) - 1) if old else None,
                    new=len(new) if old else None,
                    exits=len(exits) if old else None,
                    retention=short(len(retained) / (len(retained) + len(exits)))
                    if old and (retained or exits)
                    else None,
                    demand=short(demand),
                    streak=streak,
                    top=short(sum(amounts[:5]) / total),
                    hhi=short(hhi),
                    effective=short(1 / hhi),
                    largest=short(amounts[0] / total),
                    change=short(amounts[0] / total - old["largest"]) if old else None,
                    leader=detail[t][0][0],
                    tenure=short(sum(tenures.values()) / len(holders)),
                    first=first,
                    age=(period - ipo).days,
                    skill=short(sum(history) / len(history)) if history else None,
                    consensus=sum(v > 0.5 for v in history) if history else None,
                    ret=ret,
                    dd=dd,
                    excess=excess,
                )
            )
        pending.append((end, scores))
        previous = current
        snapshots.append(
            dict(
                date=quarter,
                asof=str(asof.date()),
                start=str(start.date()),
                end=str(end.date()),
                rows=observations,
            )
        )
        write(destination / (quarter + ".json"), detail)
    write(
        destination / "latest.json",
        dict(
            periods=snapshots[-1:],
            ids=sorted(ids.values()),
            cutoff=research["cutoff"],
            counts={p["date"]: len(p["rows"]) for p in snapshots},
            covered=data.ticker.nunique(),
        ),
    )
    write(destination / "managers.json", managers)
    write(destination / "events.json", sorted(manager_events))
    write(destination / "windows.json", windows)
    write(
        destination / "history.json",
        dict(
            periods=snapshots,
            lockups=lockups,
            ids=sorted(ids.values()),
            cutoff=research["cutoff"],
        ),
    )
    print(
        len(ids),
        "identifiers",
        len(managers),
        "managers",
        len(snapshots),
        "periods",
        len(lockups),
        "lockups",
    )
