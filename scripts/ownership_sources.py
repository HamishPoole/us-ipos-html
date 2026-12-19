"""Cache stock positions and complete filing metadata, including empty restatements."""
from pathlib import Path
import json, gzip, sys, zipfile, hashlib, tempfile, shutil
from datetime import date
import pandas as pd
import duckdb

project = Path(__file__).resolve().parents[1]
cache = project / ".research"
cache.mkdir(exist_ok=True)


def refresh(root):
    sys.path.insert(0, str(root / "scripts"))
    import collect_nyc_ipo_13f as collector

    collector.USER_AGENT = (root / ".sec_user_agent").read_text().strip()
    for a in collector.discover_archives(date(2021, 7, 1), date.today()):
        if not (collector.RAW_DIR / a["name"]).exists():
            collector.download(a["url"], cache / a["name"], 1)


def identifiers(root, rows):
    targets = pd.read_parquet(
        root / "finance_models/united_states/ipos/13f/targets.parquet"
    )
    ids = {
        (x.ticker, str(x.ipo_date.date())): x.cusip
        for x in targets.itertuples()
        if x.target_status == "ready"
    }
    ritter = pd.read_excel(root / "reference/ritter/IPO-age.xlsx", dtype={"CUSIP": str})
    for _, a in (
        ritter[ritter["offer date"] >= 20210801].dropna(subset=["CUSIP"]).iterrows()
    ):
        t = a.Ticker
        if (
            t in rows
            and -1
            <= (pd.Timestamp(rows[t]["d"]) - pd.Timestamp(str(a["offer date"]))).days
            <= 5
        ):
            ids.setdefault((t, rows[t]["d"]), a.CUSIP.zfill(9))
    base = root / "EODHD_db_codex/data"
    quarters = {}
    symbols = [t + ".US" for t in rows]
    with duckdb.connect(
        str(base / "shared/fundamentals_12m.duckdb"), read_only=True
    ) as db:
        files = db.execute(
            """select ticker,path from api_request join raw_payload using(hash)
        where endpoint='fundamentals' and status=200 and ticker in (select unnest(?))
        qualify row_number() over(partition by ticker order by fetched desc)=1""",
            [symbols],
        ).fetchall()
    for symbol, path in files:
        t = symbol[:-3]
        doc = json.load(gzip.open(base / "12m" / path))
        g = doc.get("General") or {}
        if (
            not g.get("IPODate")
            or abs((pd.Timestamp(g["IPODate"]) - pd.Timestamp(rows[t]["d"])).days) > 7
        ):
            continue
        isin = g.get("ISIN") or ""
        code = g.get("CUSIP") or (isin[2:11] if isin[:2] in ("US", "CA") else "")
        if len(code) == 9:
            ids.setdefault((t, rows[t]["d"]), code)
        for entry in (
            (doc.get("outstandingShares") or {}).get("quarterly") or {}
        ).values():
            if entry.get("shares"):
                quarters[t, entry["dateFormatted"]] = round(float(entry["shares"]))
    # Exact calendar endpoints only. Frames may also contain nearby fiscal dates.
    by_cik = {}
    for file in (
        root / "finance_models/united_states/ipos/sec_filings/submissions"
    ).glob("CIK*.json"):
        doc = json.loads(file.read_text())
        matches = set(doc.get("tickers", [])) & rows.keys()
        if len(matches) == 1:
            by_cik[int(doc["cik"])] = matches.pop()
    sec = set()
    for file in cache.glob("CY*I.json"):
        for fact in json.loads(file.read_text())["data"]:
            t = by_cik.get(fact["cik"])
            if t and fact["val"] > 0 and fact["end"] >= rows[t]["d"]:
                quarters[t, fact["end"]] = fact["val"]
                sec.add((t, fact["end"]))
    # Reviewed issuer and share class matches in SEC information tables.
    # Null marks a duplicate listing alias (PFHC later traded as ACDC).
    reviewed = json.loads((project / "data/ownership-identifiers.json").read_text())
    for key, (cusip, archive) in reviewed.items():
        t, day = key.split("@")
        ids[t, day] = cusip
    mapping = {}
    for t, r in rows.items():
        code = ids.get((t, r["d"]))
        if code and len(code) == 9:
            mapping.setdefault(code, []).append(t)
    return {c: ts[0] for c, ts in mapping.items() if len(ts) == 1}, quarters, sec


def extract(root, ids):
    digest = hashlib.sha256(" ".join(sorted(ids)).encode()).hexdigest()[:16]
    folder = cache / digest
    folder.mkdir(exist_ok=True)
    raw = root / "finance_models/united_states/ipos/13f/raw"
    files = {p.name: p for d in [raw, cache] for p in d.glob("*form13f.zip")}
    holdings = []
    metadata = []
    for name, path in sorted(files.items()):
        out = folder / (name + ".parquet")
        with zipfile.ZipFile(path) as z:
            members = {Path(f).stem.upper(): f for f in z.namelist()}

            def table(member, cols):
                with z.open(members[member]) as f:
                    return pd.read_csv(
                        f,
                        sep="\t",
                        usecols=cols.split(),
                        dtype=str,
                        encoding_errors="replace",
                        quoting=3,
                        keep_default_na=False,
                    )

            meta = table(
                "SUBMISSION",
                "ACCESSION_NUMBER FILING_DATE CIK PERIODOFREPORT SUBMISSIONTYPE",
            )
            for frame in (
                table("COVERPAGE", "ACCESSION_NUMBER AMENDMENTTYPE FILINGMANAGER_NAME"),
                table("SUMMARYPAGE", "ACCESSION_NUMBER TABLEVALUETOTAL"),
            ):
                meta = meta.merge(frame, on="ACCESSION_NUMBER", how="left")
            metadata.append(meta[meta.SUBMISSIONTYPE.str.startswith("13F-HR")])
            if not out.exists():
                print("Reading", name, flush=True)
                with tempfile.TemporaryDirectory(dir=folder) as tmp:
                    src = Path(tmp) / "table.tsv"
                    with z.open(members["INFOTABLE"]) as f, src.open("wb") as target:
                        shutil.copyfileobj(f, target, 2**20)
                    with duckdb.connect() as db:
                        codes = pd.DataFrame({"CUSIP": list(ids)})
                        db.register("codes", codes)
                        df = db.execute(
                            """select ACCESSION_NUMBER,CUSIP,sum(SSHPRNAMT::bigint)::bigint as shares,
                        sum(VALUE::bigint)::bigint as dollars from read_csv(?,delim='\t',quote='',header=true,all_varchar=true,strict_mode=false)
                        join codes using(CUSIP) where PUTCALL is null and SSHPRNAMTTYPE='SH' group by all""",
                            [str(src)],
                        ).df()
                    df.to_parquet(Path(tmp) / "result")
                    (Path(tmp) / "result").replace(out)
        holdings.append(pd.read_parquet(out))
    meta = pd.concat(metadata).drop_duplicates("ACCESSION_NUMBER")
    meta.columns = meta.columns.str.lower()
    meta = meta.rename(
        columns={
            "accession_number": "acc",
            "filing_date": "filed",
            "periodofreport": "period",
            "filingmanager_name": "name",
            "tablevaluetotal": "total",
        }
    )
    for key in ["filed", "period"]:
        meta[key] = pd.to_datetime(meta[key], format="%d-%b-%Y")
    meta["total"] = pd.to_numeric(meta.total, errors="coerce")
    h = pd.concat(holdings).rename(columns={"ACCESSION_NUMBER": "acc"})
    h["ticker"] = h.CUSIP.map(ids)
    return meta, h


if __name__ == "__main__":
    root = Path(sys.argv[1]).resolve()
    if "--download" in sys.argv:
        refresh(root)
    rows = {
        r["t"]: r
        for r in json.loads((project / "data/tracker.json").read_text())["rows"]
    }
    ids, shares, _ = identifiers(root, rows)
    print(len(ids), len(shares), flush=True)
    meta, h = extract(root, ids)
    print(meta.shape, h.shape)
