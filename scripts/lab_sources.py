"""Refresh public research inputs, keeping the last successful responses."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from collections import Counter
import gzip, json, sys, time, os
import requests

base = Path(__file__).resolve().parents[1]
cache = base / ".research" / "lab"


def obtain(task):
    url, name, agent = task
    target = cache / name
    try:
        res = requests.get(url, headers={"User-Agent": agent}, timeout=35)
        if res.status_code != 200:
            return res.status_code
        if name.endswith(".csv"):
            if b"DATE" not in res.content[:40].upper():
                return "csv"
        else:
            data = res.json()
            if not data:
                return "empty"
        tmp = target.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_bytes(gzip.compress(res.content))
        tmp.replace(target)
        return "ok"
    except (requests.RequestException, ValueError) as e:
        return type(e).__name__


def calendar():
    today = date.today()
    month = date(2021, 8, 1)
    while month <= today + timedelta(days=32):
        dest = cache / f"calendar{month:%Y-%m}.json"
        if not dest.exists() or (today - month).days < 35:
            status = obtain(
                (
                    f"https://api.nasdaq.com/api/ipo/calendar?date={month:%Y-%m}",
                    dest.name,
                    "Mozilla/5.0",
                )
            )
            print(month, status, flush=True)
            if status in [403, 429]:
                break
            time.sleep(0.55)
        month = (month.replace(day=28) + timedelta(days=5)).replace(day=1)


def run(root):
    cache.mkdir(parents=True, exist_ok=True)
    ua = (root / ".sec_user_agent").read_text().strip()
    for series in ["DGS10", "VIXCLS"]:
        print(
            series,
            obtain(
                (
                    f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}",
                    series + ".csv",
                    "Mozilla/5.0",
                )
            ),
            flush=True,
        )
    calendar()
    for symbol in "^VIX ^TNX IWM XLC XLY XLP XLE XLF XLV XLI XLK XLB XLRE XLU".split():
        print(
            symbol,
            obtain(
                (
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=10y",
                    symbol + ".json",
                    "Mozilla/5.0",
                )
            ),
            flush=True,
        )
        time.sleep(0.4)
    financials(root, ua)


def financials(root, ua):
    counts = Counter()
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = []
        for file in sorted(
            (root / "finance_models/united_states/ipos/sec_filings/submissions").glob(
                "CIK*.json"
            )
        ):
            target = cache / file.name
            if target.exists() and time.time() - target.stat().st_mtime < 86400 * 7:
                continue
            if len(jobs) >= 4:
                counts[jobs.pop(0).result()] += 1
                if counts["ConnectionError"] >= 3 or counts[403] >= 4 or counts[429]:
                    break
            jobs.append(
                pool.submit(
                    obtain,
                    (
                        f"https://data.sec.gov/api/xbrl/companyfacts/{file.name}",
                        file.name,
                        ua,
                    ),
                )
            )
            time.sleep(0.22)
        counts.update(job.result() for job in jobs)
    print(counts)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
