"""Extract dated broker actions from public Market Index evening reports."""
from datetime import date, datetime, timedelta
from urllib.robotparser import RobotFileParser
from zoneinfo import ZoneInfo
import json
import re
import time
import requests
from bs4 import BeautifulSoup
from analyst_sources import cache, save

HOST = "https://www.marketindex.com.au"
LATEST = HOST + "/news/latest/evening-wrap"
INDEX = HOST + "/sitemap.xml"
NEWS = HOST + "/news-sitemap.xml"
AGENT = "IPOResearchMonitor/1.0"
SYDNEY = ZoneInfo("Australia/Sydney")
WRAP = re.compile(re.escape(HOST) + r"/news/evening-wrap-[a-z0-9-]+$")
ARCHIVE = re.compile(re.escape(HOST) + r"/news-archive/news-archive-(\d+).xml$")
ACTIONS = {
    "Upgraded": "up",
    "Downgraded": "down",
    "Retained": "main",
    "Initiated": "init",
    "Reiterated": "reit",
    "Resumed": "resume",
    "Dropped": "drop",
}


def pair(s):
    m = re.fullmatch(r"(.*?)\s*\(from\s+(.+?)\)", s, re.I)
    if not m and "(from" in s.lower():
        raise ValueError("invalid comparison")
    return (m[2], m[1]) if m else (None, s)


def price(s):
    if s in (None, "", "–", "-", "N/A", "—"):
        return None
    m = re.fullmatch(r"(?:A?\$)?([0-9]+(?:,[0-9]{3})*(?:\.\d+)?)(c)?", s)
    if not m:
        raise ValueError("invalid target")
    return float(m[1].replace(",", "")) / (100 if m[2] else 1)


def parse_report(html, names):
    soup = BeautifulSoup(html, "lxml")
    canonical = soup.select_one('link[rel="canonical"]')
    stamp = soup.select_one('meta[property="article:published_time"]')
    if not canonical or not WRAP.fullmatch(canonical.get("href", "")) or not stamp:
        raise ValueError("missing report URL or date")
    instant = datetime.fromisoformat(stamp["content"].replace("Z", "+00:00"))
    if not instant.tzinfo:
        raise ValueError("ambiguous publication time")
    day = instant.astimezone(SYDNEY).date().isoformat()
    rows = []
    issues = []
    found = 0
    for table in soup.select("table"):
        lines = [
            [" ".join(c.stripped_strings) for c in r.select("td,th")]
            for r in table.select("tr")
        ]
        if not lines or lines[0] != [
            "Company",
            "Broker",
            "Action",
            "Rating",
            "Price Target",
        ]:
            continue
        key = None
        for i, cells in enumerate(lines[1:], 1):
            found += 1
            if len(cells) != 5:
                key = None
                issues.append(f"row {i} unexpected columns")
                continue
            company, firm, kind, rating, target = cells
            if company:
                key = "ASX:" + company.split()[0]
            if not key or key not in names:
                issues.append(f"row {i} outside universe {key}")
                continue
            if kind not in ACTIONS or not firm:
                issues.append(f"row {i} unknown action {kind}")
                continue
            try:
                old, new = pair(rating)
                prior, now = map(price, pair(target))
            except ValueError as e:
                issues.append(f"row {i} {e}")
                continue
            if kind == "Retained":
                old = old or new
                if old == new and (prior is None or now is None or prior == now):
                    continue
            rows.append([day, key, firm, old, new, ACTIONS[kind], prior, now])
    if not found or len(issues) >= found:
        raise ValueError("broker table missing or unreadable")
    return dict(
        day=day, url=canonical["href"], rows=rows, issues=issues, observed=found
    )


class Reader:
    def __init__(self):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = AGENT
        self.rules = RobotFileParser()
        self.rules.parse(
            self.fetch(HOST + "/robots.txt").decode("utf-8-sig").splitlines()
        )
        self.delay = max(1, self.rules.crawl_delay(AGENT) or 0)

    def fetch(self, url):
        if not url.startswith(HOST + "/"):
            raise ValueError("invalid host")
        if url != HOST + "/robots.txt":
            if not self.rules.can_fetch(AGENT, url):
                raise PermissionError("robots exclusion")
            time.sleep(self.delay)
        res = self.session.get(url, timeout=(6, 20), allow_redirects=False)
        if res.status_code != 200:
            raise requests.HTTPError(f"HTTP {res.status_code}", response=res)
        return res.content


def links(xml, earliest):
    for entry in BeautifulSoup(xml, "xml").find_all("url"):
        loc = entry.find("loc")
        stamp = entry.find("publication_date") or entry.find("lastmod")
        if loc and WRAP.fullmatch(loc.text) and stamp and stamp.text[:10] >= earliest:
            yield stamp.text[:10], loc.text


def scrape(names, days=35, limit=25):
    folder = cache / "asx"
    folder.mkdir(exist_ok=True)
    today = datetime.now(SYDNEY).date()
    earliest = str(today - timedelta(days=days))
    reports = {p.stem: json.loads(p.read_text()) for p in folder.glob("*.json")}
    result = {"updated": 0, "warnings": [], "failed": []}

    def ingest(html, expected=None):
        report = parse_report(html, names)
        if expected and report["url"] != expected:
            raise ValueError("canonical URL mismatch")
        if report["day"] > str(today):
            raise ValueError("future date")
        if report["day"] < earliest:
            raise ValueError("report too old")
        previous = reports.get(report["day"])
        if (
            previous
            and report["issues"]
            and len(report["rows"]) < len(previous["rows"])
        ):
            raise ValueError("partial report would replace previous observations")
        if previous != report:
            save(folder / (report["day"] + ".json"), report)
            result["updated"] += 1
        reports[report["day"]] = report
        if report["issues"]:
            result["warnings"].append([report["day"], report["issues"]])

    reader = Reader()
    try:
        ingest(reader.fetch(LATEST))
        urls = dict(links(reader.fetch(NEWS), earliest))
        if days > 2:
            index = BeautifulSoup(reader.fetch(INDEX), "xml")
            archives = sorted(
                (int(m[1]), m[0])
                for loc in index.find_all("loc")
                if (m := ARCHIVE.fullmatch(loc.text))
            )
            if not archives:
                raise ValueError("archive sitemap missing")
            for _, url in archives[-2:]:
                for d, u in links(reader.fetch(url), earliest):
                    urls.setdefault(d, u)
        done = {r["url"] for r in reports.values()}
        pending = [
            url for _, url in sorted(urls.items(), reverse=True) if url not in done
        ]
        for url in pending[:limit]:
            try:
                ingest(reader.fetch(url), url)
            except requests.HTTPError as e:
                if e.response.status_code in (401, 403, 429):
                    raise
                result["failed"].append([url, str(e)])
            except ValueError as e:
                result["failed"].append([url, str(e)])
        result["remaining"] = max(0, len(pending) - limit)
    except (requests.RequestException, ValueError, PermissionError) as e:
        result["failed"].append(str(e))
    result["latest"] = max(reports, default=None)
    result["reports"] = len(reports)
    return result
