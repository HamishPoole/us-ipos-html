"""Build a local fundamentals snapshot for the screen builder."""
import argparse, gzip, json, math, time
from pathlib import Path
from datetime import date
import duckdb, requests

base = Path(__file__).resolve().parents[1]
cache = base / ".research/screener"
cache.mkdir(exist_ok=True, parents=True)


def fetch(root):
    directory = cache / "tickers.json"
    res = requests.get(
        "https://www.sec.gov/files/company_tickers_exchange.json",
        headers={"User-Agent": (root / ".sec_user_agent").read_text().strip()},
        timeout=30,
    )
    res.raise_for_status()
    if res.json()["data"]:
        directory.write_bytes(res.content)
    for year in range(date.today().year - 12, date.today().year + 1):
        target = cache / f"eps{year}.json"
        if target.exists() and year < date.today().year - 1:
            continue
        time.sleep(0.4)
        res = requests.get(
            f"https://data.sec.gov/api/xbrl/frames/us-gaap/EarningsPerShareDiluted/USD-per-shares/CY{year}.json",
            headers={"User-Agent": (root / ".sec_user_agent").read_text().strip()},
            timeout=30,
        )
        res.raise_for_status()
        rows = res.json()["data"]
        print(year, len(rows), flush=True)
        if rows:
            tmp = target.with_suffix(".tmp")
            tmp.write_bytes(res.content)
            tmp.replace(target)


def ratio(x, y):
    return x / y if x is not None and y and y > 0 else None


def num(x):
    try:
        n = float(x)
        if math.isfinite(n):
            return n
    except (TypeError, ValueError):
        pass


def historic(earnings, prices, asof):
    seq = sorted(((d, n) for d, n in earnings.items() if d <= asof), reverse=True)[:11]
    result = {}
    if not seq or (asof - seq[0][0]).days > 550:
        return result
    result["fy"] = str(seq[0][0])
    for i in range(1, len(seq)):
        if not 330 <= (seq[i - 1][0] - seq[i][0]).days <= 400:
            seq = seq[:i]
            break
    if len(seq) == 11:
        result["growth"] = ratio(seq[0][1], seq[-1][1])
        result["drops"] = sum(
            old - new >= 0.05 * abs(old) and old > new
            for (_, new), (_, old) in zip(seq, seq[1:])
        )
    if len(seq) >= 6 and prices:
        averages = []
        for (end, eps), (start, _) in zip(seq[:5], seq[1:6]):
            values = [p for d, p in prices.items() if start < d <= end]
            if len(values) < 200 or eps <= 0:
                break
            averages.append(sum(values) / len(values) / eps)
        if len(averages) == 5:
            result["peak"] = max(averages)
    return result


def histories(root, db):
    directory = cache / "tickers.json"
    if not directory.exists():
        directory = (
            base / ".research/buybacks/www.sec.gov-files-company_tickers_exchange.json"
        )
    ids = {
        c: t + ".US"
        for c, _, t, m in json.loads(directory.read_bytes())["data"]
        if m in ("Nasdaq", "NYSE")
    }
    eps = {}
    for f in sorted(cache.glob("eps*.json")):
        for row in json.loads(f.read_bytes())["data"]:
            if row["cik"] in ids:
                eps.setdefault(ids[row["cik"]], {})[
                    date.fromisoformat(row["end"])
                ] = row["val"]
    prices = {}
    for t, d, p in db.execute(
        "select ticker,cast(date as date),close from read_parquet(?) where currency='USD' and close>0",
        [str(root / "data/valuation/prices/daily.parquet")],
    ).fetchall():
        prices.setdefault(t + ".US", {})[d] = p
    bars = root / "data/ibkr_hourly/bars"
    full = root / "EODHD_db_codex/data/raw/fundamentals"
    for f in (bars / "2021").glob("*.parquet"):
        t = f.stem
        if t.endswith(".AU"):
            file = next((full / t).glob("*.json.gz"), None)
            if not file:
                continue
            doc = json.load(gzip.open(file))
            if (doc.get("General") or {}).get("CurrencyCode") != "AUD":
                continue
            annual = (doc.get("Earnings") or {}).get("Annual") or {}
            eps[t] = {
                date.fromisoformat(d): num(e.get("epsActual"))
                for d, e in annual.items()
                if num(e.get("epsActual")) is not None
            }
        if len(eps.get(t, {})) < 6:
            continue
        prices[t] = {
            d: p
            for d, p in db.execute(
                "select session_date,arg_max(close,bar_start) from read_parquet(?) where close>0 group by 1",
                [str(bars / "*" / f.name)],
            ).fetchall()
        }
    return eps, prices


def build(root):
    with duckdb.connect(
        str(root / "EODHD_db_codex/data/shared/fundamentals_12m.duckdb"), read_only=True
    ) as db:
        eps, prices = histories(root, db)
        items = db.execute(
            """with b as (select * from balance_sheet where not placeholder
    qualify row_number() over(partition by security_id order by period_end desc,currency nulls last,frequency)=1)
    select l.exchange_name,l.ticker,c.details->>'Name',c.details->>'Sector',m.day,m.details,b.period_end,b.currency,
    b.totalStockholderEquity,b.goodWill,b.intangibleAssets,b.preferredStockTotalEquity,b.shortLongTermDebtTotal,
    b.totalCurrentAssets,b.totalCurrentLiabilities,b.totalLiab
    from listing_coverage l join security using(ticker)
    left join company_profile_current c using(security_id)
    left join market_snapshot m using(security_id)
    left join b using(security_id)
    where not l.delisted and l.kind='Common Stock' and l.exchange_name in ('ASX','NYSE','NASDAQ') order by l.ticker"""
        ).fetchall()
        rows = []
        for market, t, name, sector, day, details, end, currency, *fields in items:
            eq, gw, ia, pref, debt, ca, cl, liab = map(num, fields)
            h = json.loads(details or "{}").get("Highlights") or {}
            val = lambda k: num(h.get(k))
            pct = lambda k: None if val(k) is None else 100 * val(k)
            pe = val("PERatio")
            if not pe or pe <= 0:
                pe = None
            cap = val("MarketCapitalization")
            if not cap or cap <= 0:
                cap = None
            local = currency == ("AUD" if market == "ASX" else "USD")
            book = eq - (gw or 0) - (ia or 0) - (pref or 0) if eq is not None else None
            ncav = (
                ca - liab - (pref or 0) if ca is not None and liab is not None else None
            )
            hist = historic(eps.get(t, {}), prices.get(t), day) if day else {}
            row = dict(
                ticker=t.rsplit(".", 1)[0],
                name=name or t,
                sector=sector or "Unclassified",
                market=market,
                day=str(day or ""),
                balance=str(end or ""),
                pe=pe,
                ey=ratio(100, pe),
                div=pct("DividendYield"),
                eps=val("DilutedEpsTTM"),
                relative=ratio(pe, hist.get("peak")),
                ptb=ratio(cap, book) if local else None,
                pnc=ratio(cap, ncav) if local else None,
                dtb=ratio(debt, book),
                dnc=ratio(debt, ncav),
                current=ratio(ca, cl),
                roe=pct("ReturnOnEquityTTM"),
                margin=pct("ProfitMargin"),
                sales=pct("QuarterlyRevenueGrowthYOY"),
                cap=ratio(cap, 1e6),
                **hist,
            )
            rows.append({k: v for k, v in row.items() if v is not None})
        print(
            len(rows),
            {
                k: sum(k in r for r in rows)
                for k in ("pe", "ptb", "pnc", "dtb", "growth", "relative", "current")
            },
        )
        if not rows or not any("growth" in r for r in rows):
            raise ValueError("Incomplete snapshot")
        out = base / "public/lab/screener.gz"
        tmp = out.with_suffix(".tmp")
        tmp.write_bytes(
            gzip.compress(
                json.dumps(rows, allow_nan=False, separators=(",", ":")).encode(),
                mtime=0,
            )
        )
        tmp.replace(out)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, default=base.parent)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    if args.fetch:
        fetch(args.root)
    build(args.root)
