"""Refresh local analyst observations. No email or remote publication."""
from pathlib import Path
from datetime import datetime, timedelta, timezone
import argparse, json, time, logging
import duckdb

base = Path(__file__).resolve().parents[1]
cache = base / ".research" / "analysts"
cache.mkdir(parents=True, exist_ok=True)


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")))
    tmp.replace(path)


def listings(root):
    db = root / "EODHD_db_codex/data/shared/fundamentals_12m.duckdb"
    with duckdb.connect(str(db), read_only=True) as c:
        rows = c.execute(
            """select exchange_name,ticker,c.details->>'Name',c.details->>'Sector',
        try_cast(m.details->'Highlights'->>'MarketCapitalization' as double)
        from listing_coverage l join security using(ticker)
        left join company_profile_current c using(security_id)
        left join market_snapshot m using(security_id)
        where not l.delisted and l.kind='Common Stock' and l.exchange_name in ('ASX','NYSE','NASDAQ')
        order by 5 desc nulls last,2"""
        ).fetchall()
        result = {}
        for market, ticker, name, sector, cap in rows:
            key = market + ":" + ticker.rsplit(".", 1)[0]
            result.setdefault(
                key, [name or key.split(":")[1], sector or "Unclassified"]
            )
        if not result:
            raise ValueError("No listings")
        save(cache / "listings.json", result)
        return result


def plan(names, attempts, today, limit):
    eligible = [key for key in names if not key.startswith("ASX:") and "/" not in key]
    # Reserve a daily slot for the largest names. Rotate the rest, including
    # unsuccessful lookups, to avoid permanently starving smaller stocks.
    cap = min(100, limit // 3)
    ranked = eligible[:cap] + sorted(
        eligible[cap:], key=lambda key: attempts.get(key, "")
    )
    return [key for key in ranked if attempts.get(key) != today][:limit]


def download(names, limit):
    import yfinance as yf

    yf.set_tz_cache_location(str(cache / "yf"))
    logging.getLogger("yfinance").setLevel(logging.CRITICAL)
    folder = cache / "us"
    folder.mkdir(exist_ok=True)
    today = datetime.now(timezone.utc).date()
    state = cache / "us-attempts.json"
    attempts = json.loads(state.read_text()) if state.exists() else {}
    for file in folder.glob("*.json"):
        item = json.loads(file.read_text())
        attempts[item["key"]] = max(attempts.get(item["key"], ""), item["checked"])
    count = failed = success = empty = 0
    stopped = None
    for key in plan(names, attempts, str(today), limit):
        _, symbol = key.split(":", 1)
        f = folder / (symbol + ".json")
        count += 1
        attempts[key] = str(today)
        try:
            data = yf.Ticker(symbol.replace(".", "-")).upgrades_downgrades
            if data is None or data.empty:
                empty += 1
                failed += 1
            else:
                rows = []
                for timestamp, entry in data.iterrows():
                    day = timestamp.date()
                    if not today - timedelta(days=365) <= day <= today:
                        continue
                    fields = json.loads(entry.to_json())
                    kind = fields.get("Action")
                    if kind not in (
                        "up",
                        "down",
                        "main",
                        "reit",
                        "init",
                        "drop",
                        "resume",
                    ) or not fields.get("Firm"):
                        raise ValueError("Unexpected analyst action")
                    rows.append(
                        [
                            str(day),
                            fields.get("Firm"),
                            fields.get("FromGrade"),
                            fields.get("ToGrade"),
                            fields.get("Action"),
                            fields.get("priorPriceTarget"),
                            fields.get("currentPriceTarget"),
                        ]
                    )
                if f.exists():
                    old = json.loads(f.read_text())
                    if old["key"] == key:
                        prior = {(v[0], v[1], v[4]): v for v in old["rows"]}
                        prior.update({(v[0], v[1], v[4]): v for v in rows})
                        rows = list(prior.values())
                save(f, dict(key=key, checked=str(today), rows=rows))
                success += 1
                failed = 0
        except Exception as exc:
            print(symbol, type(exc).__name__, flush=True)
            if "RateLimit" in type(exc).__name__:
                stopped = "rate limited"
                break
            failed += 1
        if failed >= 5:
            stopped = "five consecutive unavailable responses"
            break
        if count % 50 == 0:
            save(state, attempts)
            print("Checked", count, flush=True)
        time.sleep(0.55)
    save(state, attempts)
    summary = dict(
        attempted=count,
        updated=success,
        empty=empty,
        errors=count - empty - success,
        stopped=stopped,
    )
    print("US batch", summary, flush=True)
    return summary


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, default=base.parent)
    p.add_argument("--limit", type=int, default=6000)
    args = p.parse_args()
    download(listings(args.root), args.limit)
