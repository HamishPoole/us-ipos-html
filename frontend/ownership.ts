import { included } from "./cohort";
import { json } from "./archive";
import { $, esc, pct, median } from "./charts";
import { curve, grid, statistic } from "./research-charts";
import {
  enrich,
  numeric,
  quantile,
  type IPO,
  type Dataset,
  type Value,
  type Listing,
} from "./research-model";
import trackerUrl from "../data/tracker.json?url";
import researchUrl from "../data/research.json?url";

type Observation = {
  t: string;
  n: number;
  shares: number;
  outstanding: number | null;
  change: Value;
  source: string | null;
  own: Value;
  delta: Value;
  growth: Value;
  new: Value;
  exits: Value;
  retention: Value;
  demand: Value;
  streak: Value;
  top: number;
  hhi: number;
  effective: number;
  largest: number;
  leader: string;
  tenure: number;
  first: boolean;
  age: number;
  skill: Value;
  consensus: Value;
  ret: Value;
  excess: Value;
  dd: Value;
};
type Period = {
  date: string;
  asof: string;
  start: string;
  end: string;
  rows: Observation[];
};
type History = {
  periods: Period[];
  lockups: Record<string, [string, Value, Value, string]>;
  ids: string[];
  cutoff: string;
};
type Position = [
  cik: string,
  status: string,
  shares: number,
  prior: Value,
  usd: number,
  weight: Value,
  filing: string,
  tenure: number,
];
type Positions = Record<string, Position[]>;
type FilingWindow = [
  ticker: string,
  quarter: string,
  filed: string,
  start: string,
  end: string,
  ret: Value,
  excess: Value,
];
type Event = [cik: string, window: number, status: string];
type Result = {
  t: string;
  date: string;
  filed: string;
  start: string;
  ret: number;
  excess: Value;
  status: string;
  sector: string;
};
type Point = Observation & {
  period: Period;
  issuer: Listing;
  relative: Value;
  adoption: Value;
};
const number = (v: Value) =>
  numeric(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "–";
const percent = (v: Value) => pct(v ?? null);
const med = (values: Value[]) => median(values.filter(numeric));
const frac = (v: Value) => (numeric(v) ? (100 * v).toFixed(2) + "%" : "–");
const cell = (v: Value) =>
  numeric(v)
    ? `<span class="cell" style="background:color-mix(in srgb,var(--${v >= 0 ? "pos" : "neg"}) ${Math.min(40, Math.abs(v) * 80)}%,transparent)">${percent(v)}</span>`
    : "–";
const link = (t: string, date = "") =>
  `<button data-date="${date}" data-t="${esc(t)}">${esc(t)}</button>`;
const section = (title: string, body: string, note = "") =>
  `<section class="card"><h2>${esc(title)}</h2><p class="sub">${note}</p>${body}</section>`;
const pick = (
  id: string,
  label: string,
  options: string[],
  value = options[0],
) =>
  `<label>${label}<select id="${id}">${options.map((o) => `<option ${o === value ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
function group<T>(values: T[], key: (v: T) => string) {
  const map = new Map<string, T[]>();
  for (const v of values) {
    const k = key(v);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(v);
  }
  return map;
}
const load = <T>(name: string) => json<T>(`./ownership/${name}.gz`, true);
const factors: Record<string, (p: Point) => Value> = {
  "Reported share growth (%)": (p) => p.demand,
  "Ownership (%)": (p) => p.own,
  "Ownership change (pp)": (p) => p.delta,
  Managers: (p) => p.n,
  "Manager growth (%)": (p) => p.growth,
  "New managers": (p) => p.new,
  Exits: (p) => p.exits,
  "Retention (%)": (p) => p.retention,
  "Top five (%)": (p) => p.top,
  HHI: (p) => p.hhi,
  "Effective holders": (p) => p.effective,
  "Largest stake (%)": (p) => p.largest,
  "Largest stake change (pp)": (p) => p.change,
  "Mean tenure (quarters)": (p) => p.tenure,
  "First observed holding (days)": (p) => p.adoption,
  "Accumulation streak": (p) => p.streak,
  "Manager win history (%)": (p) => p.skill,
  Consensus: (p) => p.consensus,
  "Growth vs industry (pp)": (p) => p.relative,
  "IPO offer ($)": (p) => p.issuer.price,
  "Price / sales": (p) => p.issuer.multiple,
};
function prepare(data: History, issuers: Map<string, Listing>) {
  const points: Point[] = [];
  const first = new Map<string, number>();

  for (const period of data.periods) {
    const byIndustry = group(
      period.rows,
      (r) => issuers.get(r.t)!.row.industry,
    );
    for (const r of period.rows) {
      const issuer = issuers.get(r.t)!;
      if (!first.has(r.t)) first.set(r.t, r.age);
      const peers = byIndustry
        .get(issuer.row.industry)!
        .filter((x) => x.t !== r.t && numeric(x.demand));

      points.push({
        ...r,
        period,
        issuer,
        adoption: first.get(r.t),
        relative:
          issuer.row.industry && peers.length >= 3 && numeric(r.demand)
            ? r.demand - med(peers.map((p) => p.demand))!
            : null,
      });
    }
  }
  return points;
}

function scatter(rows: Point[]) {
  const pairs = rows.filter((r) => numeric(r.demand) && numeric(r.excess));
  if (!pairs.length) return "No paired six-month returns for this selection.";
  const x = (v: number) => 440 + Math.asinh(v) * 245,
    y = (v: number) => 150 - Math.asinh(v) * 97;
  const shown = pairs.filter(
    (r) => x(r.demand!) < 906 && y(r.excess!) > 10 && y(r.excess!) < 279,
  );
  return `<div class="plot"><svg viewBox="0 0 940 334" class="curve" role="img" aria-label="Reported share growth versus six-month excess return">
 ${[-1, -0.5, 0, 0.5, 1, 2, 3].map((v) => `<path d="M${x(v)} 10V280" stroke="var(--${v ? "line" : "ink3"})"/><text x="${x(v)}" y="302" text-anchor="middle">${pct(v, 0)}</text>`).join("")}
 ${[-1, -0.5, 0, 0.5, 1, 1.5].map((v) => `<path d="M215 ${y(v)}H910" stroke="var(--${v ? "line" : "ink3"})"/><text x="204" y="${y(v) + 5}" text-anchor="end">${pct(v, 0)}</text>`).join("")}
 <text x="10" y="135">6M excess</text><text x="10" y="155">vs S&amp;P 500</text>
 ${shown.map((r) => `<circle data-t="${esc(r.t)}" cx="${x(r.demand!)}" cy="${y(r.excess!)}" r="4" fill="var(--${r.excess! >= 0 ? "pos" : "neg"})" opacity=".65"><title>${esc(r.t)} · ${r.period.date} · ${percent(r.demand)} growth · ${percent(r.excess)} excess</title></circle>`).join("")}
 <text x="540" y="330" text-anchor="middle">Reported share growth</text></svg></div><p class="note">${shown.length} of ${pairs.length} pairs in view · compressed axes (asinh) · select a point to inspect the IPO. Tables include outliers.</p>`;
}

function explore(sample: Point[], base: Point[]) {
  const factor = $("#factor").value,
    metric = $("#metric").value;
  const get = factors[factor];
  const outcome = (r: Point) =>
    metric === "Max drawdown"
      ? r.dd
      : metric === "Market excess"
        ? r.excess
        : metric === "Win rate" && numeric(r.ret)
          ? Number(r.ret > 0)
          : r.ret;
  const xs = sample
    .filter((r) => numeric(outcome(r)))
    .map(get)
    .filter(numeric);
  const trim = $("#range").value === "Middle 98%" && xs.length >= 100;
  const lo = trim ? quantile(xs, 0.01) : -Infinity,
    hi = trim ? quantile(xs, 0.99) : Infinity;
  const visible = sample.filter(
    (p) => numeric(get(p)) && get(p)! >= lo && get(p)! <= hi,
  );
  const chart = curve(
    visible,
    get,
    outcome,
    metric,
    Number($("#smooth").value) / 100,
    Number($("#confidence").value) / 100,
    /%|pp/.test(factor),
  );
  const threshold = med(
    base.filter((r) => r.period.end < "2025" && numeric(outcome(r))).map(get),
  );
  const split = grid(
    ["Period", "IPOs", "Pairs", "At or below", "Above", "Difference"],
    ["Through 2024", "2025 onward"].map((label, i) => {
      const pairs = sample.filter(
        (r) =>
          numeric(get(r)) &&
          numeric(outcome(r)) &&
          (i === 1 ? r.period.start >= "2025" : r.period.end < "2025"),
      );

      const score = (high: boolean) =>
        threshold == null
          ? null
          : statistic(
              pairs
                .filter((r) => get(r)! > threshold === high)
                .map((r) => outcome(r)!),
              metric,
            );
      const a = score(false),
        b = score(true);
      return [
        label,
        String(new Set(pairs.map((r) => r.t)).size),
        String(pairs.length),
        percent(a),
        percent(b),
        cell(numeric(a) && numeric(b) ? b - a : null),
      ];
    }),
  );
  return (
    section(
      factor + " · " + metric,
      `<div class="plot">${chart}</div><p class="sub">Earlier factor median · ${/%|pp/.test(factor) ? percent(threshold) : number(threshold)}. The comparison uses all factor values and excludes windows crossing 2025.</p>` +
        split,
      "Each observation is an IPO quarter. The curve range applies only to the plot. Repeated observations can narrow bootstrap bands.",
    ) +
    section(
      "Accumulation and subsequent performance",
      scatter(sample),
      "Six-month returns begin after the reporting window closes.",
    )
  );
}

function comparisons(sample: Point[]) {
  function table(key: (r: Point) => string) {
    return grid(
      [
        "Group",
        "Quarters",
        "Median ownership",
        "Median share growth",
        "6M pairs",
        "Median excess",
        "Drawdown",
      ],
      [...group(sample, key)].map(([name, rs]) => [
        esc(name),
        number(rs.length),
        frac(med(rs.map((x) => x.own))),
        percent(med(rs.map((x) => x.demand))),
        number(rs.filter((x) => numeric(x.excess)).length),
        cell(med(rs.map((x) => x.excess))),
        percent(med(rs.map((x) => x.dd))),
      ]),
    );
  }
  const matrix = grid(
    ["Earnings & P/S", "Selling", "Flat to +10%", "Above +10%"],
    [
      ...group(
        sample.filter(
          (p) =>
            numeric(p.issuer.e.income) &&
            numeric(p.issuer.multiple) &&
            numeric(p.demand) &&
            numeric(p.excess),
        ),
        (p) =>
          (p.issuer.e.income! > 0 ? "Profit" : "Loss or flat") +
          (p.issuer.multiple! < 5 ? " · <5×" : " · ≥5×"),
      ),
    ].map(([name, rs]) => [
      name,
      ...[0, 1, 2].map((i) => {
        const values = rs
          .filter((p) => (p.demand! < 0 ? 0 : p.demand! <= 0.1 ? 1 : 2) === i)
          .map((p) => p.excess);
        return values.length ? cell(med(values)) + " n=" + values.length : "–";
      }),
    ]),
  );
  return (
    section(
      "Accumulation and IPO fundamentals",
      matrix,
      "Median six-month excess by change in reported shares and listing fundamentals.",
    ) +
    section(
      "Sponsorship and adoption",
      table(
        (p) => p.issuer.backing + (p.first ? " · IPO quarter" : " · later"),
      ),
    ) +
    section(
      "Offer price",
      table((p) =>
        !p.issuer.price
          ? "Unknown"
          : p.issuer.price < 5
            ? "Under $5"
            : p.issuer.price < 15
              ? "$5 to $15"
              : "$15+",
      ),
    ) +
    section(
      "Ownership and downside",
      table((p) =>
        !numeric(p.own)
          ? "Unknown"
          : p.own < 0.1
            ? "Under 10%"
            : p.own < 0.5
              ? "10–50%"
              : "50%+",
      ),
    )
  );
}

// Only classify managers with a distinct discretionary or indexing mandate.
// Mixed asset managers stay unclassified because 13F aggregates funds.
const styles: Record<string, string> = {
  "0001061165": "Active",
  "0001167483": "Active",
  "0001040273": "Active",
  "0001079114": "Active",
  "0001061768": "Active",
  "0001418814": "Active",
  "0001767306": "Index-oriented",
  "0001650373": "Index-oriented",
  "0001845469": "Index-oriented",
  "0001665097": "Index-oriented",
  "0002135169": "Index-oriented",
};
const style = (c: string) => styles[c] ?? "Unclassified";
function managerResults(
  events: Event[],
  windows: FilingWindow[],
  sample: Point[],
  manager?: string,
) {
  const records = new Map(sample.map((p) => [p.t + p.period.date, p]));
  const cohort = $("#action").value;
  const grouped = new Map<string, Result[]>();
  const useFiling = $("#timing").value === "Manager filing";
  const era = $("#era").value;
  for (const [c, index, status] of events) {
    if (manager && c !== manager) continue;
    if (cohort !== status && !(cohort === "All entries" && status !== "Exit"))
      continue;
    const [t, date, filed, entry, end, performance, relative] = windows[index];
    const r = records.get(t + date);
    if (!r) continue;
    const start = useFiling ? entry : r.period.start;
    const ret = useFiling ? performance : r.ret;
    const excess = useFiling ? relative : r.excess;
    if (!numeric(ret)) continue;
    if (era === "Through 2024" && (useFiling ? end : r.period.end) >= "2025")
      continue;
    if (era === "2025 onward" && start < "2025") continue;
    if (!grouped.has(c)) grouped.set(c, []);
    grouped.get(c)!.push({
      t,
      date,
      filed,
      start,
      ret,
      excess,
      status,
      sector: r.issuer.row.sec,
    });
  }
  return grouped;
}
function managerTable(
  events: Event[],
  windows: FilingWindow[],
  names: Record<string, string>,
  sample: Point[],
) {
  const grouped = managerResults(events, windows, sample);
  const query = $("#manager").value.trim().toLowerCase();
  const rows = [...grouped]
    .filter(
      ([c, rs]) =>
        rs.length >= Number($("#minimum").value) &&
        names[c].toLowerCase().includes(query) &&
        ($("#style").value === "All styles" || style(c) === $("#style").value),
    )
    .map(([c, rs]) => {
      const sectors = group(rs, (r) => r.sector);
      const [sector, focus] = [...sectors].sort(
        (a, b) => b[1].length - a[1].length,
      )[0];
      const later = rs.filter((r) => r.start >= "2025");
      return {
        c,
        rs,
        sector,
        share: focus.length / rs.length,
        win: rs.filter((x) => x.ret! > 0).length / rs.length,
        excess: med(rs.map((x) => x.excess)),
        ret: med(rs.map((x) => x.ret)),
        later: med(later.map((x) => x.excess)),
      };
    });
  const keys: Record<string, (r: (typeof rows)[number]) => Value> = {
    "Median excess": (r) => r.excess,
    "Win rate": (r) => r.win,
    Events: (r) => r.rs.length,
    "Median return": (r) => r.ret,
    "Sector focus": (r) => r.share,
    "2025+ excess": (r) => r.later,
  };
  const rank = keys[$("#rank").value];
  rows.sort(
    (a, b) =>
      (rank(b) ?? -Infinity) - (rank(a) ?? -Infinity) ||
      b.rs.length - a.rs.length,
  );
  return section(
    "Manager leaderboard",
    grid(
      [
        "Manager",
        "Style",
        "Events",
        "IPOs",
        "Win rate",
        "Median return",
        "Median excess",
        "2025+ excess",
        "Top sector",
        "Focus",
      ],
      rows.map(({ c, rs, sector, share, win, excess, ret, later }) => [
        `<button data-cik="${c}">${esc(names[c])}</button>`,
        style(c),
        String(rs.length),
        String(new Set(rs.map((p) => p.t)).size),
        frac(win),
        percent(ret),
        cell(excess),
        percent(later),
        esc(sector),
        frac(share),
      ]),
    ),
    `${rows.length} managers · click a name for its events. Initial means the IPO quarter. New and Exit require consecutive observations. Manager filing uses the next trading close after the manager’s last included filing. Common cutoff uses the same start for all managers. Sector focus uses the selected events.`,
  );
}
function overlap(
  detail: Positions,
  names: Record<string, string>,
  rows: Point[],
) {
  const funds = new Map<string, Set<string>>();
  const sums = new Map<string, number>();
  for (const p of rows)
    for (const [c, , shares, , ,] of detail[p.t] ?? []) {
      if (!shares) continue;
      if (!funds.has(c)) funds.set(c, new Set());
      funds.get(c)!.add(p.t);
      sums.set(style(c), (sums.get(style(c)) ?? 0) + shares / p.shares);
    }
  const top = [...funds].sort((a, b) => b[1].size - a[1].size).slice(0, 12);
  return (
    section(
      "Manager overlap",
      grid(
        ["Manager", ...top.map((_, i) => String(i + 1))],
        top.map(([c, set], i) => [
          esc(i + 1 + " · " + names[c]),
          ...top.map(([, other]) => {
            const n = [...set].filter((t) => other.has(t)).length;
            return `<span class="cell" style="background:color-mix(in srgb,var(--s1) ${(40 * n) / (set.size + other.size - n)}%,transparent)">${n}</span>`;
          }),
        ]),
      ),
      "The 12 managers holding the most selected IPOs. Cells count shared issuers. Diagonal counts show each manager’s total. Shading reflects overlap as a fraction of the combined set.",
    ) +
    section(
      "Manager style",
      grid(
        ["Manager mandate", "Managers", "Mean share of reported holdings"],
        [...sums].map(([name, value]) => [
          name,
          number([...funds.keys()].filter((c) => style(c) === name).length),
          frac(value / rows.length),
        ]),
      ),
      "Selected discretionary and index-oriented managers are classified by firm mandate. Mixed and other firms are unclassified. Each IPO carries equal weight.",
    )
  );
}
function companyTable(rows: Point[]) {
  return grid(
    [
      "IPO",
      "Managers",
      "Ownership",
      "Source",
      "Δ pp",
      "Growth",
      "vs industry",
      "New",
      "Exits",
      "Retention",
      "Top 5",
      "HHI",
      "Effective",
      "Largest",
      "Δ largest pp",
      "Streak",
      "Tenure",
      "Consensus",
      "Prior wins",
      "6M excess",
    ],
    rows.map((p) => [
      link(p.t),
      number(p.n),
      frac(p.own) + (numeric(p.own) && p.own > 1 ? " *" : ""),
      p.source ?? "–",
      number(numeric(p.delta) ? 100 * p.delta : null),
      cell(p.demand),
      percent(p.relative),
      number(p.new),
      number(p.exits),
      frac(p.retention),
      frac(p.top),
      number(p.hhi),
      number(p.effective),
      frac(p.largest),
      number(numeric(p.change) ? 100 * p.change : null),
      number(p.streak),
      number(p.tenure),
      number(p.consensus),
      frac(p.skill),
      percent(p.excess),
    ]),
  );
}

function concentration(rows: Point[]) {
  const counts = Array<number>(5).fill(0);
  for (const p of rows) counts[Math.min(4, Math.floor(p.top * 5))]++;
  const max = Math.max(1, ...counts);
  return counts
    .map(
      (n, i) =>
        `<div class="bin"><span>${i * 20}–${i * 20 + 20}%</span><div><i style="width:${(100 * n) / max}%"></i></div><strong>${n}</strong></div>`,
    )
    .join("");
}
function transitions(sample: Point[], dates: string[]) {
  const key = $("#heat").value;
  const get = factors[key];
  const matrix = [...group(sample, (p) => p.t)].map(([t, rs]) => {
    const values = new Map(rs.map((r) => [r.period.date, get(r)]));
    return [link(t), ...dates.map((d) => cell(values.get(d)))];
  });
  return section(
    "Quarterly transitions",
    grid(
      [
        "IPO",
        ...dates.map((d) => d.slice(0, 4) + " Q" + Number(d.slice(5, 7)) / 3),
      ],
      matrix,
    ),
    "Blue indicates increases, red indicates declines. Missing comparisons appear as dashes.",
  );
}
function locks(data: History, sample: Point[], issuers: Map<string, Listing>) {
  const rows = Object.entries(data.lockups)
    .filter(([t]) => matches(issuers.get(t)!))
    .map(([t, [d, before, after, acc]]) => {
      const rs = sample.filter((p) => p.t === t);
      const prev = rs.filter((r) => r.period.date < d).at(-1);
      const next = rs.find((r) => r.period.date >= d);
      return [
        link(t),
        d,
        percent(before),
        percent(after),
        prev?.period.date ?? "–",
        number(prev?.n),
        next?.period.date ?? "–",
        number(next?.n),
        esc(acc),
      ];
    });
  return section(
    "Scheduled lock-up expirations",
    grid(
      [
        "IPO",
        "Scheduled date",
        "Prior 20 sessions",
        "Next 20 sessions",
        "Before",
        "Managers",
        "After",
        "Managers",
        "SEC accession",
      ],
      rows,
    ),
    "Dates use explicit durations and prospectus dates from available final filings. Agreements can cover a subset of holders and permit early releases. Counts use the nearest observed reporting periods around expiration.",
  );
}
function matches(issuer: Listing) {
  const row = issuer.row,
    q = $("#search").value.trim().toLowerCase();
  return (
    included(row.t) &&
    (!q || (row.t + " " + row.c).toLowerCase().includes(q)) &&
    ($("#sector").value === "All sectors" || row.sec === $("#sector").value) &&
    ($("#universe").value === "All listings" || issuer.eligible)
  );
}

const views = [
  "Institutional holders",
  "Overview",
  "Factor Explorer",
  "Transitions",
  "Fundamentals",
  "Managers",
  "Overlap",
  "Lock-ups",
];
const content = $("#content");
$("#theme").onclick = () => {
  const root = document.documentElement;
  root.dataset.theme =
    getComputedStyle(root).colorScheme === "dark" ? "light" : "dark";
};
async function initialize() {
  const [initial, tracker, research] = await Promise.all([
    load<History & { counts: Record<string, number>; covered: number }>(
      "latest",
    ),
    json<{ rows: IPO[] }>(trackerUrl),
    json<Dataset>(researchUrl),
  ]);
  let data: History = initial;
  if (data.cutoff !== research.cutoff)
    throw Error("Ownership coverage mismatch");
  const issuers = new Map(
    tracker.rows.map((row) => [
      row.t,
      enrich(row, research.rows[row.t + "@" + row.d], research.monthly),
    ]),
  );
  let sample = prepare(data, issuers);
  const dates = Object.keys(initial.counts);
  const periods = [...dates].reverse();
  const latest = data.periods.at(-1)!;
  let complete: Period | undefined;
  const choices = Object.keys(factors);
  const controls = $("#controls");
  controls.innerHTML =
    pick("view", "Analysis", views) +
    pick("quarter", "Quarter end", periods) +
    pick("sector", "Sector", [
      "All sectors",
      ...[...new Set(tracker.rows.map((r) => r.sec))].sort(),
    ]) +
    pick("universe", "Universe", ["All listings", "Ritter screen"]) +
    `<label>Find an IPO<input id="search" type="search" placeholder="Ticker or issuer"></label><button id="reset" class="theme">Reset</button>`;
  $("#coverage").textContent =
    `${data.ids.length} of ${tracker.rows.length} listings matched security identifiers. ${initial.covered} have post-listing positions. Missing reports are unknown. Quarter-end shares use SEC common stock facts or EODHD quarterly data and may include later revisions. Ratios using these historical snapshots are descriptive.`;
  let token = 0;
  const params = new URLSearchParams(location.search);
  let selected = params.get("t") || "RIVN";
  if (views.includes(params.get("view") ?? ""))
    $("#view").value = params.get("view")!;
  if (periods.includes(params.get("quarter") ?? ""))
    $("#quarter").value = params.get("quarter")!;
  else if (params.get("asof")) {
    const asof = params.get("asof")!;
    const past = periods.find(
      (d) =>
        new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) + 2, 0))
          .toISOString()
          .slice(0, 10) <= asof,
    );
    if (past) $("#quarter").value = past;
    else if (asof < latest.asof) {
      controls.hidden = true;
      $("#stats").hidden = true;
      content.innerHTML =
        'No published quarters by this date. <a href="ownership.html">Open latest holdings</a>';
      return;
    }
  }
  let events: Event[] | undefined;
  let windows: FilingWindow[] | undefined;
  let names: Record<string, string> | undefined;
  let book: { date: string; detail: Positions } | undefined;
  let lastView = "";
  const view = () => $("#view").value;
  const selectIPO = (t: string, date?: string) => {
    selected = t;
    $("#view").value = "Institutional holders";
    $("#search").value = "";
    const target = date ?? sample.filter((p) => p.t === t).at(-1)?.period.date;
    if (target) $("#quarter").value = target;
    render();
  };
  function title(p: Period) {
    return `${p.date} quarter end · filings through ${p.asof} · 6M window ${p.start} to ${p.end}${p.end > data.cutoff ? " (in progress)" : ""}`;
  }
  function error() {
    content.innerHTML =
      '<section class="card">Could not load the ownership archive. <button id="retry">Retry</button></section>';
    $("#retry").onclick = render;
  }
  function filtered() {
    return sample
      .filter((p) => matches(p.issuer))
      .filter(
        (p) =>
          $("#era").value === "All periods" ||
          ($("#era").value === "Latest mature quarter"
            ? p.period === complete
            : $("#era").value === "2025 onward"
              ? p.period.start >= "2025"
              : p.period.end < "2025"),
      );
  }
  async function show() {
    const current = ++token;
    const mode = view();
    const individual = mode === "Institutional holders";
    $("#stats").hidden = individual;
    document.querySelector("#issuerBar")?.remove();
    for (const key of ["sector", "universe", "search"])
      $("#" + key).closest("label")!.hidden = individual;
    if (!individual)
      window.history.replaceState(
        null,
        "",
        "?" + new URLSearchParams({ view: mode, quarter: $("#quarter").value }),
      );
    const saved = new Map<string, string>();
    if (mode === lastView) {
      for (const el of document.querySelectorAll<
        HTMLInputElement | HTMLSelectElement
      >("#secondary input,#secondary select"))
        saved.set(el.id, el.value);
    }
    lastView = mode;
    const historical = [
      "Factor Explorer",
      "Transitions",
      "Fundamentals",
      "Managers",
      "Lock-ups",
    ].includes(mode);
    const quarter = $("#quarter").value;
    if (
      data === initial &&
      (mode !== "Overview" ||
        quarter !== latest.date ||
        $("#search").value ||
        $("#sector").value !== "All sectors" ||
        $("#universe").value !== "All listings")
    ) {
      content.textContent = "Loading quarterly history…";
      const history = await load<History>("history");
      if (current !== token) return;
      if (history.cutoff !== initial.cutoff)
        throw Error("Archive date mismatch");
      data = history;
      sample = prepare(data, issuers);
      complete = [...data.periods]
        .reverse()
        .find((p) => p.rows.some((r) => numeric(r.ret)));
    }
    const period = data.periods.find((p) => p.date === quarter)!;
    $("#quarter").closest("label")!.hidden = historical;
    $("#search").closest("label")!.hidden = mode === "Institutional holders";
    const all = sample.filter((p) =>
      individual ? included(p.t) : matches(p.issuer),
    );
    const rows = all.filter((p) => p.period.date === quarter);
    const cohort = historical ? all : rows;
    const stats = [
      ["IPOs", number(new Set(cohort.map((p) => p.t)).size)],
      ["Median managers", number(med(cohort.map((p) => p.n)))],
      ["Median ownership", frac(med(cohort.map((p) => p.own)))],
      ["Median share growth", percent(med(cohort.map((p) => p.demand)))],
      ["Median top five", frac(med(cohort.map((p) => p.top)))],
    ];
    $("#stats").innerHTML = stats
      .map(
        ([label, v]) =>
          `<div class="kpi"><div class="l">${label}</div><div class="v">${v}</div></div>`,
      )
      .join("");
    $("#stamp").textContent =
      "SEC Form 13F · " +
      (historical ? dates[0] + " to " + latest.date : title(period));
    const search = `<label>Manager<input type="search" id="manager" placeholder="Search managers"></label>`;
    const validation = pick("era", "Signal dates", [
      "All periods",
      "Through 2024",
      "2025 onward",
      "Latest mature quarter",
    ]);
    function dynamic(fields: string, update: () => string) {
      content.innerHTML = `<div id="secondary" class="filters">${fields}</div><div id="results"></div>`;
      for (const [id, value] of saved) {
        if (id === "issuer" || !document.getElementById(id)) continue;
        $("#" + id).value = value;
      }
      const draw = () => {
        $("#results").innerHTML = update();
      };
      $("#secondary").oninput = draw;
      draw();
    }
    if (mode === "Overview") {
      const counts = dates.map((d) =>
        data === initial
          ? initial.counts[d]
          : all.filter((p) => p.period.date === d).length,
      );
      const maximum = Math.max(1, ...counts);
      const bars = `<div class="trend">${counts.map((n, i) => `<button data-period="${dates[i]}" title="${dates[i]} · ${n} IPOs" aria-label="${dates[i]} · ${n} IPOs" aria-pressed="${dates[i] === quarter}" style="height:${(n * 100) / maximum}%"></button>`).join("")}</div><div class="ends sub"><span>${dates[0]}</span><span>${latest.date}</span></div>`;
      const missing = tracker.rows.filter(
        (r) => matches(issuers.get(r.t)!) && !rows.some((p) => p.t === r.t),
      );
      dynamic(
        pick("sort", "Rank by", [
          "Managers",
          "Ownership (%)",
          "Reported share growth (%)",
          "Ownership change (pp)",
          "Consensus",
          "Top five (%)",
          "Effective holders",
          "Growth vs industry (pp)",
          "Accumulation streak",
        ]) + pick("order", "Order", ["Highest first", "Lowest first"]),
        () => {
          const get = factors[$("#sort").value];
          const ordered = [...rows].sort((a, b) => {
            const x = get(a),
              y = get(b);
            if (!numeric(x) || !numeric(y))
              return Number(numeric(y)) - Number(numeric(x));
            return ($("#order").value === "Highest first" ? -1 : 1) * (x - y);
          });
          return (
            '<div class="grid2">' +
            section(
              "IPOs with reported holdings",
              bars,
              "Select a quarter to update the table. Coverage varies over time.",
            ) +
            section(
              "Top-five concentration",
              concentration(rows),
              "IPOs grouped by the five largest managers’ share of reported holdings.",
            ) +
            "</div>" +
            section(
              "Ownership and concentration",
              companyTable(ordered),
              `${rows.filter((p) => numeric(p.own)).length} of ${rows.length} have ownership ratios. * Above 100%. Growth compares split-adjusted shares. Δ pp measures the change in ownership in percentage points. Industry differences use at least three other IPOs. Select a ticker for holdings.`,
            ) +
            `<details class="card"><summary>Other listings · ${missing.length}</summary>${grid(
              ["IPO", "Issuer", "Coverage"],
              missing.map((r) => [
                esc(r.t),
                esc(r.c),
                r.d > quarter
                  ? "Listed later"
                  : !data.ids.includes(r.t)
                    ? "Missing security ID"
                    : "No matching position",
              ]),
            )}</details>`
          );
        },
      );
      return;
    }
    if (mode === "Factor Explorer") {
      dynamic(
        pick("factor", "Ownership factor", choices) +
          pick("range", "Curve range", ["Middle 98%", "Full sample"]) +
          pick("metric", "6M outcome", [
            "Market excess",
            "Median return",
            "Mean return",
            "Win rate",
            "Max drawdown",
          ]) +
          pick("smooth", "Smoothing (%)", ["10", "20", "35"], "20") +
          pick("confidence", "Confidence (%)", ["90", "95", "99"], "95") +
          validation +
          pick("window", "Observations", [
            "All quarters",
            "IPO quarter",
            "First observed",
            "Later quarters",
          ]),
        () => {
          const windowFilter = (p: Point) =>
            $("#window").value === "All quarters" ||
            ($("#window").value === "First observed"
              ? p.age === p.adoption
              : p.first === ($("#window").value === "IPO quarter"));
          return explore(
            filtered().filter(windowFilter),
            all.filter(windowFilter),
          );
        },
      );
      return;
    }
    if (mode === "Transitions") {
      dynamic(
        pick(
          "heat",
          "Measure",
          choices.filter((v) => /%/.test(v)),
        ),
        () => transitions(all, periods),
      );
      return;
    }
    if (mode === "Fundamentals") {
      dynamic(validation, () => comparisons(filtered()));
      return;
    }
    if (mode === "Lock-ups") {
      content.innerHTML = locks(data, all, issuers);
      return;
    }
    content.textContent = "Loading manager disclosures…";
    names ??= await load<Record<string, string>>("managers");
    if (current !== token) return;
    if (mode === "Managers") {
      if (!events || !windows) {
        [events, windows] = await Promise.all([
          load<Event[]>("events"),
          load<FilingWindow[]>("windows"),
        ]);
      }
      if (current !== token) return;
      dynamic(
        search +
          pick("timing", "Start after", ["Manager filing", "Common cutoff"]) +
          pick("action", "Position", [
            "All entries",
            "Initial",
            "New",
            "Exit",
          ]) +
          pick(
            "minimum",
            "Minimum events",
            ["1", "5", "10", "20", "50"],
            "10",
          ) +
          pick("style", "Mandate", [
            "All styles",
            "Active",
            "Index-oriented",
            "Unclassified",
          ]) +
          pick("rank", "Rank by", [
            "Median excess",
            "Win rate",
            "Events",
            "Median return",
            "Sector focus",
            "2025+ excess",
          ]) +
          validation,
        () =>
          managerTable(
            events!,
            windows!,
            names!,
            $("#era").value === "Latest mature quarter" ? filtered() : all,
          ),
      );
      return;
    }
    if (individual) {
      const options = tracker.rows
        .filter((x) => included(x.t))
        .sort((a, b) => a.t.localeCompare(b.t));
      if (!options.some((x) => x.t === selected)) {
        if (params.has("t") && selected === params.get("t")) {
          content.innerHTML = section(
            "Issuer outside the selected universe",
            '<a href="ownership.html">Open the default selection</a>',
            "Check the ticker and clear any active shared screen.",
          );
          return;
        }
        selected =
          rows.slice().sort((a, b) => b.n - a.n)[0]?.t ?? options[0]?.t ?? "";
      }
      const point = rows.find((p) => p.t === selected);
      const previous = all
        .filter((p) => p.t === selected && p.period.date < quarter)
        .at(-1);
      window.history.replaceState(
        null,
        "",
        "?" + new URLSearchParams({ t: selected, quarter }),
      );
      content.innerHTML = `<div class="filters" id="issuerBar"><label>Company<select id="issuer">${options.map((x) => `<option value="${esc(x.t)}" ${x.t === selected ? "selected" : ""}>${esc(x.t + " · " + x.c)}</option>`).join("")}</select></label><label>Find an IPO<input id="issuerQuery" type="search" list="issuerList" placeholder="Ticker or company"></label><datalist id="issuerList">${options.map((x) => `<option value="${esc(x.t)}">${esc(x.c)}</option>`).join("")}</datalist><button id="overview">All IPOs →</button></div><div id="results"></div>`;
      const bar = $("#issuerBar");
      controls.insertBefore(bar, $("#reset"));
      bar.oninput = (e) => e.stopPropagation();
      $("#issuer").onchange = () => selectIPO($("#issuer").value, quarter);
      $("#issuerQuery").onchange = () => {
        const q = $("#issuerQuery").value.trim().toLowerCase();
        const match =
          options.find((x) => x.t.toLowerCase() === q) ??
          options.find((x) => q && x.c.toLowerCase().includes(q));
        if (match) selectIPO(match.t, quarter);
        else
          $("#issuerQuery").setCustomValidity(
            "Choose a ticker or issuer from the list.",
          );
        $("#issuerQuery").reportValidity();
      };
      $("#issuerQuery").oninput = () => $("#issuerQuery").setCustomValidity("");
      $("#overview").onclick = () => {
        $("#view").value = "Overview";
        render();
      };
      if (!point) {
        $("#results").innerHTML = section(
          "No reported positions for " + selected,
          previous
            ? `<button data-period="${previous.period.date}">Open ${previous.period.date}</button>`
            : "",
          "Missing positions do not imply zero institutional ownership.",
        );
        return;
      }
    }
    if (!rows.length) {
      content.textContent = "No positions match these filters.";
      return;
    }
    if (book?.date !== quarter) {
      const detail = await load<Positions>(quarter);
      if (current !== token) return;
      book = { date: quarter, detail };
    }
    const detail = book.detail;
    if (mode === "Overlap") {
      content.innerHTML = overlap(detail, names, rows);
      return;
    }
    institutions(
      rows.find((p) => p.t === selected)!,
      data.periods,
      detail[selected] ?? [],
      names,
    );
  }
  function render() {
    const next = token + 1;
    show().catch((e) => {
      console.error(e);
      if (token === next) error();
    });
  }
  controls.oninput = (e) => {
    if (
      (e.target as HTMLElement).id === "view" &&
      view() === "Institutional holders"
    )
      $("#search").value = "";
    render();
  };
  $("#reset").onclick = () => {
    lastView = "";
    selected = "RIVN";
    controls.querySelectorAll("select").forEach((s) => (s.selectedIndex = 0));
    $("#search").value = "";
    render();
  };
  content.onclick = (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-t],[data-period],[data-cik]",
    );
    if (!target) return;
    const { t, period, cik } = target.dataset;
    if (t) {
      const date =
        target.dataset.date ||
        target.querySelector("title")?.textContent?.split(" · ")[1];
      selectIPO(
        t,
        date ?? (view() === "Overview" ? $("#quarter").value : undefined),
      );
    }
    if (period) {
      $("#quarter").value = period;
      render();
    }
    if (cik && events && windows && names) {
      const universe =
        $("#era").value === "Latest mature quarter"
          ? filtered()
          : sample.filter((p) => matches(p.issuer));
      const result =
        managerResults(events, windows, universe, cik).get(cik) ?? [];
      $("#results").innerHTML = section(
        names[cik],
        `<button id="back">← Leaderboard</button>` +
          grid(
            [
              "IPO",
              "Quarter",
              "Event",
              "Filed",
              "Start",
              "6M return",
              "Excess",
            ],
            result.map((r) => [
              link(r.t, r.date),
              r.date,
              r.status,
              r.filed,
              r.start,
              percent(r.ret),
              cell(r.excess),
            ]),
          ),
      );
      $("#back").onclick = () =>
        $("#secondary").dispatchEvent(new Event("input"));
    }
  };
  render();
}
initialize().catch((e) => {
  console.error(e);
  content.innerHTML =
    '<section class="card">Ownership data unavailable. <a href="ownership.html">Reload the tab</a></section>';
});

function movement([, status, n, prior]: Position) {
  return numeric(prior) ? n - prior : status === "New" ? n : null;
}
function activity(p: Position) {
  const d = movement(p);
  if (p[1] === "New") return "New";
  if (p[1] === "Exit") return "Exited";
  if (!numeric(d)) return "No comparison";
  return d > 0 ? "Increased" : d < 0 ? "Reduced" : "Unchanged";
}
const signed = (n: Value) =>
  numeric(n)
    ? `<span class="${n > 0 ? "positive" : n < 0 ? "negative" : ""}">${n > 0 ? "+" : ""}${number(n)}</span>`
    : "–";
const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
const qLabel = (s: string) =>
  "Q" + Math.ceil(Number(s.slice(5, 7)) / 3) + " ’" + s.slice(2, 4);
function institutions(
  r: Point,
  periods: Period[],
  records: Position[],
  names: Record<string, string>,
) {
  const current = r.period,
    issuer = r.issuer.row;
  const history = periods
    .filter((p) => p.date <= current.date && p.date >= issuer.d)
    .slice(-8);
  const dates = history.map((p) => p.date),
    points = history.map((p) => p.rows.find((x) => x.t === r.t));
  const active = records.filter((x) => x[2] > 0);
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
  const share = (n: number) => (r.outstanding ? n / r.outstanding : null);
  const modes = ["Major", "Concentrated", "Buying", "Selling"];
  const labels = [
    "All changes",
    "New",
    "Increased",
    "Unchanged",
    "Reduced",
    "Exited",
    "No comparison",
  ];
  const kpis = [
    [
      "Institutional ownership",
      frac(share(r.shares)),
      numeric(r.delta)
        ? number(r.delta * 100) + " pp vs prior quarter"
        : "No comparable ratio",
    ],
    ["Reporting institutions", number(active.length), "Active 13F managers"],
    ["Shares held", compact(r.shares), number(r.shares) + " shares"],
    [
      "Market value",
      "$" + compact(sum(active.map((x) => x[4]))),
      "Quarter-end holdings",
    ],
    [
      "Top 10 holders",
      frac(share(sum(active.slice(0, 10).map((p) => p[2])))),
      "% of outstanding shares",
    ],
  ];
  const info = r.outstanding
    ? `${number(r.outstanding)} shares outstanding · ${esc(r.source)}${r.shares > r.outstanding ? " · Ratio exceeds 100%. Check overlapping reports and share classes." : ""}`
    : "No comparable shares outstanding. Ownership percentages are unavailable.";
  const changes = records.map(movement).filter(numeric);
  $("#stats").hidden = true;
  $("#stamp").textContent =
    `SEC Form 13F · Quarter ended ${current.date} · Filings through ${current.asof}`;
  $("#results").innerHTML =
    `<div class="issuer-title"><div><h2>${esc(issuer.c)} <small>${esc(r.t)}</small></h2><div class="sub">${esc(issuer.sec)} · ${info}</div></div><a href="company.html?t=${encodeURIComponent(r.t)}&amp;view=Ownership+audit&amp;asof=${current.asof}">Ownership audit ↗</a></div>
 <div class="card kpis">${kpis.map(([k, v, d]) => `<div class="kpi"><div class="l">${k}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join("")}</div>
 <div class="grid2"><section class="card"><div class="issuer-title"><h2>Ownership history</h2><select id="trendMetric" aria-label="History measure"><option>Ownership %</option><option>Institutions</option><option>Shares held</option></select></div><div id="ownedTrend"></div></section>
 <section class="card"><h2>Institutional activity</h2><div class="activity">${labels
   .slice(1)
   .map(
     (label) =>
       `<button data-change="${label}"><strong>${number(records.filter((p) => activity(p) === label).length)}</strong>${label}</button>`,
   )
   .join(
     "",
   )}</div><p class="sub">Net comparable change · ${signed(changes.length ? sum(changes) : null)} shares</p></section></div>
 <section class="card owners"><div class="issuer-title"><h2>Institutional holders</h2><button id="exportOwners">Download CSV</button></div>
 <div class="owner-tabs">${modes.map((m) => `<button data-mode="${m}">${m}</button>`).join("")}</div>
 <div class="filters"><input id="holder" type="search" aria-label="Find institution" placeholder="Institution or CIK">${pick("position", "Change", labels)}${pick("limit", "Show", ["20", "50", "All"])}<button id="loadTrend">Show 8-quarter holdings</button></div>
 <p class="sub" id="rankNote"></p><div id="institutionRows"></div>
 <p class="sub">Portfolio weight uses each manager’s total reported 13F value. Changes compare split-adjusted reported shares. New positions count from zero. Missing filers are not treated as exits. Changes do not establish trade dates.</p></section>`;
  const trend = () => {
    const metric = $("#trendMetric").value;
    const series = points.map((p) =>
      metric === "Institutions"
        ? p?.n
        : metric === "Shares held"
          ? p?.shares
          : p?.own,
    );
    const max = Math.max(1e-9, ...series.filter(numeric));
    $("#ownedTrend").innerHTML = series
      .map(
        (x, i) =>
          `<button data-period="${dates[i]}" title="${dates[i]} · ${metric === "Ownership %" ? frac(x) : number(x)}"><span>${metric === "Ownership %" ? frac(x) : numeric(x) ? compact(x) : "–"}</span><i style="height:${numeric(x) ? Math.max(1, (58 * x) / max) : 0}px"></i><small>${qLabel(dates[i])}</small></button>`,
      )
      .join("");
  };
  if (!r.outstanding) $("#trendMetric").value = "Institutions";
  $("#trendMetric").onchange = trend;
  trend();
  let mode = modes[0],
    trails: Map<string, number>[] | undefined;
  function draw() {
    const query = $("#holder").value.trim().toLowerCase(),
      filter = $("#position").value;
    const pool = (mode === "Selling" ? records : active).filter(
      (p) =>
        ((names[p[0]] ?? "") + " " + p[0]).toLowerCase().includes(query) &&
        (filter === labels[0] || activity(p) === filter),
    );
    const score = (p: Position) =>
      mode === "Major"
        ? p[2]
        : mode === "Concentrated"
          ? (p[5] ?? -1)
          : (movement(p) ?? 0) * (mode === "Selling" ? -1 : 1);
    const ranked = pool
      .filter((p) => (mode === "Concentrated" ? numeric(p[5]) : score(p) > 0))
      .sort((a, b) => score(b) - score(a) || b[2] - a[2]);
    const rows = ranked.slice(0, Number($("#limit").value) || ranked.length);
    content
      .querySelectorAll<HTMLButtonElement>("[data-mode]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(mode === b.dataset.mode)),
      );
    content
      .querySelectorAll<HTMLButtonElement>("[data-change]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(filter === b.dataset.change)),
      );
    const rule = [
      "largest current positions",
      "highest weights in each manager’s 13F portfolio",
      "largest share increases, including new positions",
      "largest share decreases, including exits",
    ][modes.indexOf(mode)];
    $("#rankNote").textContent =
      `${rows.length} of ${ranked.length} institutions · Ranked by ${rule}. Ownership uses shares outstanding.`;
    const cols = [
      "Institution",
      "% owned",
      "Portfolio weight",
      "Current shares",
      "Change",
      "Change %",
      "Value ($m)",
      "Position",
      "Filed",
    ];
    const total = sum(rows.map((p) => p[2])),
      deltas = rows.map(movement);
    const growth = (p: Position) =>
      numeric(p[3]) && p[3] > 0 ? p[2] / p[3] - 1 : null;
    const cells = rows.map((p) => {
      const [c, , n, , usd, weight, filed] = p;
      const series = trails?.map((m) => m.get(c)) ?? [];
      const max = Math.max(1, ...series.filter(numeric));
      const line = `<span class="mini-bars">${series.map((x, i) => `<i title="${dates[i]} · ${number(x)} shares" style="height:${numeric(x) ? Math.max(1, (26 * x) / max) : 0}px"></i>`).join("")}</span>`;
      return [
        `<a target="_blank" rel="noopener" href="https://www.sec.gov/edgar/browse/?CIK=${c}" title="CIK ${c}">${esc(names[c] ?? c)}</a>`,
        frac(share(n)),
        frac(weight),
        ...(trails ? [line] : []),
        number(n),
        signed(movement(p)),
        frac(growth(p)),
        number(usd / 1e6),
        activity(p),
        filed,
      ];
    });
    if (trails) cols.splice(3, 0, "Shares · " + dates.length + " qtrs");
    cells.push([
      "Total · " + rows.length,
      frac(share(total)),
      "",
      ...(trails ? [""] : []),
      number(total),
      deltas.every(numeric) ? signed(sum(deltas)) : "–",
      "",
      number(sum(rows.map((p) => p[4])) / 1e6),
      "",
      "",
    ]);
    $("#institutionRows").innerHTML = rows.length
      ? grid(cols, cells)
      : "No matching positions for this quarter.";
    $("#exportOwners").disabled = !rows.length;
    $("#exportOwners").onclick = () => {
      const table = [
        [
          "Ticker",
          "Quarter",
          "CIK",
          "Institution",
          "Owned %",
          "Portfolio weight %",
          "Shares",
          "Change",
          "Change %",
          "USD",
          "Position",
          "Filed",
          ...(trails ? dates : []),
        ],
        ...rows.map((p) => {
          const c = p[0],
            fraction = share(p[2]),
            change = growth(p);
          return [
            r.t,
            current.date,
            c,
            names[c],
            numeric(fraction) ? 100 * fraction : null,
            numeric(p[5]) ? 100 * p[5] : null,
            p[2],
            movement(p),
            numeric(change) ? 100 * change : null,
            p[4],
            activity(p),
            p[6],
            ...(trails?.map((m) => m.get(c)) ?? []),
          ];
        }),
      ];
      const a = document.createElement("a");
      a.download = `${r.t}-${current.date}-${mode}.csv`;
      a.href = URL.createObjectURL(
        new Blob(
          [
            table
              .map((row) =>
                row
                  .map(
                    (x) =>
                      '"' +
                      (typeof x === "string" && /^[=+@-]/.test(x) ? "'" : "") +
                      String(x ?? "").replaceAll('"', '""') +
                      '"',
                  )
                  .join(","),
              )
              .join("\r\n"),
          ],
          { type: "text/csv" },
        ),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
  for (const b of content.querySelectorAll<HTMLButtonElement>(
    "[data-mode],[data-change]",
  ))
    b.onclick = () => {
      mode =
        b.dataset.mode ?? (b.dataset.change === "Exited" ? "Selling" : "Major");
      $("#position").value = b.dataset.change ?? labels[0];
      $("#holder").value = "";
      draw();
    };
  $("#position").onchange = () => {
    if ($("#position").value === "Exited") mode = "Selling";
    else if (mode === "Selling" || mode === "Buying") mode = "Major";
    draw();
  };
  $("#holder").oninput = draw;
  $("#limit").onchange = draw;
  const btn = $("#loadTrend");
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = "Loading history…";
    try {
      trails = await Promise.all(
        dates.map(async (date) => {
          const positions =
            date === current.date
              ? records
              : ((await load<Positions>(date))[r.t] ?? []);
          return new Map(positions.map((x) => [x[0], x[2]]));
        }),
      );
      if (btn.isConnected) {
        btn.hidden = true;
        draw();
      }
    } catch {
      btn.disabled = false;
      btn.textContent = "Retry holdings history";
    }
  };
  draw();
}
