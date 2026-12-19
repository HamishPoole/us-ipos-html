"""Detect reported US repurchases and program changes in public SEC filings."""
from datetime import date, timedelta, datetime
from pathlib import Path
import argparse, gzip, json, re, time
import requests
from bs4 import BeautifulSoup
from analyst_sources import base

folder = base / ".research/buybacks"
cash = "PaymentsForRepurchaseOfCommonStock"
remaining = "StockRepurchaseProgramRemainingAuthorizedRepurchaseAmount1"
authorized = "StockRepurchaseProgramAuthorizedAmount1"
shares = "CommonStockSharesOutstanding"
retired = "StockRepurchasedAndRetiredDuringPeriodValue"
pairs = {
    retired: "StockRepurchasedAndRetiredDuringPeriodShares",
    "TreasuryStockValueAcquiredCostMethod": "TreasuryStockSharesAcquired",
}
tags = {
    **dict.fromkeys([*pairs, *pairs.values()], ""),
    cash: "",
    remaining: "I",
    authorized: "I",
    shares: "I",
}
SEC = "https://www.sec.gov/Archives/edgar/data/"
API = "https://data.sec.gov/"
directory = "https://www.sec.gov/files/company_tickers_exchange.json"


class Reader:
    def __init__(self, root):
        folder.mkdir(parents=True, exist_ok=True)
        self.session = requests.Session()
        self.session.headers["User-Agent"] = (
            (root / ".sec_user_agent").read_text().strip()
        )

    def get(self, url, refresh=False):
        path = folder / url.removeprefix("https://").replace("/", "-")
        if not path.exists() or (
            refresh and date.fromtimestamp(path.stat().st_mtime) < date.today()
        ):
            time.sleep(0.35)
            r = self.session.get(url, timeout=35)
            if r.status_code == 404 and "/frames/" in url:
                if path.exists():
                    raise ValueError("Missing previously available SEC frame")
                return {"data": []}
            r.raise_for_status()
            if url.endswith(".json"):
                r.json()
            tmp = path.with_suffix(".part")
            tmp.write_bytes(r.content)
            tmp.replace(path)
        return (
            json.loads(path.read_bytes())
            if url.endswith(".json")
            else path.read_bytes()
        )

    def frame(self, tag, frame, refresh):
        unit = "shares" if tag == shares or tag in pairs.values() else "USD"
        return self.get(
            f"{API}api/xbrl/frames/us-gaap/{tag}/{unit}/{frame}.json", refresh
        )["data"]


def download(reader, today):
    data = reader.get(directory, True)
    issuers = {}
    for cik, name, ticker, market in data["data"]:
        if market in ("Nasdaq", "NYSE"):
            issuers.setdefault(cik, [ticker, name, market])
    facts = {}
    now = today.year * 4 + (today.month - 1) // 3
    for n in range(now - 8, now + 1):
        q = f"CY{n//4}Q{n%4+1}"
        for tag, suffix in tags.items():
            for r in reader.frame(tag, q + suffix, n >= now - 2):
                if r["cik"] in issuers:
                    facts.setdefault((r["cik"], r["end"]), {})[tag] = r
        print(q, len(facts), flush=True)
    annual = {}
    for year in range(today.year - 10, today.year + 1):
        for r in reader.frame(cash, f"CY{year}", year >= today.year - 1):
            annual.setdefault(r["cik"], {})[r["end"]] = r["val"]
    return issuers, facts, annual


def history(annual, start):
    # Require eight complete consecutive fiscal years prior to this window.
    years = sorted((date.fromisoformat(k), v) for k, v in annual.items() if k < start)[
        -8:
    ]
    if len(years) != 8 or (date.fromisoformat(start) - years[-1][0]).days > 380:
        return None
    if any(not 345 <= (b[0] - a[0]).days <= 380 for a, b in zip(years, years[1:])):
        return None
    if any(v < 0 for _, v in years):
        return None
    return sum(v for _, v in years)


def frame_events(facts, annual):
    last = {}
    bases = {}
    for (cik, end), row in sorted(facts.items()):
        previous = bases.get(cik)
        if shares in row:
            bases[cik] = row[shares]
        # Use retired-stock value as a distinct fallback, never add it to cash.
        purchase = cash if cash in row else retired
        for tag in (purchase, authorized, remaining):
            fact = row.get(tag)
            if not fact:
                continue
            amount = fact["val"]
            prev = last.get((cik, tag))
            last[cik, tag] = fact
            if amount <= 0:
                continue
            link = (
                SEC
                + str(cik)
                + "/"
                + fact["accn"].replace("-", "")
                + "/"
                + fact["accn"]
                + "-index.html"
            )
            event = dict(cik=cik, end=end, url=link, amount=amount)
            if tag == purchase:
                start = fact["start"]
                days = (date.fromisoformat(end) - date.fromisoformat(start)).days
                if not 70 <= days <= 110:
                    continue
                for cost, number in pairs.items():
                    if cost not in row or number not in row:
                        continue
                    if not all(
                        row[k]["start"] == start and row[k]["accn"] == fact["accn"]
                        for k in (cost, number)
                    ):
                        continue
                    if row[cost]["val"] != amount or row[number]["val"] <= 0:
                        continue
                    event["count"] = row[number]["val"]
                    if (
                        previous
                        and 0
                        < (
                            date.fromisoformat(start)
                            - date.fromisoformat(previous["end"])
                        ).days
                        <= 15
                        and previous["val"] > 0
                        and shares in row
                        and 0.7 <= row[shares]["val"] / previous["val"] <= 1.3
                    ):
                        event["base"] = previous["val"]
                        event["baseDate"] = previous["end"]
                    break
                yield dict(
                    event,
                    kind="Quarterly purchases"
                    if tag == cash
                    else "Retired stock purchases",
                    start=start,
                    prior=history(annual.get(cik, {}), start) if tag == cash else None,
                )
            elif tag == authorized:
                yield dict(event, kind="Authorization reported")
            elif (
                prev
                and amount > prev["val"]
                and (date.fromisoformat(end) - date.fromisoformat(prev["end"])).days
                <= 120
            ):
                yield dict(
                    event,
                    kind="Review capacity jump"
                    if prev["val"] > 0 and amount > 100 * prev["val"]
                    else "Capacity increase",
                    amount=amount - prev["val"],
                    balance=amount,
                )


DATE = r"([A-Z][a-z]+ \d{1,2}, 20\d\d)"
NUM = r"([\d,]+(?:\.\d+)?) (million|billion)"


def iso(s):
    return datetime.strptime(s, "%B %d, %Y").date().isoformat()


def units(n, scale):
    return round(
        float(n.replace(",", "")) * (1e9 if scale.lower() == "billion" else 1e6)
    )


def parse_text(text):
    balances = {
        iso(d): units(n, s)
        for d, n, s in re.findall(
            r"As of " + DATE + r", our (?:total )?remaining authorization was \$" + NUM,
            text,
            re.I,
        )
    }
    for a, b, n, s, p, t in re.findall(
        r"from "
        + DATE
        + r" (?:through|to) "
        + DATE
        + r", we repurchased (?:approximately )?"
        + NUM
        + r" shares(?: of (?:our )?common stock)? for (?:approximately )?\$"
        + NUM,
        text,
        re.I,
    ):
        start, end = iso(a), iso(b)
        count, amount = units(n, s), units(p, t)
        if start <= end and amount and count:
            yield dict(
                kind="Dated purchases",
                start=start,
                end=end,
                amount=amount,
                count=count,
                balance=balances.get(end),
            )
    for a, b, n, s, p, t in re.findall(
        r"On "
        + DATE
        + r" and "
        + DATE
        + r", our Board of Directors authorized increases in the amount authorized under this stock repurchase program of \$"
        + NUM
        + r" and \$"
        + NUM
        + r", respectively",
        text,
        re.I,
    ):
        for d, v in [(a, units(n, s)), (b, units(p, t))]:
            yield dict(
                kind="Board increase",
                end=iso(d),
                amount=v,
                balance=balances.get(iso(d)),
            )
    for d, n, s in re.findall(
        r"On "
        + DATE
        + r", (?:our |the )?Board of Directors (?:approved|authorized) (?:an? )?(?:additional )?\$"
        + NUM
        + r" (?:common )?(?:stock|share) repurchase program",
        text,
        re.I,
    ):
        yield dict(
            kind="Authorization reported",
            end=iso(d),
            amount=units(n, s),
            balance=balances.get(iso(d)),
        )


def filings(reader, cik, today):
    recent = reader.get(API + f"submissions/CIK{cik:010d}.json", True)["filings"][
        "recent"
    ]
    for i, form in enumerate(recent["form"]):
        filed = recent["filingDate"][i]
        if form not in ("10-Q", "10-K") or filed < str(today - timedelta(days=365)):
            continue
        acc = recent["accessionNumber"][i].replace("-", "")
        name = recent["primaryDocument"][i]
        if not acc.isdigit() or not re.fullmatch(r"[\w.-]+\.html?", name):
            continue
        url = f"{SEC}{cik}/{acc}/{name}"
        soup = BeautifulSoup(reader.get(url), "html.parser")
        for event in parse_text(" ".join(soup.text.split())):
            if event["end"] <= filed:
                yield dict(event, cik=cik, url=url, filed=filed)


def build(root):
    reader = Reader(root)
    today = date.today()
    issuers, facts, annual = download(reader, today)
    watch = (base / "data/buyback-watch.txt").read_text().upper().split()
    events = list(frame_events(facts, annual))
    for cik, (symbol, _, _) in issuers.items():
        if symbol not in watch:
            continue
        for event in filings(reader, cik, today):
            if "start" in event:
                start = event["start"]
                event["prior"] = history(annual.get(cik, {}), start)
                ref = max(
                    (
                        end
                        for (key, end), row in facts.items()
                        if key == cik and end < start and shares in row
                    ),
                    default=None,
                )
                if (
                    ref
                    and (date.fromisoformat(start) - date.fromisoformat(ref)).days
                    <= 120
                ):
                    event["base"] = facts[cik, ref][shares]["val"]
                    event["baseDate"] = ref
            events.append(event)
    unique = {}
    for event in events:
        cik = event.pop("cik")
        event["ticker"], event["name"], event["market"] = issuers[cik]
        unique.setdefault(
            (cik, event["kind"], event.get("start"), event["end"], event["amount"]),
            event,
        )
    rows = sorted(unique.values(), key=lambda e: (e["end"], e["amount"]), reverse=True)
    if not any(e["kind"] == "Quarterly purchases" for e in rows):
        raise ValueError("No SEC purchases")
    target = base / "public/lab/buybacks.gz"
    temp = target.with_suffix(".tmp")
    temp.write_bytes(
        gzip.compress(
            json.dumps(
                dict(asOf=str(today), events=rows, watch=watch),
                allow_nan=False,
                separators=(",", ":"),
            ).encode(),
            mtime=0,
        )
    )
    temp.replace(target)
    print(
        "Buybacks",
        len(rows),
        "observations",
        len({r["ticker"] for r in rows}),
        "issuers",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, default=base.parent)
    build(p.parse_args().root)
