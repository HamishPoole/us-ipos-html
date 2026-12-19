"""Download quarter-end common share observations, paced and cached."""
import datetime
import time
from pathlib import Path
import requests


def download(root, cache):
    cache.mkdir(exist_ok=True)
    ua = (root / ".sec_user_agent").read_text().strip()
    for year in range(2021, datetime.date.today().year + 1):
        for q in range(1, 5):

            if datetime.date(year, 3 * q, 1) >= datetime.date.today().replace(day=1):
                return
            if (year, q) < (2021, 3):
                continue
            frame = f"CY{year}Q{q}I"
            target = cache / (frame + ".json")
            if target.exists():
                continue
            url = f"https://data.sec.gov/api/xbrl/frames/us-gaap/CommonStockSharesOutstanding/shares/{frame}.json"
            response = requests.get(url, headers={"User-Agent": ua}, timeout=40)
            response.raise_for_status()
            print(frame, len(response.json()["data"]), flush=True)
            target.with_suffix(".part").write_bytes(response.content)
            target.with_suffix(".part").replace(target)
            time.sleep(0.3)


if __name__ == "__main__":
    import sys

    download(Path(sys.argv[1]), Path(".research"))
