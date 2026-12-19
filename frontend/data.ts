import { json } from "./archive";
import { included } from "./cohort";
import { datedFacts, type Fact } from "./fundamentals";
import { enrich, type IPO, type Dataset } from "./research-model";
import {
  archive,
  esc,
  fmt,
  ratio,
  stats,
  store,
  select,
  value,
} from "./studies";
import tracker from "../data/tracker.json?url";
import research from "../data/research.json?url";

type Cell = string | number | null | undefined;
type Row = Record<string, Cell>;
type Position = {
  outstanding: number | null;
  t: string;
  n: number;
  shares: number;
  own: number | null;
  top: number;
  demand: number | null;
  retention: number | null;
  new: number | null;
  exits: number | null;
};
type History = { periods: { asof: string; date: string; rows: Position[] }[] };
const views = [
  "Fundamentals",
  "Balance sheet",
  "Cash flow",
  "IPO terms",
  "Ritter factors",
  "Ownership",
  "SEC records",
];
const $ = (id: string) => document.getElementById(id)!;
const input = (id: string) => $(id) as HTMLInputElement;
const choose = (key: string, options: string[]) =>
  options.includes(value(key)) ? value(key) : options[0];
const view = choose("view", views);
const financial = !["IPO terms", "Ritter factors", "Ownership"].includes(view);
const preIPO = financial && value("timing") === "Before each IPO";
const raw = view === "SEC records";
const period = choose("period", ["Annual", "Quarterly"]);
const history = raw || value("range") === "All periods";
const percent = (x: Cell, y: Cell) =>
  typeof x === "number" && typeof y === "number" && y > 0
    ? (100 * x) / y
    : null;
const difference = (a: Cell, b: Cell) =>
  typeof a === "number" && typeof b === "number" ? a - b : null;
const identity = (r: IPO): Row => ({
  Ticker: r.t,
  Company: r.c,
  "IPO date": r.d,
  Sector: r.sec,
  Industry: r.industry,
});
const money: Record<string, string> = {
  sales: "Revenue",
  gross: "Gross profit",
  operating: "Operating income",
  income: "Net income",
  research: "R&D",
  admin: "SG&A",
  expenses: "Operating expenses",
  interest: "Interest expense",
  eps: "Diluted EPS ($)",
  cash: "Cash",
  assets: "Assets",
  liabilities: "Liabilities",
  equity: "Equity",
  currentAssets: "Current assets",
  currentLiabilities: "Current liabilities",
  receivables: "Receivables",
  inventory: "Inventory",
  debt: "Current LT debt",
  longDebt: "Noncurrent LT debt",
  shares: "Shares (m)",
  flow: "Operating cash flow",
  capex: "Capex",
  investing: "Investing cash flow",
  financing: "Financing cash flow",
  depreciation: "D&A",
  sbc: "Stock compensation",
  year2: "Debt year 2",
  year3: "Debt year 3",
  year4: "Debt year 4",
  year5: "Debt year 5",
};
const fields = (f: Fact | undefined, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [money[k], f?.[k as keyof Fact]]));
function statements(r: IPO, records: Fact[], cutoff: string): Row[] {
  const facts = raw
    ? records.filter((x) => x.filed <= cutoff && x.end <= cutoff)
    : datedFacts(records, cutoff);
  const kind =
    view === "Balance sheet" ? "Balance" : period === "Annual" ? "FY" : "Q";
  const periods = facts.filter(
    (x) =>
      raw ||
      (x.kind === kind &&
        (view === "Cash flow"
          ? [x.flow, x.capex, x.investing, x.financing].some((n) => n != null)
          : view === "Balance sheet"
            ? [
                x.assets,
                x.cash,
                x.liabilities,
                x.equity,
                x.debt,
                x.longDebt,
                x.currentAssets,
              ].some((n) => n != null)
            : [x.sales, x.gross, x.income, x.operating, x.eps, x.expenses].some(
                (n) => n != null,
              ))),
  );
  const selected = history ? periods.slice().reverse() : periods.slice(-1);
  return (selected.length ? selected : [undefined]).map((f) => {
    const prior =
      f &&
      periods.find(
        (x) =>
          Math.abs(Date.parse(f.end) - Date.parse(x.end) - 365 * 86400000) <
          12 * 86400000,
      );
    const growth = percent(difference(f?.sales, prior?.sales), prior?.sales);
    let data: Row;
    if (raw)
      data = {
        Kind: f?.kind,
        Form: f?.form,
        CIK: f?.cik,
        Accession: f?.acc,
        ...fields(f, Object.keys(money)),
      };
    else if (view === "Balance sheet")
      data = {
        ...fields(f, ["cash", "assets", "liabilities", "equity"]),
        "Current ratio": ratio(f?.currentAssets, f?.currentLiabilities),
        "Working capital": difference(f?.currentAssets, f?.currentLiabilities),
        ...fields(f, [
          "currentAssets",
          "currentLiabilities",
          "receivables",
          "inventory",
          "debt",
          "longDebt",
          "shares",
          "year2",
          "year3",
          "year4",
          "year5",
        ]),
      };
    else if (view === "Cash flow")
      data = {
        ...fields(f, ["flow", "capex"]),
        "Free cash flow": difference(f?.flow, f?.capex),
        "FCF margin %": percent(difference(f?.flow, f?.capex), f?.sales),
        Accruals: difference(f?.income, f?.flow),
        ...fields(f, [
          "investing",
          "financing",
          "depreciation",
          "sbc",
          "income",
          "sales",
        ]),
      };
    else
      data = {
        Revenue: f?.sales,
        "Growth %": growth,
        "Gross margin %": percent(f?.gross, f?.sales),
        "Operating income": f?.operating,
        "Operating margin %": percent(f?.operating, f?.sales),
        "Net income": f?.income,
        "Net margin %": percent(f?.income, f?.sales),
        ...fields(f, [
          "eps",
          "gross",
          "expenses",
          "research",
          "admin",
          "interest",
          "sbc",
        ]),
      };
    return { ...identity(r), "Period end": f?.end, Filed: f?.filed, ...data };
  });
}
function offering(r: IPO, source: Dataset): Row {
  const x = enrich(r, source.rows[r.t + "@" + r.d], source.monthly),
    e = x.e;
  const common = {
    ...identity(r),
    Method: x.method,
    "Offer ($)": x.price,
    "Offer cap": e.cap,
  };
  return view === "IPO terms"
    ? {
        ...common,
        "Range low ($)": e.low,
        "Range high ($)": e.high,
        "Revision %": percent(x.revision, 1),
        "Sold shares": e.sold,
        Proceeds: x.proceeds,
        "First close ($)": e.close,
        "First day %": percent(e.pop, 1),
        "Lead bank": e.lead,
        "Bank rank": e.rank,
      }
    : {
        ...common,
        "Ritter screen": x.eligible ? "Yes" : "No",
        Matched: e.matched ? "Yes" : "No",
        Backing: x.backing,
        Founded: e.founded,
        Age: x.age,
        "Pre-IPO revenue": e.sales,
        "Operating income": e.op,
        "Net income": e.income,
        "Operating margin %": percent(x.margin, 1),
        "Price / sales": x.multiple,
        "Real cap": x.realCap,
        Country: e.origin,
        GICS: r.gics,
      };
}
function ownership(r: IPO, positions: Row[]): Row[] {
  return (
    positions.length
      ? history
        ? positions.slice().reverse()
        : positions.slice(-1)
      : [{} as Row]
  ).map((x) => ({
    ...identity(r),
    "Quarter end": x.date,
    Available: x.asof,
    Managers: x.n,
    "Reported shares": x.shares,
    "Shares outstanding": x.outstanding,
    "Ownership %": percent(x.own, 1),
    "Top five %": percent(x.top, 1),
    "Demand %": percent(x.demand, 1),
    "Retention %": percent(x.retention, 1),
    Entries: x.new,
    Exits: x.exits,
  }));
}
const notes: Record<string, string> = {
  Fundamentals:
    "SEC income statements. Growth compares revenue with the period ending about one year earlier. Margins divide profit by positive revenue.",
  "Balance sheet":
    "SEC balances at period end. Working capital subtracts current liabilities from current assets. The current ratio divides the same two amounts.",
  "Cash flow":
    "Free cash flow subtracts purchases of property and equipment from operating cash flow. Accruals subtract operating cash flow from net income. Quarterly data excludes cumulative year-to-date periods.",
  "IPO terms":
    "Offer details from the research snapshot. Share counts are individual shares. Revision compares offer price with the preliminary midpoint.",
  "Ritter factors":
    "Listing characteristics from the current research snapshot. The Ritter screen approximates eligibility with available fields. Historical ranks and classification can reflect later revisions.",
  Ownership:
    "Reported 13F positions available by the selected date. Counts can overlap across managers. Demand measures reported share changes and top five measures holder concentration.",
  "SEC records":
    "Each row shows the selected US GAAP fields from one filing and period. Follow an accession to EDGAR. FY and Q are duration estimates. Balance means a point-in-time observation.",
};
function csv(rows: Row[], keys: string[]) {
  const quote = (x: Cell) => {
    let s = String(x ?? "");
    if (typeof x === "string" && /^[=+@\-\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return [keys, ...rows.map((r) => keys.map((k) => r[k]))]
    .map((a) => a.map(quote).join(","))
    .join("\r\n");
}
async function init() {
  const [list, source, financials, holdings] = await Promise.all([
    json<{ rows: IPO[] }>(tracker),
    json<Dataset>(research),
    financial ? archive<Record<string, Fact[]>>("financials") : undefined,
    view === "Ownership"
      ? json<History>("./ownership/history.gz", true)
      : undefined,
  ]);
  const asof =
    /^\d{4}-\d{2}-\d{2}$/.test(value("asof")) && value("asof") <= source.cutoff
      ? value("asof")
      : source.cutoff;
  const byTicker = new Map<string, Row[]>();
  for (const p of holdings?.periods ?? []) {
    if (p.asof > asof) continue;
    for (const h of p.rows) {
      if (!byTicker.has(h.t)) byTicker.set(h.t, []);
      byTicker.get(h.t)!.push({ ...h, date: p.date, asof: p.asof });
    }
  }
  const members = new Set(value("members").split(","));
  const universe = list.rows.filter(
    (r) => r.d <= asof && (value("members") ? members.has(r.t) : included(r.t)),
  );
  const rowsFor = (r: IPO) =>
    financials
      ? statements(
          r,
          financials[r.t] ?? [],
          preIPO
            ? new Date(Date.parse(r.d) - 86400000).toISOString().slice(0, 10)
            : asof,
        )
      : holdings
        ? ownership(r, byTicker.get(r.t) ?? [])
        : [offering(r, source)];
  const rows = universe.flatMap(rowsFor);
  const tail = ["Sector", "Industry", "IPO date"];
  const keys = [
    ...Object.keys(rows[0] ?? rowsFor(list.rows[0])[0]).filter(
      (k) => !tail.includes(k),
    ),
    ...tail,
  ];
  const measure = keys
    .slice(2)
    .filter((k) => rows.some((r) => typeof r[k] === "number"));
  const dated = financial || !!holdings;
  const evidence = (r: Row) =>
    dated
      ? !!r[financial ? "Period end" : "Quarter end"]
      : r[view === "IPO terms" ? "Offer ($)" : "Pre-IPO revenue"] != null;
  const selectId = (id: string, title: string, values: string[]) =>
    select(id, title, values).replace("name=", `id="${id}" name=`);
  $("stamp").textContent = `US IPOs · Snapshot ${source.cutoff}`;
  $("settings").innerHTML =
    `<div class="filters" id="datasets">${views.map((v) => `<button data-view="${v}" aria-pressed="${v === view}">${v}</button>`).join("")}</div>
 <div class="filters"><label>Search<input id="q" type="search" value="${esc(value("q"))}" placeholder="Ticker, company or industry"></label>
 ${selectId("sector", "Sector", ["All sectors", ...new Set(universe.map((r) => r.sec).sort())])}
 ${financial && !raw && view !== "Balance sheet" ? selectId("period", "Period", ["Annual", "Quarterly"]) : ""}
 ${dated && !raw ? selectId("range", "History", ["Latest per IPO", "All periods"]) : ""}
 ${financial ? selectId("timing", "Filing cutoff", ["As of date", "Before each IPO"]) : ""}
 <label>As of<input id="asof" type="date" max="${source.cutoff}" value="${asof}"></label>
 ${selectId("coverage", "Coverage", ["All listings", "With data", "Missing data"])}
 <a href="data.html">Reset</a></div>
 <details ${value("metric") ? "open" : ""}><summary>Filter by value</summary><div class="filters">${selectId("metric", "Field", ["Any field", ...measure])}
 <label>Minimum<input id="min" type="number" step="any" value="${esc(value("min"))}"></label><label>Maximum<input id="max" type="number" step="any" value="${esc(value("max"))}"></label></div></details>`;
  $("lab").innerHTML =
    `<div id="coverageStats"></div><section class="card"><div class="filters"><h2>${view}</h2><button id="download">Export CSV</button><button id="sync">Use across tabs</button><a id="strategy">Strategy Lab ↗</a></div>
 <p class="sub">${notes[view]} ${financial && !raw ? "Latest disclosed value per field through the cutoff, excluding proxy statements. Filed shows the last update for each period. Click a period to inspect its SEC records." : ""} ${!dated ? "The date limits listings only." : ""} ${preIPO ? "Only filings dated strictly before each IPO are included." : ""} ${holdings ? "" : "Dollar amounts in USD millions unless marked ($)."} Dashes indicate missing values.</p>
 <div id="table" class="scroll"></div><div class="filters"><button id="prev">Previous</button><span id="count"></span><button id="next">Next</button></div></section>`;

  const params = new URLSearchParams(location.search);
  if (value("members") || (raw && value("end"))) {
    const note = document.createElement("p");
    note.className = "sub";
    note.textContent = value("members")
      ? "This link uses a fixed cohort. Reset to see the full universe."
      : "Showing SEC records for " +
        value("end") +
        ". Change the search to inspect other periods.";
    $("settings").append(note);
  }

  const navigate = (k: string, v: string) => {
    if (k === "view" || k === "period")
      for (const key of ["metric", "min", "max", "sort", "dir", "end"])
        params.delete(key);
    params.set(k, v);
    location.search = params.toString();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-view]"))
    b.onclick = () => navigate("view", b.dataset.view!);
  for (const key of ["period", "asof", "range", "timing"])
    if ($(key))
      input(key).onchange = () => {
        if (input(key).reportValidity()) navigate(key, input(key).value);
      };
  $("theme").onclick = () =>
    (document.documentElement.dataset.theme =
      getComputedStyle(document.documentElement).colorScheme === "dark"
        ? "light"
        : "dark");
  let sort = keys.includes(value("sort")) ? value("sort") : "Ticker",
    desc = value("dir") === "desc",
    page = 0,
    filtered: Row[] = [];
  const size = 50;
  const format = (r: Row, k: string) => {
    const x = r[k];
    if (x == null || x === "") return "–";
    if (k === "Ticker" && holdings)
      return `<a href="ownership.html?t=${encodeURIComponent(x)}&amp;quarter=${r["Quarter end"] ?? ""}">${esc(x)}</a>`;
    if (k === "Ticker")
      return `<a href="company.html?t=${encodeURIComponent(x)}&amp;asof=${asof}">${esc(x)}</a>`;
    if (k === "Period end" && !raw)
      return `<a href="data.html?view=SEC+records&amp;q=${encodeURIComponent(String(r.Ticker))}&amp;end=${x}&amp;asof=${asof}${preIPO ? "&amp;timing=Before+each+IPO" : ""}">${x}</a>`;
    if (k === "Accession")
      return `<a target="_blank" rel="noopener" href="https://www.sec.gov/Archives/edgar/data/${r.CIK}/${String(x).replaceAll("-", "")}/${x}-index.html">${esc(x)}</a>`;
    return typeof x === "number" && k !== "CIK" && k !== "Founded"
      ? x !== 0 && Math.abs(x) < 0.005
        ? String(+x.toPrecision(3))
        : fmt(x)
      : esc(x);
  };
  function draw() {
    const start = page * size,
      end = Math.min(filtered.length, start + size);
    $("table").innerHTML =
      `<table><thead><tr>${keys.map((k, i) => `<th aria-sort="${sort === k ? (desc ? "descending" : "ascending") : "none"}"><button data-col="${i}">${esc(k)}${sort === k ? (desc ? " ↓" : " ↑") : ""}</button></th>`).join("")}</tr></thead><tbody>${
        filtered
          .slice(start, end)
          .map(
            (r) =>
              `<tr>${keys.map((k) => `<td>${format(r, k)}</td>`).join("")}</tr>`,
          )
          .join("") ||
        `<tr><td colspan="${keys.length}">No matching observations. Try a broader filter.</td></tr>`
      }</tbody></table>`;
    $("table").scrollTop = 0;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-col]"))
      b.onclick = () => {
        const k = keys[Number(b.dataset.col)];
        desc = sort === k ? !desc : measure.includes(k);
        sort = k;
        refresh();
      };
    $("count").textContent =
      `${filtered.length ? start + 1 : 0}–${end} of ${filtered.length} rows`;
    input("prev").disabled = page === 0;
    input("next").disabled = end >= filtered.length;
  }
  function refresh() {
    const q = input("q").value.trim().toLowerCase(),
      sector = input("sector").value,
      metric = input("metric").value,
      coverage = input("coverage").value;
    const min = input("min").valueAsNumber,
      max = input("max").valueAsNumber;
    const exact = raw && params.has("end");
    filtered = rows
      .filter((r) => {
        if (
          exact &&
          (r["Period end"] !== params.get("end") ||
            String(r.Ticker).toLowerCase() !== q)
        )
          return false;
        if (
          q &&
          ![r.Ticker, r.Company, r.Industry].some((x) =>
            String(x).toLowerCase().includes(q),
          )
        )
          return false;
        if (sector !== "All sectors" && sector !== r.Sector) return false;
        if (
          coverage !== "All listings" &&
          evidence(r) !== (coverage === "With data")
        )
          return false;
        const n = r[metric];
        return (
          metric === "Any field" ||
          (typeof n === "number" && !(n < min || n > max))
        );
      })
      .sort((a, b) => {
        const x = a[sort],
          y = b[sort];
        if (x == null || y == null)
          return Number(x == null) - Number(y == null);
        return (
          (desc ? -1 : 1) *
          (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y)))
        );
      });
    const tickers = [...new Set(filtered.map((x) => String(x.Ticker)))];
    const count = new Set(filtered.filter(evidence).map((x) => x.Ticker)).size;
    const label = dated
      ? "With records"
      : view === "IPO terms"
        ? "With offer price"
        : "With pre-IPO revenue";
    $("coverageStats").innerHTML = stats({
      Listings: tickers.length,
      [label]: count,
      Missing: tickers.length - count,
      Rows: filtered.length,
      "As of": asof,
    });
    for (const key of ["q", "sector", "coverage", "metric", "min", "max"]) {
      const e = input(key);
      if (e.value && (!(e instanceof HTMLSelectElement) || e.selectedIndex > 0))
        params.set(key, e.value);
      else params.delete(key);
    }
    params.set("sort", sort);
    params.set("dir", desc ? "desc" : "asc");
    window.history.replaceState(null, "", "?" + params.toString());
    $("sync").onclick = () => {
      store("active", tickers);
      location.reload();
    };
    input("sync").disabled = input("download").disabled = !tickers.length;
    const strategy = $("strategy") as HTMLAnchorElement;
    strategy.href =
      "strategy.html?" +
      new URLSearchParams({ members: tickers.join(",") || "-", asof });
    strategy.hidden = !tickers.length;
    page = 0;
    draw();
  }
  for (const key of ["q", "sector", "coverage", "metric", "min", "max"])
    input(key).oninput = () => {
      if (key === "q") params.delete("end");
      refresh();
    };
  $("prev").onclick = () => {
    page--;
    draw();
  };
  $("next").onclick = () => {
    page++;
    draw();
  };
  $("download").onclick = () => {
    const a = document.createElement("a");
    const out = filtered.map((r) => ({
      "Filing cutoff": preIPO ? "Before each IPO" : dated ? asof : "Snapshot",
      "Currency units": holdings ? "" : "USD millions except per-share ($)",
      ...r,
      "As of": asof,
      Dataset: view,
      "Period basis":
        !raw && financial && view !== "Balance sheet" ? period : "",
    }));
    a.href = URL.createObjectURL(
      new Blob(
        [
          "\uFEFF",
          csv(out, [
            ...keys,
            "As of",
            "Dataset",
            "Period basis",
            "Filing cutoff",
            "Currency units",
          ]),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    a.download = `IPO-${view}-${asof}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  refresh();
}
init().catch((e) => {
  console.error(e);
  $("lab").textContent = "Data unavailable. " + e.message;
});
