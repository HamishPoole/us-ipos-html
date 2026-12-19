"""Cache IPO cover text for matched SEC filings, respecting SEC identification and request pacing."""

from pathlib import Path
from datetime import date
import json
import re
import html
import time
import gzip
import argparse
from concurrent.futures import ThreadPoolExecutor


def plain(raw):
    cleaned = re.sub(
        rb"<(script|style|ix:header)\b.*?</\1>", b" ", raw, flags=re.I | re.S
    )
    return " ".join(
        html.unescape(re.sub("<[^>]+>", " ", cleaned.decode("utf8", "replace"))).split()
    )


def filings(root, rows):
    for path in sorted(
        (root / "finance_models/united_states/ipos/sec_filings/submissions").glob(
            "CIK*.json"
        )
    ):
        doc = json.loads(path.read_text())
        for ticker in doc["tickers"]:
            if ticker not in rows:
                continue
            recent = doc["filings"]["recent"]
            ipo = date.fromisoformat(rows[ticker]["d"])
            choices = []
            for form, day, accession, file in zip(
                recent["form"],
                recent["filingDate"],
                recent["accessionNumber"],
                recent["primaryDocument"],
            ):
                delta = (date.fromisoformat(day) - ipo).days
                if (form == "424B4" and -2 <= delta <= 5) or (
                    form in ("F-1/A", "S-1/A") and -45 <= delta <= 0
                ):
                    url = f"https://www.sec.gov/Archives/edgar/data/{int(doc['cik'])}/{accession.replace('-', '')}/{file}"
                    choices.append((day, form, url))
            if choices:
                yield ticker, doc, sorted(choices)


def download(task):
    import requests
    path, url, ua = task
    try:
        with requests.get(
            url, headers={"User-Agent": ua}, stream=True, timeout=20
        ) as response:
            if response.status_code != 200:
                return response.status_code
            chunks = []
            for chunk in response.iter_content(65536):
                chunks.append(chunk)
                if len(chunks) >= 8:
                    break
            text = plain(b"".join(chunks))
            if len(text) < 500 or "offering" not in text.lower():
                return 0
            path.write_bytes(gzip.compress(text.encode()))
            return 200
    except requests.RequestException:
        return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ibkr-root", type=Path, default=Path(".."))
    args = parser.parse_args()
    rows = {
        r["t"]: r
        for r in json.loads(Path("data/tracker.json").read_text())["rows"]
        if r["classification"] != "Shell"
    }
    ua = (args.ibkr_root / ".sec_user_agent").read_text().strip()
    cache = Path(".research/filings")
    cache.mkdir(parents=True, exist_ok=True)
    jobs = []
    for ticker, doc, choices in filings(args.ibkr_root, rows):
        for final in (True, False):
            matches = [x for x in choices if (x[1] == "424B4") == final]
            if matches:
                day, form, url = matches[0]
                path = cache / (url.split("/")[-2] + ".gz")
                if not path.exists():
                    jobs.append((path, url, ua))
    from collections import Counter

    counts = Counter()
    with ThreadPoolExecutor(max_workers=4) as pool:
        active = []
        for job in jobs:
            if len(active) >= 4:
                status = active.pop(0).result()
                counts[status] += 1
                if status == 429 or counts[403] >= 5:
                    break
            active.append(pool.submit(download, job))
            time.sleep(0.18)
        counts.update(task.result() for task in active)
    print(counts)
