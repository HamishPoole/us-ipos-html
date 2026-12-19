"""Price paths for well-known IPOs outside the tracker's sample, for the price
chart's company comparisons. Writes data/reference-ipos.json.

Each path is the close on each of the first 120 trading sessions divided by the
listing-day close, minus one, from Yahoo Finance daily bars (unadjusted; none of
these listings split or paid dividends in the window).

    ../venv/bin/python scripts/reference_ipos.py
"""
import json
from datetime import date
from pathlib import Path

import yfinance as yf

SESSIONS = 120
LISTINGS = [
    # ticker shown, Yahoo symbol, name, listing date
    ("ABNB", "ABNB", "Airbnb, Inc.", "2020-12-10"),
    ("DASH", "DASH", "DoorDash, Inc.", "2020-12-09"),
]


def path(symbol, listed):
    bars = yf.Ticker(symbol).history(start=listed, auto_adjust=False)
    closes = bars["Close"].dropna()
    if closes.empty or closes.index[0].date().isoformat() != listed:
        raise SystemExit(f"{symbol}: no close on the listing day {listed}")
    first = float(closes.iloc[0])
    return [round(float(c) / first - 1, 4) for c in closes.iloc[: SESSIONS + 1]]


rows = [
    {"t": t, "c": name, "d": listed, "p": path(symbol, listed)}
    for t, symbol, name, listed in LISTINGS
]
out = Path(__file__).resolve().parent.parent / "data/reference-ipos.json"
out.write_text(
    json.dumps(
        {"source": "Yahoo Finance daily closes", "fetched": date.today().isoformat(), "rows": rows},
        separators=(",", ":"),
    )
    + "\n"
)
print(out, [(r["t"], len(r["p"]), r["p"][:3]) for r in rows])
