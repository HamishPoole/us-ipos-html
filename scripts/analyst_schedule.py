"""Manage the current macOS user's local analyst refresh jobs."""
import argparse
import os
from pathlib import Path
import plistlib
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DOMAIN = f"gui/{os.getuid()}"
AGENTS = Path.home() / "Library/LaunchAgents"
RUNNER = ROOT / "scripts/analyst_refresh.py"
LOGS = ROOT / ".research/analysts"
# launchd calendar times use the Mac's local clock. US closes are the next
# morning in Australia. Saturday captures the US Friday session.
SCHEDULE = {"asx": (18, 45, range(1, 6)), "us": (9, 10, range(2, 7))}


def config(market, python):
    hour, minute, weekdays = SCHEDULE[market]
    log = str(LOGS / (market + ".log"))
    return dict(
        Label="local.us-ipos.analysts." + market,
        ProgramArguments=[
            str(python),
            "-u",
            str(RUNNER),
            "--market",
            market,
            "--root",
            str(python.parents[2]),
        ],
        WorkingDirectory=str(ROOT),
        ProcessType="Background",
        StandardOutPath=log,
        StandardErrorPath=log,
        StartCalendarInterval=[
            dict(Weekday=d, Hour=hour, Minute=minute) for d in weekdays
        ],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "status", "remove"])
    parser.add_argument("--root", type=Path, default=ROOT.parent)
    args = parser.parse_args()
    python = args.root.resolve() / "venv/bin/python"
    if args.action == "install":
        subprocess.run(
            [str(python), str(RUNNER), "--help"], check=True, stdout=subprocess.DEVNULL
        )
        subprocess.run(
            [str(python), "-c", "import yfinance,bs4,lxml,requests,duckdb"], check=True
        )
        AGENTS.mkdir(exist_ok=True, parents=True)
        LOGS.mkdir(exist_ok=True, parents=True)
    for market in SCHEDULE:
        item = config(market, python)
        path = AGENTS / (item["Label"] + ".plist")
        job = DOMAIN + "/" + item["Label"]
        state = subprocess.run(
            ["launchctl", "print", job], capture_output=True, text=True
        )
        if args.action == "status":
            print(job, "registered" if not state.returncode else "unregistered")
            for line in state.stdout.splitlines():
                if line.startswith(("\tstate =", "\truns =", "\tlast exit code =")):
                    print(line.strip())
            continue
        if path.is_symlink() or (
            path.exists()
            and str(RUNNER)
            not in plistlib.loads(path.read_bytes()).get("ProgramArguments", [])
        ):
            raise SystemExit(f"Unrelated file at {path}")
        if not state.returncode:
            if str(RUNNER) not in state.stdout:
                raise SystemExit(f"Unrelated job {job}")
            if (
                args.action == "install"
                and path.exists()
                and plistlib.loads(path.read_bytes()) == item
            ):
                print(job, "already installed")
                continue
            subprocess.run(["launchctl", "bootout", job], check=True)
        if args.action == "remove":
            path.unlink(missing_ok=True)
        else:
            path.write_bytes(plistlib.dumps(item))
            subprocess.run(["plutil", "-lint", str(path)], check=True)
            subprocess.run(["launchctl", "bootstrap", DOMAIN, str(path)], check=True)
        print(args.action, job)


if __name__ == "__main__":
    main()
