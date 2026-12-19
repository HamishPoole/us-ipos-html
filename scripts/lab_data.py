"""Prepare dated inputs for the research, strategy and portfolio views."""
from collections import defaultdict
from datetime import datetime, timezone
import re, json, gzip, sys, os
from pathlib import Path
import pandas as pd
from lxml import html
from filing_fields import preliminary, BANK
from prospectuses import plain
from lab_sources import cache, base

OUTPUT = base / "public/lab"


def load(path):
    with gzip.open(path) as f:
        return json.load(f)


def save(name, obj):
    OUTPUT.mkdir(exist_ok=True, parents=True)
    dest = OUTPUT / (name + ".gz")
    tmp = dest.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_bytes(
        gzip.compress(
            json.dumps(obj, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    tmp.replace(dest)


def prices(chosen, days, cutoff):
    dates = days[days <= cutoff].strftime("%Y-%m-%d").tolist()
    index = {d: i for i, d in enumerate(dates)}
    bars = {}
    for t, g in chosen.groupby("ticker"):
        if t == "ACDC":
            continue
        bars[t] = [
            [
                index[str(r.date.date())],
                round(r.open, 5) if r.open > 0 else None,
                round(r.close, 5),
                int(r.volume),
            ]
            for r in g.sort_values("date").itertuples()
            if r.date <= cutoff
        ]
    market = {}
    for k, file in [
        ("SP500", cache.parent / "sp.csv"),
        ("VIX", cache / "VIXCLS.csv"),
        ("TNX", cache / "DGS10.csv"),
    ]:
        if file.exists():
            series = (
                pd.read_csv(
                    file,
                    index_col=0,
                    compression="gzip" if file.parent == cache else None,
                )
                .iloc[:, 0]
                .dropna()
                .to_dict()
            )
            market[k] = [series.get(d) for d in dates]
    for f in cache.glob("*.json"):
        if f.stem.startswith(("CIK", "calendar")):
            continue
        data = load(f)["chart"]["result"][0]
        series = {
            datetime.fromtimestamp(ts, timezone.utc).date().isoformat(): round(px, 4)
            for ts, px in zip(
                data["timestamp"], data["indicators"]["quote"][0]["close"]
            )
            if px
        }
        market.setdefault(f.stem.strip("^"), [series.get(d) for d in dates])
    save("prices", dict(dates=dates, bars=bars, market=market))


def num(text):
    match = re.match(r"^\s*\$?\s*([\d,]+(?:\.\d+)?)", text)
    return float(match[1].replace(",", "")) if match else None


def insiders(root, sec, rows):
    out = []
    tape = pd.read_parquet(sec / "filing_tape_manifest.parquet")
    for r in tape[tape.form == "4"].drop_duplicates("accession_number").itertuples():
        if r.ticker not in rows or str(r.ipo_date)[:10] != rows[r.ticker]["d"]:
            continue
        path = root / r.file_path
        if not path.is_file():
            continue
        doc = html.parse(str(path))
        names = doc.xpath('//a[contains(@href,"CIK=")]')
        if not names:
            continue
        name = " ".join(names[0].text_content().split())
        cells = [
            [" ".join(c.text_content().split()) for c in tr.xpath("./td")]
            for tr in doc.xpath("//tr")
        ]
        title = " ".join(
            c[1]
            for c in cells
            if len(c) == 4 and not c[0] and c[1] != "Director" and not c[3]
        )
        director = any(c[:2] == ["X", "Director"] for c in cells)
        role = (
            "CEO"
            if re.search("Chief Executive|CEO", title, re.I)
            else "CFO"
            if re.search("Chief Financial|CFO", title, re.I)
            else "Director"
            if director
            else "Officer"
            if any(len(c) > 1 and c[0] == "X" and "Officer" in c[1] for c in cells)
            else "10% owner"
            if any(len(c) == 4 and c[2] == "X" and "Owner" in c[3] for c in cells)
            else "Other"
        )
        plan = any(
            len(c) == 2 and "10b5-1" in c[1] and c[0].upper() == "X" for c in cells
        )
        for c in cells:
            if len(c) != 11 or not re.fullmatch(r"\d\d/\d\d/\d{4}", c[1]) or not c[3]:
                continue
            shares = num(c[5])
            if not shares:
                continue
            out.append(
                [
                    r.ticker,
                    str(r.filing_date)[:10],
                    datetime.strptime(c[1], "%m/%d/%Y").date().isoformat(),
                    name,
                    role,
                    c[3][0],
                    c[6],
                    shares,
                    num(c[7]),
                    num(c[8]),
                    plan,
                    r.filing_url,
                ]
            )
    save("insiders", out)
    print("Form 4 transactions", len(out))


tags = dict(
    assets=["Assets"],
    liabilities=["Liabilities"],
    currentAssets=["AssetsCurrent"],
    currentLiabilities=["LiabilitiesCurrent"],
    inventory=["InventoryNet"],
    receivables=["AccountsReceivableNetCurrent"],
    longDebt=[
        "LongTermDebtNoncurrent",
        "LongTermDebtAndFinanceLeaseObligationsNoncurrent",
    ],
    operating=["OperatingIncomeLoss"],
    research=["ResearchAndDevelopmentExpense"],
    admin=["SellingGeneralAndAdministrativeExpense"],
    interest=["InterestExpenseNonOperating", "InterestExpense"],
    capex=["PaymentsToAcquirePropertyPlantAndEquipment"],
    investing=["NetCashProvidedByUsedInInvestingActivities"],
    financing=["NetCashProvidedByUsedInFinancingActivities"],
    depreciation=[
        "DepreciationDepletionAndAmortization",
        "DepreciationAndAmortization",
    ],
    eps=["EarningsPerShareDiluted"],
    shares=["CommonStockSharesOutstanding"],
    expenses=["OperatingExpenses"],
    sales=[
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenues",
        "SalesRevenueNet",
    ],
    gross=["GrossProfit"],
    income=["NetIncomeLoss", "ProfitLoss"],
    cash=["CashAndCashEquivalentsAtCarryingValue"],
    flow=["NetCashProvidedByUsedInOperatingActivities"],
    sbc=["ShareBasedCompensation"],
    debt=["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
    year2=["LongTermDebtMaturitiesRepaymentsOfPrincipalInYearTwo"],
    year3=["LongTermDebtMaturitiesRepaymentsOfPrincipalInYearThree"],
    year4=["LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFour"],
    year5=["LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFive"],
    equity=["StockholdersEquity"],
)


def statements(doc, cik):
    periods = defaultdict(dict)
    for field, concepts in tags.items():
        unit = {"shares": "shares", "eps": "USD/shares"}.get(field, "USD")
        for tag in concepts:
            for a in doc.get(tag, {}).get("units", {}).get(unit, []):
                if a["end"] < "2018" or not a.get("filed"):
                    continue
                length = (
                    (pd.Timestamp(a["end"]) - pd.Timestamp(a["start"])).days
                    if "start" in a
                    else 0
                )
                kind = (
                    "FY"
                    if 330 <= length <= 380
                    else "Q"
                    if 75 <= length <= 105
                    else "Balance"
                    if not length
                    else None
                )
                if not kind:
                    continue
                periods[
                    a["end"], kind, a["filed"], a["accn"], a.get("form", "")
                ].setdefault(
                    field, a["val"] if field == "eps" else round(a["val"] / 1e6, 6)
                )
    return [
        dict(end=end, kind=k, filed=d, acc=acc, cik=int(cik), form=form, **v)
        for (end, k, d, acc, form), v in sorted(periods.items())
    ]


def snippet(text, pattern):
    match = re.search(pattern, text, re.I)
    if match:
        return text[max(0, match.start() - 70) : match.end() + 220]


topics = {
    "Voting rights": r"votes? per share",
    "Founder holdings": r"(?:founder|executive officers).{0,85}(?:%|shares of)",
    "Customer concentration": r"(?:one|single|largest|top \d+|[a-z]+%) customers?.{0,100}(?:%|accounted)",
    "Geography": r"(?:revenues?|sales).{0,60}(?:outside|international|geographic)",
    "Proceeds": r"(?:use|intend to use).{0,45}net proceeds",
    "Overallotment": r"(?:underwriters.{0,55}option|option to purchase).{0,90}additional",
    "Dilution": r"(?:immediate|net tangible book value).{0,80}dilution",
    "Free float": r"(?:freely tradable|available for sale in the public market)",
    "Anchor investors": r"(?:cornerstone investors?|anchor investors?|indicated an interest in purchasing)",
    "Early release": r"(?:early release|early expiration|early lock.up|lock.up.{0,65}earlier of)",
    "Lock-up": r"lock.up.{0,60}\d+ days",
    "Selling holders": r"selling (?:stock|share)holders?.{0,60}(?:offering|selling|shares)",
    "Warrants": r"(?:outstanding options|exercise of outstanding warrants)",
}


def filing_text(root, sec, t, day, acc):
    file = cache.parent / "filings" / (acc + ".gz")
    if file.exists():
        return gzip.open(file).read().decode()
    for folder in ["documents", "corporate_documents"]:
        f = sec / folder / t / (day + "_" + acc + ".htm")
        if f.exists():
            return plain(f.read_bytes()[:850000])
    return ""


def disclosures(root, sec, rows):
    info = {}
    for path in sorted((sec / "submissions").glob("CIK*.json")):
        doc = json.loads(path.read_text())
        for t in set(doc["tickers"]) & rows.keys():
            ipo = rows[t]["d"]
            recent = doc["filings"]["recent"]
            events = []
            for i, form in enumerate(recent["form"]):
                day = recent["filingDate"][i]
                if day < str(int(ipo[:4]) - 2):
                    continue
                if form not in [
                    "S-1",
                    "S-1/A",
                    "F-1",
                    "F-1/A",
                    "RW",
                    "424B4",
                    "424B3",
                    "424B5",
                    "S-3",
                    "F-3",
                    "144",
                    "10-Q",
                    "10-K",
                    "20-F",
                    "25-NSE",
                    "25",
                    "8-K",
                    "6-K",
                    "S-4",
                    "DEFM14A",
                    "15-12G",
                ] and not re.search(r"13[DG]", form):
                    continue
                acc = recent["accessionNumber"][i].replace("-", "")
                file = recent["primaryDocument"][i]
                items = recent["items"][i] or ""
                event = dict(day=day, form=form, acc=acc, items=items, file=file)
                if (
                    form in ["S-1", "S-1/A", "F-1", "F-1/A", "424B4", "424B3", "424B5"]
                    or "2.02" in items
                ):
                    txt = filing_text(root, sec, t, day, acc)
                    if txt:
                        event["cover"] = txt[:620]
                        if form in ["S-1/A", "F-1/A"]:
                            event.update(preliminary(txt))
                        if form in ["S-1", "S-1/A", "F-1", "F-1/A", "424B4"]:
                            event["sections"] = {
                                label: value
                                for label, pattern in {
                                    "Revenue": r"(?:net sales|total revenue[s]?).{0,60}?(?:[$]|[0-9]+%)",
                                    "Risks": r"(?:we may not|we have incurred|we depend on|our business depends)",
                                    "Proceeds": topics["Proceeds"],
                                    "Shares": r"[0-9,]{5,} (?:shares|ordinary shares)",
                                }.items()
                                if (value := snippet(txt, pattern))
                            }
                        if (
                            form == "424B4"
                            and abs((pd.Timestamp(day) - pd.Timestamp(ipo)).days) <= 6
                        ):
                            event["passages"] = {
                                label: value
                                for label, pattern in topics.items()
                                if (value := snippet(txt, pattern))
                            }
                            event["banks"] = list(
                                dict.fromkeys(
                                    m.group() for m in BANK.finditer(txt[:9500])
                                )
                            )
                            m = re.search(
                                r"we are (?:offering|selling) ([0-9,]+) (?:shares|ordinary shares)",
                                txt[:4500],
                                re.I,
                            )
                            if m:
                                event["primary"] = int(m[1].replace(",", ""))
                            m = re.search(
                                r"(?:option to purchase|up to) (?:an additional )?([\d,]+) (?:additional )?shares",
                                txt[:8500],
                                re.I,
                            )
                            if m:
                                event["option"] = int(m[1].replace(",", ""))
                        elif "2.02" in items:
                            event["guidance"] = snippet(txt, "guidance|outlook")
                        elif form in ("424B3", "424B5"):
                            event["supply"] = snippet(
                                txt,
                                "selling stockholders?|selling shareholders?|public offering price|resale of",
                            )
                events.append(event)
            if t not in info or len(info[t]["events"]) < len(events):
                info[t] = dict(
                    cik=doc["cik"],
                    symbols=doc.get("tickers", []),
                    venues=doc.get("exchanges", []),
                    domicile=doc.get("stateOfIncorporationDescription"),
                    office=(doc.get("addresses", {}).get("business") or {}).get(
                        "stateOrCountryDescription"
                    ),
                    former=doc.get("formerNames", []),
                    events=sorted(events, key=lambda x: x["day"]),
                )
    save("filings", info)
    print("Issuer filings", len(info))


def finances(sec, rows):
    info = {}
    for f in sorted(cache.glob("CIK*.json")):
        file = sec / "submissions" / f.name
        if not file.exists():
            continue
        doc = json.loads(file.read_text())
        for t in set(doc["tickers"]) & rows.keys():
            info[t] = statements(
                load(f).get("facts", {}).get("us-gaap", {}), doc["cik"]
            )
    save("financials", info)
    print("Financials", len(info))


def main(root):
    sec = root / "finance_models/united_states/ipos/sec_filings"
    rows = {
        r["t"]: r for r in json.loads((base / "data/tracker.json").read_text())["rows"]
    }
    if "--financials" not in sys.argv:
        insiders(root, sec, rows)
        disclosures(root, sec, rows)
    finances(sec, rows)


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
