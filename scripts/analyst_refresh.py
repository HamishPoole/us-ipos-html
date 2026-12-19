"""Local, single-writer analyst refresh. No deployment or notification hooks."""
import argparse
from contextlib import contextmanager
from datetime import datetime
import fcntl
import json
from pathlib import Path
import traceback
from analyst_asx import scrape, SYDNEY
from analyst_sources import listings, download, base, cache, save
from analyst_data import build


@contextmanager
def lock():
    # Both calendar jobs may start together after the Mac wakes.
    with (cache / "job.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def stamp():
    return datetime.now(SYDNEY).isoformat(timespec="seconds")


def run(args):
    status = cache / "health.json"
    health = json.loads(status.read_text()) if status.exists() else {}
    errors = []
    print(stamp(), "Starting", args.market, flush=True)
    if args.market in ("us", "all"):
        try:
            from buybacks import build as build_buybacks

            build_buybacks(args.root)
        except Exception:
            traceback.print_exc()
            errors.append("buybacks")
    try:
        names = listings(args.root)
        if not names:
            raise ValueError("No listings")
        if args.market in ("asx", "all"):
            try:
                report = scrape(names, args.days)
                print("ASX", report, flush=True)
                issues = sum(
                    len(json.loads(f.read_text())["issues"])
                    for f in (cache / "asx").glob("*.json")
                )
                health["asx"] = dict(
                    checked=stamp(),
                    latest=report["latest"],
                    reports=report["reports"],
                    skipped=issues,
                    failed=len(report["failed"]),
                    pending=report.get("remaining", 0),
                )
                if report["failed"]:
                    errors.append("asx")
            except Exception:
                traceback.print_exc()
                health["asx"] = {
                    **health.get("asx", {}),
                    "checked": stamp(),
                    "failed": 1,
                }
                errors.append("asx")
        if args.market in ("us", "all") and args.limit:
            try:
                batch = download(names, args.limit)
                health["us"] = dict(checked=stamp(), **batch)
                if batch["stopped"] or batch["errors"]:
                    errors.append("us")
            except Exception:
                traceback.print_exc()
                health["us"] = {
                    "checked": stamp(),
                    "stopped": "fetch error",
                }
                errors.append("us")
        health["built"] = stamp()
        build(args.root, health)
        save(status, health)
    except Exception:
        traceback.print_exc()
        errors.append("archive")
    summary = dict(time=stamp(), market=args.market, errors=errors)
    save(cache / "last-run.json", summary)
    print(summary, flush=True)
    return int(bool(errors))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--market", choices=["asx", "us", "all"], default="all")
    p.add_argument("--limit", type=int, default=600)
    p.add_argument("--days", type=int, default=35)
    p.add_argument("--root", type=Path, default=base.parent)
    args = p.parse_args()
    if args.days < 1 or args.limit < 0:
        p.error("invalid lookback or batch limit")
    with lock():
        raise SystemExit(run(args))
