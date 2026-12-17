"""Download the small reference series used during research refreshes."""

from pathlib import Path
from tempfile import TemporaryDirectory
import requests

cache = Path(__file__).resolve().parents[1] / ".research"
cache.mkdir(exist_ok=True)
sources = {
    "rank.xls": "https://site.warrington.ufl.edu/ritter/files/Underwriter-Rank.xls",
    "monthly.xlsx": "https://site.warrington.ufl.edu/ritter/files/IPOALL.xlsx",
    "sp.csv": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500",
    "cpi.csv": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS",
}
with TemporaryDirectory(dir=cache) as tmp:
    for name, url in sources.items():
        response = requests.get(url, timeout=60)
        response.raise_for_status()
        if len(response.content) < 1000 or b"<html" in response.content[:300].lower():
            raise ValueError(url)
        (Path(tmp) / name).write_bytes(response.content)
    for name in sources:
        (Path(tmp) / name).replace(cache / name)
