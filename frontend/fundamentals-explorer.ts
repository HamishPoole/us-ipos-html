// Fundamentals explorer (wireframe). Opened from the price chart's pinned
// hover box with ?t=TICKER&d=LISTING_DATE&s=SESSION, it lays out one IPO's SEC
// figures like the Light & Wonder workbook: one tab per sheet.
import { json } from "./archive";
import { $, esc } from "./charts";
import trackerUrl from "../data/tracker.json?url";

type Listing = {
  t: string;
  c: string;
  d: string;
  sec: string;
  group: string;
  industry: string;
  subIndustry: string;
  gics: string;
};
type Path = {
  start: number;
  shares: number | null;
  shareUpdates?: [string, number, string][];
  known: string;
  closes: (number | null)[];
};
type Book = { dates: string[]; stocks: Record<string, Path> };
type Filing = {
  kind: "FY" | "Q" | "Balance";
  end: string;
  filed: string;
  form: string;
} & Record<string, number | string | undefined>;
/** One fiscal year: the latest reported value of each field. */
type Year = {
  end: string;
  firstFiled: string;
  values: Record<string, number>;
  balance: Record<string, number>;
};

const params = new URLSearchParams(location.search);
const ticker = params.get("t") ?? "";
const listed = params.get("d") ?? "";
const requestedSession = Number(params.get("s") ?? NaN);

// The "More pages" menu closes on Escape or a click elsewhere, as on the tracker.
const navMore = document.querySelector<HTMLDetailsElement>(".nav-more");
document.addEventListener("click", (e) => {
  if (navMore && !navMore.contains(e.target as Node)) navMore.open = false;
});

const [tracker, book, financials] = await Promise.all([
  fetch(trackerUrl).then((r) => r.json() as Promise<{ rows: Listing[] }>),
  json<Book>("./lab/path-earnings.gz", true),
  json<Record<string, Filing[]>>("./lab/financials.gz", true),
]).catch(() => {
  $("#title").textContent = "Fundamentals unavailable";
  throw new Error("archives");
});
const row = tracker.rows.find(
  (r) => r.t === ticker && (!listed || r.d === listed),
);
if (!row) {
  $("#title").textContent = ticker
    ? `${ticker} is not in the tracker`
    : "No IPO chosen";
  $("#lede").textContent =
    "Open the explorer from the price chart's hover box.";
  throw new Error("unknown listing");
}
($("#back") as unknown as HTMLAnchorElement).href =
  `index.html?ticker=${encodeURIComponent(row.t)}`;
document.title = `${row.t} · Fundamentals explorer`;

// ---------- the session the explorer was opened at
const path = book.stocks[row.t + "@" + row.d];
let session = Number.isFinite(requestedSession) ? requestedSession : 0;
if (path) {
  session = Math.max(0, Math.min(session, path.closes.length - 1));
  while (session > 0 && path.closes[session] == null) session--;
}
const day: string | undefined = path
  ? book.dates[path.start + session]
  : undefined;
const close = path?.closes[session] ?? null;
let shares = path && day && day >= path.known ? path.shares : null;
for (const [filed, count] of path?.shareUpdates ?? []) {
  if (!day || filed > day) break;
  shares = count;
}
const cap = shares && close ? shares * close : null;

// ---------- statements: fiscal years with the latest value of each field
const filings = financials[row.t] ?? [];
function years(asOf?: string): Year[] {
  const usable = filings.filter((f) => !asOf || f.filed <= asOf);
  const merge = (rows: Filing[]) => {
    const values: Record<string, number> = {};
    for (const f of [...rows].sort((a, b) => a.filed.localeCompare(b.filed)))
      for (const [k, v] of Object.entries(f))
        if (typeof v === "number" && k !== "cik") values[k] = v;
    return values;
  };
  const ends = [
    ...new Set(usable.filter((f) => f.kind === "FY").map((f) => f.end)),
  ]
    .sort()
    .slice(-5);
  return ends.map((end) => {
    const annual = usable.filter((f) => f.kind === "FY" && f.end === end);
    // Balance sheets dated within a fortnight of the fiscal year end.
    const near = usable.filter(
      (f) =>
        f.kind === "Balance" &&
        Math.abs(Date.parse(f.end) - Date.parse(end)) <= 15 * 864e5,
    );
    return {
      end,
      firstFiled: annual.map((f) => f.filed).sort()[0],
      values: merge(annual),
      balance: merge(near),
    };
  });
}

// ---------- formatting
const money = (v: number | null) =>
  v == null
    ? null
    : (v < 0 ? "−" : "") +
      Math.abs(v).toLocaleString("en-US", {
        maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0,
      });
const percent = (v: number | null) =>
  v == null || !Number.isFinite(v)
    ? null
    : (v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(1) + "%";
const times = (v: number | null) =>
  v == null || !Number.isFinite(v) ? null : v.toFixed(1) + "×";
const perShare = (v: number | null) =>
  v == null ? null : (v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
const ratio = (a?: number, b?: number) =>
  a == null || b == null || b === 0 ? null : a / b;

type Get = (y: Year, prior?: Year) => number | null;
/** [label, value, format, style]; a null value getter marks a line not yet sourced. */
type Line =
  | [string, Get | null, (v: number | null) => string | null, string?]
  | [string];
const v =
  (k: string): Get =>
  (y) =>
    y.values[k] ?? null;
const b =
  (k: string): Get =>
  (y) =>
    y.balance[k] ?? null;
const ebitda = (y: Year) =>
  y.values.operating == null || y.values.depreciation == null
    ? null
    : y.values.operating + y.values.depreciation;
const netDebt = (y: Year) =>
  y.balance.longDebt == null && y.balance.debt == null
    ? null
    : (y.balance.longDebt ?? 0) + (y.balance.debt ?? 0) - (y.balance.cash ?? 0);
const fcf = (y: Year) =>
  y.values.flow == null ? null : y.values.flow - Math.abs(y.values.capex ?? 0);
const nwc = (y: Year) =>
  y.balance.currentAssets == null || y.balance.currentLiabilities == null
    ? null
    : y.balance.currentAssets -
      (y.balance.cash ?? 0) -
      y.balance.currentLiabilities;

const SHEETS: Record<string, { name: string; lines?: Line[] }> = {
  dcf: { name: "Discounted cash flows" },
  wacc: { name: "WACC" },
  income: {
    name: "Income statement",
    lines: [
      ["Revenue"],
      ["Total revenue", v("sales"), money, "total"],
      ["Cost of revenue", null, money],
      ["Gross profit", v("gross"), money],
      ["Operating expenses"],
      ["Selling, general and administrative", v("admin"), money],
      ["Research and development", v("research"), money],
      ["Depreciation, amortisation and impairment", v("depreciation"), money],
      ["Restructuring and other", null, money],
      ["Operating income (EBIT)", v("operating"), money, "total"],
      ["Interest expense", v("interest"), money],
      ["Other income, net", null, money],
      ["Income tax expense", null, money],
      ["Net income", v("income"), money, "total"],
      ["Diluted EPS ($)", v("eps"), perShare],
      ["Ratios"],
      [
        "Gross margin",
        (y) => ratio(y.values.gross, y.values.sales),
        percent,
        "ratio",
      ],
      [
        "Operating margin",
        (y) => ratio(y.values.operating, y.values.sales),
        percent,
        "ratio",
      ],
      [
        "Net margin",
        (y) => ratio(y.values.income, y.values.sales),
        percent,
        "ratio",
      ],
      [
        "SG&A % of sales",
        (y) => ratio(y.values.admin, y.values.sales),
        percent,
        "ratio",
      ],
      [
        "R&D % of sales",
        (y) => ratio(y.values.research, y.values.sales),
        percent,
        "ratio",
      ],
    ],
  },
  balance: {
    name: "Balance sheet",
    lines: [
      ["Current assets"],
      ["Cash and cash equivalents", b("cash"), money],
      ["Receivables", b("receivables"), money],
      ["Inventories", b("inventory"), money],
      ["Total current assets", b("currentAssets"), money, "total"],
      ["Non-current assets"],
      ["Property and equipment, net", null, money],
      ["Goodwill", null, money],
      ["Intangible assets, net", null, money],
      ["Total assets", b("assets"), money, "total"],
      ["Liabilities"],
      ["Accounts payable", null, money],
      ["Total current liabilities", b("currentLiabilities"), money, "total"],
      ["Current portion of debt", b("debt"), money],
      ["Long-term debt", b("longDebt"), money],
      ["Total liabilities", b("liabilities"), money, "total"],
      ["Total stockholders’ equity", b("equity"), money, "total"],
      ["Shares outstanding (m)", b("shares"), money],
      ["Working capital"],
      [
        "Operating NWC (current assets − cash − current liabilities)",
        nwc,
        money,
        "ratio",
      ],
      [
        "Change in NWC",
        (y, p) =>
          p && nwc(y) != null && nwc(p) != null ? nwc(y)! - nwc(p)! : null,
        money,
        "ratio",
      ],
    ],
  },
  cashflow: {
    name: "Cash flow",
    lines: [
      ["Operating activities"],
      ["Net income", v("income"), money],
      ["Depreciation, amortisation and impairment", v("depreciation"), money],
      ["Stock-based compensation", v("sbc"), money],
      ["Change in working capital", null, money],
      ["Net cash from operating activities", v("flow"), money, "total"],
      ["Investing activities"],
      [
        "Capital expenditures",
        (y) => (y.values.capex == null ? null : -Math.abs(y.values.capex)),
        money,
      ],
      ["Acquisitions", null, money],
      ["Net cash from investing activities", v("investing"), money, "total"],
      ["Financing activities"],
      ["Debt issued and repaid", null, money],
      ["Share buybacks", null, money],
      ["Net cash from financing activities", v("financing"), money, "total"],
      ["Free cash flow (operating cash flow − capex)", fcf, money, "ratio"],
    ],
  },
  kpis: {
    name: "KPIs",
    lines: [
      ["Revenue", v("sales"), money, "total"],
      [
        "Revenue growth",
        (y, p) =>
          p
            ? ratio(
                (y.values.sales ?? NaN) - (p.values.sales ?? NaN),
                p.values.sales,
              )
            : null,
        percent,
      ],
      ["Gross margin", (y) => ratio(y.values.gross, y.values.sales), percent],
      ["EBITDA (operating income + D&A)", ebitda, money],
      [
        "EBITDA margin",
        (y) => ratio(ebitda(y) ?? undefined, y.values.sales),
        percent,
      ],
      [
        "Operating margin",
        (y) => ratio(y.values.operating, y.values.sales),
        percent,
      ],
      ["Net margin", (y) => ratio(y.values.income, y.values.sales), percent],
      ["Operating cash flow", v("flow"), money],
      [
        "Capital expenditures",
        (y) => (y.values.capex == null ? null : -Math.abs(y.values.capex)),
        money,
      ],
      ["Free cash flow", fcf, money],
      [
        "FCF margin",
        (y) => ratio(fcf(y) ?? undefined, y.values.sales),
        percent,
      ],
      ["Net debt", netDebt, money],
      [
        "Net debt ÷ EBITDA",
        (y) => ratio(netDebt(y) ?? undefined, ebitda(y) ?? undefined),
        times,
      ],
      [
        "Interest coverage (EBITDA ÷ interest)",
        (y) =>
          ratio(
            ebitda(y) ?? undefined,
            y.values.interest ? Math.abs(y.values.interest) : undefined,
          ),
        times,
      ],
      [
        "Return on equity",
        (y) => ratio(y.values.income, y.balance.equity),
        percent,
      ],
    ],
  },
  catalysts: { name: "Catalyst calendar" },
};

// ---------- page furniture
const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(m) - 1]} ${y}`;
};
const dayText = day ? ` (${longDate(day)})` : "";
const sessionText = session === 0 ? "the listing day" : `session ${session}`;
$("#title").textContent = `${row.t} · ${row.c}`;
$("#lede").textContent =
  `Listed ${longDate(row.d)}. Opened at ${sessionText}${dayText}, the point you pinned on the price chart.`;
$("#asofShort").textContent = sessionText + dayText;
const fact = (label: string, value: string) =>
  `<div><div class="l">${label}</div><div class="v">${value}</div></div>`;
$("#facts").innerHTML = [
  fact(
    "As of",
    `${sessionText}${day ? `<small>${longDate(day)}</small>` : ""}`,
  ),
  fact("Close", close == null ? "–" : "$" + close.toFixed(2)),
  fact(
    "Est. market cap",
    cap == null ? "Not available" : "$" + money(cap) + "m",
  ),
  fact(
    "GICS",
    `${esc(row.sec || "–")}<small>${esc(row.subIndustry || "")}</small>`,
  ),
  fact(
    "SEC filings",
    `${filings.length}<small>${years().length} fiscal years</small>`,
  ),
].join("");

const tabs = document.querySelector<HTMLElement>(".fx-tabs")!;
tabs.innerHTML = Object.entries(SHEETS)
  .map(
    ([key, s]) =>
      `<button type="button" role="tab" data-sheet="${key}">${s.name}</button>`,
  )
  .join("");
const pointInTime = $("#pointInTime");

function table(lines: Line[], list: Year[]) {
  const asOf = day ?? "9999";
  const head = list
    .map(
      (y) =>
        `<th scope="col"${y.firstFiled > asOf ? ' class="later" title="First filed after the pinned session"' : ""}>FY ${y.end.slice(0, 4)}<small>${y.end}</small></th>`,
    )
    .join("");
  const body = lines
    .map((line) => {
      if (line.length === 1)
        return `<tr class="section"><th scope="row" colspan="${list.length + 1}">${esc(line[0])}</th></tr>`;
      const [label, get, format, style = ""] = line;
      const cells = list
        .map((y, i) => {
          if (!get)
            return '<td class="todo" title="Not in the SEC extract yet"></td>';
          const text = format(get(y, list[i - 1]));
          return text == null ? '<td class="na">–</td>' : `<td>${text}</td>`;
        })
        .join("");
      return `<tr class="${style}${get ? "" : " missing"}"><th scope="row">${esc(label)}</th>${cells}</tr>`;
    })
    .join("");
  const key = `<p class="fx-key"><span><i class="hatch"></i>Not in the SEC extract yet</span><span><i class="later">FY</i>First filed after the pinned session</span><span>– Not reported</span></p>`;
  return `${key}<div class="fx-scroll"><table class="fx-table"><thead><tr><th scope="col">US$ millions</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const box = (label: string, note = "") =>
  `<div class="fx-placeholder"><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ""}</div>`;

function dcf(list: Year[]) {
  const last = list[list.length - 1];
  const base = last ? Number(last.end.slice(0, 4)) : new Date().getFullYear();
  const future = [1, 2, 3, 4].map((n) => `FY ${base + n}E`);
  const peers = tracker.rows
    .filter((r) => r !== row && row!.gics && r.gics === row!.gics)
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.d) - Date.parse(row!.d)) -
        Math.abs(Date.parse(b.d) - Date.parse(row!.d)),
    )
    .slice(0, 6);
  const rows = [
    "Revenue",
    "Revenue growth",
    "EBIT",
    "EBIT margin",
    "Taxes (% of EBIT)",
    "D&A",
    "Capex",
    "Change in NWC",
    "Unlevered free cash flow",
    "Present value of FCF",
  ];
  return `<p class="fx-wire">Wireframe · projections, terminal value and the implied price are placeholders for the model.</p>
  <div class="fx-dcf">
    <div><h3>Assumptions</h3>${["Revenue growth", "EBIT margin", "Tax rate (% of EBIT)", "D&A % of sales", "Capex % of sales", "NWC % of sales", "Terminal growth", "WACC (from the WACC tab)"].map((l) => `<label>${l}<input disabled placeholder="historical average" /></label>`).join("")}</div>
    <div><h3>Projection</h3><div class="fx-scroll"><table class="fx-table"><thead><tr><th>US$ millions</th>${list
      .slice(-2)
      .map((y) => `<th>FY ${y.end.slice(0, 4)}</th>`)
      .join(
        "",
      )}${future.map((f) => `<th class="est">${f}</th>`).join("")}</tr></thead><tbody>${rows
      .map(
        (l) =>
          `<tr><th scope="row">${l}</th>${list
            .slice(-2)
            .map(
              (y) =>
                `<td>${l === "Revenue" ? (money(y.values.sales ?? null) ?? "–") : l === "EBIT" ? (money(y.values.operating ?? null) ?? "–") : "–"}</td>`,
            )
            .join(
              "",
            )}${future.map(() => '<td class="todo"></td>').join("")}</tr>`,
      )
      .join("")}</tbody></table></div></div>
  </div>
  <h3>Valuation</h3>
  <div class="fx-outputs">${box("Enterprise value", "PV of FCF + PV of terminal value")}${box("+ Cash", money(last?.balance.cash ?? null) ?? "")}${box("− Debt", last && (last.balance.longDebt != null || last.balance.debt != null) ? money((last.balance.longDebt ?? 0) + (last.balance.debt ?? 0))! : "not reported")}${box("Equity value")}${box("Implied share price", close == null ? "" : `vs $${close.toFixed(2)} at ${sessionText}`)}</div>
  <h3>Peer comparison <small>same GICS sub-industry</small></h3>
  <div class="fx-scroll"><table class="fx-table"><thead><tr><th>Peer</th>${["Revenue", "EBITDA", "EV/EBITDA", "Market cap", "EV", "P/S", "P/E", "PEG"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${[
    row!,
    ...peers,
  ]
    .map(
      (p) =>
        `<tr${p === row ? ' class="total"' : ""}><th scope="row"><a href="fundamentals-explorer.html?t=${encodeURIComponent(p.t)}&d=${p.d}&s=${session}">${esc(p.t)}</a> <small>${esc(p.c)}</small></th>${Array(8).fill('<td class="todo"></td>').join("")}</tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function wacc(list: Year[]) {
  const last = list[list.length - 1];
  const lines: [string, string | null, string][] = [
    ["Tax rate", null, "Income statement"],
    ["Risk-free rate (10-year Treasury)", null, "FRED"],
    ["Beta", null, "Price history against the S&P 500"],
    ["Market risk premium", null, "Assumption"],
    ["Cost of equity (CAPM)", null, "Risk-free + beta × premium"],
    [
      "Debt",
      last
        ? money((last.balance.longDebt ?? 0) + (last.balance.debt ?? 0))
        : null,
      "Balance sheet",
    ],
    [
      "Interest expense (latest year)",
      last ? money(last.values.interest ?? null) : null,
      "Income statement",
    ],
    [
      "Cost of debt",
      last && last.values.interest != null
        ? percent(
            ratio(
              Math.abs(last.values.interest),
              (last.balance.longDebt ?? 0) + (last.balance.debt ?? 0),
            ),
          )
        : null,
      "Interest ÷ debt",
    ],
    [
      "Total equity (latest year)",
      last ? money(last.balance.equity ?? null) : null,
      "Balance sheet",
    ],
    ["Debt weight", null, "Debt ÷ (debt + equity)"],
    ["Equity weight", null, "Equity ÷ (debt + equity)"],
    ["WACC", null, "Weighted cost of equity and after-tax debt"],
  ];
  return `<p class="fx-wire">Wireframe · balance-sheet inputs are filled; market inputs and the WACC are placeholders.</p>
  <table class="fx-table fx-narrow"><thead><tr><th>Line item</th><th>Value</th><th>Source</th></tr></thead><tbody>${lines
    .map(
      ([l, value, src]) =>
        `<tr${l === "WACC" ? ' class="total"' : ""}><th scope="row">${l}</th>${value ? `<td>${value}</td>` : '<td class="todo"></td>'}<td class="src">${src}</td></tr>`,
    )
    .join("")}</tbody></table>`;
}

function catalysts() {
  const add = (date: string, days: number) =>
    new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);
  const firstAnnual = filings
    .filter((f) => ["10-K", "20-F"].includes(f.form) && f.filed >= row!.d)
    .map((f) => f.filed)
    .sort()[0];
  const items: [string, string, string][] = [
    [row!.d, "Listing day", "Tracker"],
    [add(row!.d, 25), "Research quiet period ends (25 days)", "Typical"],
    [
      add(row!.d, 180),
      "Lock-up expiry (180 days)",
      "Typical; check the prospectus",
    ],
    ...(firstAnnual
      ? [
          [firstAnnual, "First annual report filed", "SEC"] as [
            string,
            string,
            string,
          ],
        ]
      : []),
  ];
  return `<p class="fx-wire">Wireframe · dated events so far; earnings dates and prospectus lock-up terms are to be sourced.</p>
  <table class="fx-table fx-narrow"><thead><tr><th>Date</th><th>Event</th><th>Source</th></tr></thead><tbody>${items
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(
      ([d, e, s]) =>
        `<tr${day && d <= day ? ' class="past"' : ""}><th scope="row">${d}</th><td class="l">${e}</td><td class="src">${s}</td></tr>`,
    )
    .join(
      "",
    )}<tr class="missing"><th scope="row">—</th><td class="todo"></td><td class="src">Earnings dates</td></tr></tbody></table>`;
}

function render() {
  const key = SHEETS[location.hash.slice(1)]
    ? location.hash.slice(1)
    : "income";
  tabs.querySelectorAll<HTMLElement>("button").forEach((t) => {
    t.setAttribute("aria-selected", String(t.dataset.sheet === key));
    t.tabIndex = t.dataset.sheet === key ? 0 : -1;
  });
  const list = years(pointInTime.checked ? day : undefined);
  const sheet = SHEETS[key];
  const body =
    key === "dcf"
      ? dcf(list)
      : key === "wacc"
        ? wacc(list)
        : key === "catalysts"
          ? catalysts()
          : list.length
            ? table(sheet.lines!, list)
            : `<p class="sub">No annual SEC figures for ${esc(row!.t)}${pointInTime.checked ? " filed by " + sessionText : ""}.</p>`;
  $("#sheet").innerHTML = `<h2>${sheet.name}</h2>${body}`;
}
tabs.addEventListener("click", (e) => {
  const key = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset
    .sheet;
  if (key) location.hash = key;
});
tabs.addEventListener("keydown", (e) => {
  const all = [...tabs.querySelectorAll<HTMLElement>("button")];
  const i = all.indexOf(document.activeElement as HTMLElement);
  const next =
    e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
  if (next == null || i < 0) return;
  const target = all[(next + all.length) % all.length];
  target.focus();
  location.hash = target.dataset.sheet!;
});
addEventListener("hashchange", render);
pointInTime.addEventListener("change", render);
render();
