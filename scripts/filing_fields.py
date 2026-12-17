"""Conservative extraction of USD offering terms and financial statement columns."""

import re
from datetime import date

BANKS = {
    "Goldman Sachs": "Goldman Sachs & Co",
    "Morgan Stanley": "Morgan Stanley & Co",
    "J.P. Morgan": "JP Morgan (JPM)",
    "BofA Securities": "Bank of America-Merrill Lynch (BOA-Merrill)",
    "Citigroup": "Citigroup",
    "Citi": "Citigroup",
    "Jefferies": "Jefferies & Co Inc",
    "Barclays": "Barclays Capital",
    "Credit Suisse": "Credit Suisse",
    "Piper Sandler": "Piper-Sandler",
    "Cowen": "Cowen",
    "Guggenheim": "Guggenheim Securities",
    "Deutsche Bank": "Deutsche Bank Securities Corp",
    "Roth Capital": "Roth Capital Partners Inc",
    "Stifel": "Stifel Nicolaus & Co Inc",
    "Aegis Capital": "Aegis Capital",
    "ThinkEquity": "Thinkequity Partners LLC",
    "EF Hutton": "EF Hutton & Co Inc (EFH)",
    "Maxim Group": "Maxim Group LLC",
    "Boustead Securities": "Boustead Securities",
    "Network 1 Financial": "Network 1 Financial Securities",
    "BMO Capital": "BMO Capital Markets",
    "Cantor Fitzgerald": "Cantor, Fitzgerald & Co., Inc.",
    "Needham & Company": "Needham & Co Inc",
    "H.C. Wainwright": "HC Wainwright & Co Inc",
    "Univest Securities": "Univest Securities",
    "The Benchmark Company": "The Benchmark Company",
    "RBC Capital Markets": "RBC Capital Markets",
    "Dawson James": "Dawson James Securities",
    "Revere Securities": "Revere Securities",
    "US Tiger Securities": "US Tiger Securities",
    "WestPark Capital": "WestPark Capital",
    "Craft Capital": "Craft Capital",
    "Kingswood Capital": "Kingswood Capital",
    "Spartan Capital": "Spartan Capital",
    "D. Boral Capital": "D. Boral Capital",
    "Cathay Securities": "Cathay Securities",
    "Lake Street Capital": "Lake Street Capital",
}
BANK = re.compile(r"\b(?:" + "|".join(map(re.escape, BANKS)) + r")\b")
RANGE = re.compile(
    r"(?:offering price|price to (?:the )?public).{0,110}?(?:between|from) (?:US)?\$\s*([\d.]+) (?:and|to) (?:US)?\$\s*([\d.]+)",
    re.I,
)
SHARES = re.compile(
    r"\b([1-9]\d{0,2}(?: *, *\d *\d *\d){1,3}) (?:shares|American Depositary Shares|ADSs|(?:Class A )?(?:Ordinary|Common) Shares)\b",
    re.I,
)
FEE = re.compile(
    r"underwriting discounts?(?: and commissions?)?\s*(?:\(\d\))?\s*\$?\s*(\d+\.\d+)",
    re.I,
)


def clean(text):
    return " ".join(re.sub(r"\.{3,}|[\u200b\ufeff]", " ", text).split())


def cover_count(cover):
    """Use the headline total, before any breakdown of primary and secondary shares."""
    shares = SHARES.search(cover)
    if not shares:
        return None

    def count(match):
        return int(re.sub(r"\D", "", match[1]))

    tail = cover[shares.end() :]
    if re.match(r" (?:of common stock )?underlying", tail, re.I):
        return None
    secondary = SHARES.search(tail)
    if (
        secondary
        and re.fullmatch(r" by the Company ", tail[: secondary.start()], re.I)
        and re.match(r" by the selling", tail[secondary.end() :], re.I)
    ):
        return count(shares) + count(secondary)
    return count(shares)


POST_OFFER = re.compile(
    r"(?<!class [a-z] )\b(?:common stock|ordinary shares|common shares) "
    r"(?:to be )?(?:issued and )?outstanding (?:immediately )?"
    r"(?:after|following) (?:this|the) offering(?: and the private placement)?"
    r"[ :]*([1-9]\d{0,2}(?:,\d{3}){1,3})\b(?!,\d)",
    re.I,
)


def terms(text, offer, ranks, year):
    cover = text[:9000]
    result = {}
    outstanding = POST_OFFER.search(text)
    if outstanding:
        result["outstanding"] = int(outstanding[1].replace(",", ""))
    if re.search(
        r"\b(?:dutch auction|auction-based offering|auction process)\b", cover, re.I
    ):
        result["method"] = "Auction"
    if (
        re.search(r"\bclass [a-z]\b", cover, re.I)
        and re.search(r"\b(?:one|1) vote per share\b", cover, re.I)
        and re.search(
            r"\b(?:two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|[2-9]|\d{2,}) votes per share\b",
            cover,
            re.I,
        )
    ):
        result["unequal"] = True
    if re.search(r"\b(?:units,? (?:each )?consisting|each unit consists)", cover, re.I):
        result["unit"] = True
    elif sold := cover_count(cover[:2700]):
        result["sold"] = sold
    if re.search(r"best[- ]efforts (?:basis|offering)", cover, re.I):
        result["best"] = True
    fee = FEE.search(cover)
    if fee and offer and 0 < float(fee[1]) / offer < 0.18:
        result["fee"] = round(float(fee[1]) / offer, 5)
    # Look only at the syndicate on the cover after the pricing table.
    marker = re.search(
        r"underwriting discounts?|proceeds to us|price to (?:the )?public", cover, re.I
    )
    if marker:
        block = cover[marker.start() :].split("TABLE OF CONTENTS")[0]
        match = BANK.search(block[:3200])
        if match:
            name = BANKS[match[0]]
            result["lead"] = name
            column = "Rank2122" if year <= 2022 else f"Rank{min(year, 2025) % 100}"
            score = ranks.get(name, {}).get(column)
            if (
                score is not None
                and str(score).replace(".", "").isdigit()
                and float(score) > 0
            ):
                result["rank"] = float(score)
    return result


def preliminary(text):
    match = RANGE.search(text[:12500])
    if not match:
        return {}
    low, high = [float(v.rstrip(".")) for v in match.groups()]
    if not 0 < low <= high <= 1000:
        return {}
    result = {"low": low, "high": high}
    # Fee tables and capitalisation notes often precede the actual cover.
    prefix = text[: match.start()]
    cover = re.split(
        r"preliminary prospectus|subject to completion", prefix, flags=re.I
    )[-1]
    if len(cover) == len(prefix):
        cover = prefix[-1600:]
    if proposed := cover_count(cover):
        result["proposed"] = proposed
    return result


# Match summary income statements with explicit year and interim headers.
NUMBER = r"(?:\(\s*)?\d[\d,]*(?:\.\d+)?(?:\s*\))?|[—–]"


def amounts(text, label, n):
    match = re.search(
        r"(?<!cost of )(?<!costs of )(?<!of )\b" + label + r"\s*:?\s*(?=\$|[0-9(—–])",
        text,
        re.I,
    )
    if not match:
        return
    tail = text[match.end() :]
    values = []
    for _ in range(n):
        token = re.match(r"\s*\$?\s*(" + NUMBER + r")(?=\s|$)", tail)
        if not token:
            return
        raw = token[1]
        tail = tail[token.end() :]
        value = raw.replace(",", "").replace(" ", "")
        if value in ("—", "–"):
            values.append(0.0)
        elif value.startswith("(") and value.endswith(")"):
            values.append(-float(value[1:-1]))
        elif "(" in value or ")" in value:
            return
        else:
            values.append(float(value))
    if re.match(r"\s*\$?\s*[0-9]", tail):
        return
    return values


def financials(text, year):
    for match in re.finditer(r"\b(?:in )?(thousands|millions)\b", text, re.I):
        header = text[max(0, match.start() - 220) : match.start()]
        end = match.end()
        after = re.match(r"[^)]{0,85}\) ((?:20[12]\d ){2,5})", text[end:])
        if after:
            header += " " + after[1]
            end += after.end()
        if "year" not in header.lower() or re.search(
            "RMB|HK\\$|EUR|pro forma|estimated|successor|predecessor", header, re.I
        ):
            continue
        years = [int(v) for v in re.findall(r"\b20[12]\d\b", header)]
        if len(years) < 2 or len(years) > 5 or max(years) > year:
            continue
        interim = re.search(r"(?:Three|Six|Nine) Months Ended", header, re.I)
        if interim:
            if len(years) < 4:
                continue
            offset = (
                0 if interim.start() < header.lower().find("year") else len(years) - 2
            )
            pair = [offset, offset + 1]
            annual = [i for i in range(len(years)) if i not in pair]
            latest = max(pair, key=years.__getitem__)
            prior = min(pair, key=years.__getitem__)
            if (
                years[latest] != years[prior] + 1
                or max(years[i] for i in annual) != years[prior]
            ):
                continue
            indices = [max(annual, key=years.__getitem__), latest, prior]
        else:
            if len(set(years)) != len(years) or max(years) != year - 1:
                continue
            indices = [years.index(max(years))]
        if years[indices[0]] < year - 2:
            continue
        body = text[end : end + 3100]
        if "$" not in body or re.search(r"RMB|HK\$|€|¥", body[:500]):
            continue
        scale = 0.001 if match[1].lower() == "thousands" else 1
        output = {}
        for key, label in [
            ("sales", r"(?:total )?(?:net )?(?:revenue[s]?|sales)"),
            ("income", r"net (?:income \(loss\)|loss \(income\)|income|loss)"),
            (
                "op",
                r"(?:income \(loss\) from operations|operating (?:income \(loss\)|loss|income|profit)|(?:loss|income) from operations)",
            ),
        ]:
            vals = amounts(body, label, len(years))
            if vals is None:
                continue
            amount = vals[indices[0]]
            if interim:
                amount += vals[latest] - vals[prior]
            output[key] = round(amount * scale, 5)
        if "sales" in output and 0 <= output["sales"] < 200000:
            output["period"] = "LTM" if interim else "FY"
            return output
    if re.search(
        r"we have (?:not (?:yet )?generated any revenue(?:s)?|generated no revenue(?:s)?) (?:to date|since inception|from operations)",
        text,
        re.I,
    ):
        return {"sales": 0, "period": "Pre-revenue"}
    return {}
