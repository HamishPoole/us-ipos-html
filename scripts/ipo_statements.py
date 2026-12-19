"""Read dated IPO financial summaries and reconstruct full years from SEC quarters."""
import gzip
import re
from datetime import date

if __package__:
    from .filing_fields import amounts, clean, financials
    from .prospectuses import plain
else:
    from filing_fields import amounts, clean, financials
    from prospectuses import plain


def annual_summary(text, year):
    # Accept only unambiguous annual columns, including statements with no revenue.
    for unit in re.finditer(r"\b(thousands|millions)\b", text, re.I):
        header = text[max(0, unit.start() - 220) : unit.start()]
        body = text[unit.end() : unit.end() + 3400]
        if not re.search(r"\byears? ended|\bfiscal\b", header, re.I):
            continue
        if re.search(
            r"pro forma|estimated|successor|predecessor|RMB|HK\$|EUR|¥|€|CAD|US\$",
            header + body[:350],
            re.I,
        ):
            continue
        if not re.search("operations|income|loss", body[:240], re.I) or "$" not in body:
            continue
        # Some prospectuses place years below the units legend.
        after = re.match(
            r"[^)]{0,85}\) ((?:[A-Za-z.]+ \d+, )?20[12]\d .{0,115}?)(?:Statement|Consolidated|Revenues? |Operating expenses)",
            body,
            re.I,
        )
        if after:
            header += " " + after[1]
        years = [int(y) for y in re.findall(r"\b20[12]\d\b", header)]
        if not 2 <= len(years) <= 6 or max(years) > year:
            continue
        annual = re.search(r"\byears? ended|\bfiscal\b", header, re.I)
        interim = list(re.finditer(r"\b(?:months|weeks|quarters?) ended", header, re.I))
        indices = list(range(len(years)))
        if interim:
            if len(years) - 2 * len(interim) not in (2, 3):
                continue
            if all(m.start() > annual.start() for m in interim):
                indices = indices[: -2 * len(interim)]
            elif all(m.start() < annual.start() for m in interim):
                indices = indices[2 * len(interim) :]
            else:
                continue
        target = max(indices, key=years.__getitem__)
        if years[target] != year - 1 or sorted(years[j] for j in indices) != list(
            range(year - len(indices), year)
        ):
            continue
        income = amounts(
            body, r"net (?:income \(loss\)|loss \(income\)|loss|income)", len(years)
        )
        if not income:
            continue
        # Stop at net income, before cash-flow changes such as deferred revenue.
        operations = re.split(
            r"\bnet (?:income|loss)\s*[:$0-9(—–]", body, maxsplit=1, flags=re.I
        )[0]
        sales = amounts(operations, r"total (?:net )?(?:revenues?|sales)", len(years))
        if not sales:
            sales = amounts(
                operations,
                r"(?<!deferred )(?<!resource )(?<!product )(?<!service )(?:net )?(?:revenues?|sales)",
                len(years),
            )
        scale = 0.001 if unit[1].lower() == "thousands" else 1
        return dict(
            income=income[target] * scale,
            sales=sales[target] * scale if sales and sales[target] > 0 else None,
            period="FY " + str(years[target]),
        )


def extract(path, year):
    raw = gzip.open(path).read()
    text = clean(plain(raw) if ".htm." in path.name else raw.decode())
    result = financials(text, year)
    if result.get("income") is not None:
        return result
    return annual_summary(text, year)


def quarterly_years(records):
    # Recompute when a comparative quarter is revised, never before its filing.
    q = {}
    for f in sorted(records, key=lambda x: x["filed"]):
        if f["kind"] != "Q" or f["form"].startswith(("DEF", "PRE")):
            continue
        end = date.fromisoformat(f["end"])
        if f["end"] > f["filed"]:
            continue
        if not any(k in f for k in ("sales", "income")):
            continue
        q[end] = f
        dates = sorted(q)[-4:]
        if (
            len(dates) != 4
            or end not in dates
            or not all(75 <= (b - a).days <= 105 for a, b in zip(dates, dates[1:]))
        ):
            continue
        if (date.fromisoformat(f["filed"]) - dates[-1]).days > 180:
            continue
        fields = {
            k: sum(q[d][k] for d in dates)
            for k in ("income", "sales")
            if all(k in q[d] for d in dates)
        }
        if "income" in fields:
            yield dict(
                filed=f["filed"],
                end=str(dates[-1]),
                label="SEC trailing year " + str(dates[-1]),
                accessions=list(dict.fromkeys(q[d]["acc"] for d in dates)),
                **fields
            )
