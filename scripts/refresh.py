"""Build the dashboard from local ibkr_db archives without running the downloader."""

import argparse
import fcntl
from datetime import date
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

project = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--ibkr-root", type=Path, default=project.parent)
parser.add_argument("--lab-only", action="store_true")
args = parser.parse_args()
source = args.ibkr_root.resolve()
sys.path.insert(0, str(source / "scripts"))
import build_ipo_tracker_claude as pipeline

# A new Gateway run can be partial. Use the latest available history per symbol.
archives = source / "data/ipo_workbook"
histories = {}
for folder in sorted(archives.glob("????-??-??")):
    date.fromisoformat(folder.name)
    for path in folder.glob("*.parquet"):
        histories[path.name] = path
if not histories:
    raise SystemExit(f"No dated Gateway histories under {archives}")

with TemporaryDirectory() as tmp:
    stage = Path(tmp)
    for name, path in histories.items():
        (stage / name).symlink_to(path)
    pipeline.GATEWAY = stage
    pipeline.HTML = stage / "US_IPO_Tracker_Claude.html"
    pipeline.HTML2 = stage / "US_IPO_Winners_Claude.html"
    screen, bars, days, cutoff, zero_volume = pipeline.load()
    chosen, other, aliases = pipeline.select_series(screen, bars)
    import lab_data

    if args.lab_only:
        lab_data.prices(chosen, days, cutoff)
        raise SystemExit(0)
    lab_data.OUTPUT = stage / "lab"
    lab_data.prices(chosen, days, cutoff)
    summary, paths = pipeline.summarise(
        screen, chosen, other, aliases, days, cutoff, zero_volume
    )
    listings = pipeline.analyse(summary)
    pipeline.build_html(listings, paths, pipeline.stats(listings, paths), cutoff)
    pipeline.build_html2(listings, paths, cutoff)
    from research import build

    build(source, stage, listings, chosen, days, cutoff)
    import ownership

    ownership.build(source, stage, chosen, days, cutoff)
    with project.joinpath("scripts/refresh.py").open() as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        subprocess.run(
            [sys.executable, project / "scripts/import-reports.py", stage], check=True
        )
        prices = project / "public/lab/prices.gz"
        prices.parent.mkdir(exist_ok=True, parents=True)
        temp_prices = prices.with_suffix(".tmp")
        temp_prices.write_bytes((stage / "lab/prices.gz").read_bytes())
        temp_prices.replace(prices)
        public = project / "public/ownership"
        public.mkdir(parents=True, exist_ok=True)
        for path in sorted(
            (stage / "ownership").glob("*.gz"), key=lambda p: p.name == "latest.gz"
        ):
            (public / (path.name + ".tmp")).write_bytes(path.read_bytes())
            (public / (path.name + ".tmp")).replace(public / path.name)
