import { datedFacts, type Fact } from "./fundamentals";
// Keep analyst-supplied observations separate from extracted filing fields.
function verified(f: Filings) {
  const number = (key: string) => (value(key) ? setting(key, 0, 1e13) : null);
  const classes = ["A", "B", "C"];
  let body = "";
  for (const period of ["Before", "After"]) {
    const a = classes.map((k) => {
      const shares = number(period + k),
        votes = number("votes" + k);
      return {
        k,
        shares,
        votes: numeric(shares) && numeric(votes) ? shares * votes : null,
      };
    });
    const total = (k: "shares" | "votes") =>
      a.every((x) => numeric(x[k])) ? sum(a.map((x) => x[k]!)) : null;
    body += grid(
      [period, "Economics", "Votes"],
      a.map((x) => [
        x.k,
        ...(["shares", "votes"] as const).map((k) => {
          const p = ratio(x[k], total(k));
          return (
            pc(p) +
            `<div class="bin"><i style="width:${100 * (p ?? 0)}%"></i></div>`
          );
        }),
      ]),
    );
  }
  const delta = (a: Value, b: Value) =>
    numeric(a) && numeric(b) ? b - a : null;
  return (
    section(
      "Share classes",
      classes
        .map(
          (k) =>
            field("Before" + k, k + " shares before", "") +
            field("After" + k, k + " shares after", "") +
            field("votes" + k, "Votes / share", ""),
        )
        .join("<br>") + body,
      "Verified inputs only. Enter zero for absent classes and their votes. Assumes equal economics per share and unchanged voting rules.",
    ) +
    section(
      "Revenue concentration",
      `<p>Incorporation · ${esc(f.domicile || "–")} · Business address · ${esc(f.office || "–")} · Exchanges · ${esc(f.venues?.join(", ") || "–")}</p>` +
        field("region", "Region", "", "text") +
        field("sales1", "Prior sales", "") +
        field("sales2", "Latest sales", "") +
        grid(
          [
            "Revenue",
            "Prior",
            "Latest",
            "Prior share",
            "Latest share",
            "Change",
          ],
          ["Largest customer", "Region"].map((k, i) => {
            const a = ratio(number("prior" + i), number("sales1")),
              b = ratio(number("latest" + i), number("sales2"));
            return [
              esc(i ? value("region") || k : k),
              field("prior" + i, "Amount", ""),
              field("latest" + i, "Amount", ""),
              pc(a),
              pc(b),
              pc(delta(a, b)),
            ];
          }),
        ),
      "Use consistent pre-IPO years and units. Entity details come from the latest available SEC profile.",
    )
  );
}
function guidance() {
  const num = (k: string) =>
    value(k) && Number.isFinite(Number(value(k))) ? Number(value(k)) : null;
  return section(
    "Guidance revisions",
    grid(
      [
        "Measure",
        "Original low",
        "Original high",
        "Revised low",
        "Revised high",
        "Midpoint change",
      ],
      ["Sales $m", "Margin %"].map((name, i) => {
        const keys = ["a", "b", "c", "d"].map((k) => "guide" + k + i);
        const a = keys.map(num);
        return [
          name,
          ...keys.map((k) => field(k, "", "", "text")),
          a.every(numeric)
            ? fmt((a[2] + a[3] - a[0] - a[1]) / 2) + (i ? " pp" : " $m")
            : "–",
        ];
      }),
    ),
    "Enter verified guidance ranges for the same fiscal period from two first-year releases. Use percentage points for margins.",
  );
}

import {
  storage,
  store,
  archive,
  change,
  chart,
  esc,
  field,
  fmt,
  grid,
  group,
  link,
  mean,
  med,
  numeric,
  pc,
  ratio,
  resultTable,
  section,
  select,
  setting,
  stats,
  sum,
  tile,
  value,
  win,
  type Context,
  type Item,
  type Value,
} from "./studies";
import { json } from "./archive";
type Event = {
  day: string;
  acc: string;
  file: string;
  form: string;
  items: string;
  cover?: string;
  sections?: Record<string, string>;
  passages?: Record<string, string>;
  banks?: string[];
  low?: number;
  high?: number;
  proposed?: number;
  primary?: number;
  option?: number;
  guidance?: string;
  supply?: string;
};
type Filings = {
  cik: string;
  office?: string;
  domicile?: string;
  symbols?: string[];
  venues?: string[];
  former: { name: string; from: string; to: string }[];
  events: Event[];
};
type Insider = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  number,
  Value,
  Value,
  boolean,
  string,
];
type Holding = {
  outstanding: Value;
  t: string;
  n: number;
  own: Value;
  source: string;
  shares: number;
  demand: Value;
  top: number;
};
type Ownership = {
  periods: { date: string; asof: string; rows: Holding[] }[];
  lockups: Record<string, [string, Value, Value, string]>;
};
type Deal = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const url = (f: Filings, e: Event) =>
  `https://www.sec.gov/Archives/edgar/data/${Number(f.cik)}/${e.acc}/${e.file}`;
const external = (href: string, text: string) =>
  `<a target="_blank" rel="noopener" href="${esc(href)}">${esc(text)}</a>`;
const days = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / 86400000;
async function calendar(ctx: Context) {
  const deals = await archive<Deal[]>("calendar"),
    current = ctx.asof === ctx.prices.dates.at(-1);
  const past = deals.filter((a) => a[1] !== "upcoming" && a[0] <= ctx.asof);
  const names = group(past, (d) => d[2].toLowerCase().trim());
  const filed = names.filter(([, ds]) => ds.some((d) => d[1] === "filed"));
  const count = (s: string) =>
    filed.filter(([, ds]) =>
      ds.some(
        (d) => d[1] === s && ds.some((x) => x[1] === "filed" && x[0] <= d[0]),
      ),
    ).length;
  const refiles = names.filter(([, ds]) =>
    ds.some(
      (x) =>
        x[1] === "withdrawn" && ds.some((y) => y[1] === "filed" && y[0] > x[0]),
    ),
  );
  const choices = [
    ...(current ? ["Upcoming"] : []),
    "Filed",
    "Priced",
    "Withdrawn",
    "Refiled",
  ];
  const filings = await archive<Record<string, Filings>>("filings");
  const matched = filed
    .map(([, ds]) => {
      const first = ds.filter((x) => x[1] === "filed").at(-1)!;
      return {
        first,
        r: ctx.all.find(
          (x) =>
            x.t === first[3] &&
            x.row.d >= first[0] &&
            days(first[0], x.row.d) < 730,
        ),
      };
    })
    .filter((x) => x.r);
  const amended = matched.filter(({ r, first }) =>
    filings[r!.t]?.events.some(
      (e) =>
        e.day >= first[0] &&
        e.day <= r!.row.d &&
        ["S-1/A", "F-1/A"].includes(e.form),
    ),
  );
  const stage = choices.includes(value("stage")) ? value("stage") : choices[0];
  const shown =
    stage === "Upcoming"
      ? deals.filter((d) => d[1] === "upcoming" && d[0] >= ctx.asof)
      : stage === "Refiled"
        ? refiles.flatMap((x) => x[1])
        : past.filter((d) => d[1] === stage.toLowerCase());
  return (
    stats({
      "Filed names": filed.length,
      "Later priced": count("priced"),
      Withdrawn: count("withdrawn"),
      Refiled: refiles.length,
      "Tracker matches": matched.length,
      "Amended matches": amended.length,
      "With trades": matched.filter((x) => x.r!.bars.length).length,
    }) +
    section(
      "Offering calendar",
      select("stage", "Status", choices) +
        grid(
          [
            "Date",
            "Stage",
            "Issuer",
            "Ticker",
            "Exchange",
            "Range / price",
            "Shares",
            "Amount",
          ],
          shown.map((r) => r.slice(0, 8).map((x) => esc(x || "–"))),
        ),
      "Nasdaq calendar across all offerings. Exact company name matching. Tracker matches use ticker and a two-year listing window. Upcoming dates come from the latest snapshot only.",
    )
  );
}
function eventReturn(ctx: Context, r: Item, date: string) {
  const i = ctx.prices.dates.findIndex((d) => d > date);
  return i < 0 ? null : change(r.map.get(i)?.[2], r.map.get(i + 20)?.[2]);
}
async function insiders(ctx: Context, r: Item) {
  const issuers = new Map(ctx.rows.map((a) => [a.t, a]));
  const tx = (await archive<Insider[]>("insiders")).filter(
    (x) => issuers.has(x[0]) && x[1] <= ctx.asof && x[2] <= ctx.asof,
  );
  const labels: Record<string, string> = {
    P: "Purchase",
    S: "Sale",
    A: "Award",
    M: "Exercise",
    F: "Withholding",
    G: "Gift",
  };
  const span = Math.max(1, setting("cluster", 30, 365)),
    float = setting("publicFloat", 0, 1e13);
  const clusters = group(
    tx.filter((x) => x[5] === "P"),
    (x) => x[0],
  ).flatMap(([t, rs]) => {
    for (const d of [...new Set(rs.map((x) => x[1]))].sort().reverse()) {
      const recent = rs.filter((x) => x[1] <= d && days(x[1], d) <= span),
        buyers = new Set(recent.map((x) => x[3]));
      if (buyers.size >= 2)
        return [
          [
            link(t),
            d,
            fmt(buyers.size),
            fmt(sum(recent.map((x) => x[7]))),
            tile(eventReturn(ctx, issuers.get(t)!, d)),
          ],
        ];
    }
    return [];
  });
  return (
    section(
      "Insider transactions · " + r.t,
      field("publicFloat", "Verified float shares", "") +
        grid(
          [
            "Filed",
            "Trade",
            "Name",
            "Role",
            "Action",
            "Shares",
            "Price",
            "Sale / prior",
            "Sale / float",
            "10b5-1 box",
          ],
          tx
            .filter((x) => x[0] === r.t)
            .sort((a, b) => b[1].localeCompare(a[1]))
            .map((x) => [
              external(x[11], x[1]),
              x[2],
              esc(x[3]),
              esc(x[4]),
              esc(labels[x[5]] ?? x[5]),
              fmt(x[7]),
              fmt(x[8]),
              x[5] === "S" && numeric(x[9])
                ? pc(ratio(x[7], x[9] + x[7]))
                : "–",
              x[5] === "S" ? pc(ratio(x[7], float)) : "–",
              x[10] ? "Checked" : "Unconfirmed",
            ]),
        ),
      "Available Form 4 non-derivative transactions. Prior balance estimated from shares sold and post-sale balance.",
    ) +
    section(
      "Clustered purchases",
      field("cluster", "Window in days", 30) +
        grid(
          ["IPO", "Latest disclosure", "Buyers", "Shares", "20-session return"],
          clusters,
        ),
      "At least two distinct named buyers reporting purchases within the chosen window.",
    ) +
    resultTable(
      "Insider outcomes across the screen",
      group(
        tx.filter((x) => ["P", "S"].includes(x[5])),
        (x) => x[4] + " · " + labels[x[5]],
      ).map(([k, v]) => [
        k,
        v.map((x) => eventReturn(ctx, issuers.get(x[0])!, x[1])),
      ]),
      "20 sessions from the close after filing. Each transaction counts once.",
    )
  );
}
async function financials(ctx: Context, r: Item, f: Filings) {
  const records =
    (await archive<Record<string, Fact[]>>("financials"))[r.t] ?? [];
  const dated = (date: string) => datedFacts(records, date);
  const facts = dated(ctx.asof),
    years = facts.filter((a) => a.kind === "FY"),
    quarters = facts.filter((a) => a.kind === "Q");
  const cash = facts.filter((a) => numeric(a.cash)).at(-1)?.cash,
    burn = years.filter((a) => numeric(a.flow)).at(-1)?.flow;
  const green = quarters.filter((a) => a.end >= r.row.d && numeric(a.income)),
    first = green.find((a) => a.income! > 0);
  const earnings = f.events.filter(
    (e) => e.items.includes("2.02") && e.day >= r.row.d,
  );
  const table = (a: Fact[]) =>
    grid(
      [
        "Period",
        "Filed",
        "Sales $m",
        "Growth",
        "Gross margin",
        "Income $m",
        "Cash flow $m",
        "Accruals $m",
        "SBC / sales",
        "SBC / expenses",
      ],
      a
        .slice()
        .reverse()
        .map((x) => {
          const prior = a.find((y) => Math.abs(days(y.end, x.end) - 365) < 12);
          return [
            x.end,
            x.filed,
            fmt(x.sales),
            pc(change(prior?.sales, x.sales)),
            pc(ratio(x.gross, x.sales)),
            fmt(x.income),
            fmt(x.flow),
            fmt(
              numeric(x.flow) && numeric(x.income) ? x.income - x.flow : null,
            ),
            pc(ratio(x.sbc, x.sales)),
            pc(ratio(x.sbc, x.expenses)),
          ];
        }),
    );
  const pre = dated(r.row.d).filter((x) => x.kind === "FY" && numeric(x.sales));
  const g1 = change(pre.at(-2)?.sales, pre.at(-1)?.sales),
    g0 = change(pre.at(-3)?.sales, pre.at(-2)?.sales);
  return (
    stats({
      "Cash ($m)": fmt(cash),
      "Runway (months)": fmt(
        numeric(cash) && burn && burn < 0 ? (12 * cash) / -burn : null,
      ),
      "Pre-IPO acceleration": pc(numeric(g1) && numeric(g0) ? g1 - g0 : null),
      "First positive quarter": first?.end ?? "–",
      "Profitable since": first
        ? pc(win(green.filter((x) => x.end >= first.end).map((x) => x.income)))
        : "–",
    }) +
    section(
      "Annual statements",
      table(years),
      "SEC US GAAP facts available by the replay date. Runway uses the latest cash and annual operating burn. Accruals equal income less operating cash flow.",
    ) +
    section("Quarterly statements", table(quarters)) +
    section("Gross margin through listing", table(pre.slice(-3))) +
    section(
      "Debt maturities · $m",
      field("proceedsCash", "Net cash raised $m", "") +
        chart(
          [
            [
              "Debt",
              [facts.filter((x) => x.kind === "Balance").at(-1)].flatMap(
                (x) => [x?.debt, x?.year2, x?.year3, x?.year4, x?.year5],
              ),
            ],
            [
              "Cash plus entered proceeds",
              Array(5).fill(
                numeric(cash) ? cash + setting("proceedsCash", 0) : null,
              ),
            ],
          ],
          ["Current", "2", "3", "4", "5"],
          false,
        ) +
        grid(
          ["Balance date", "Current", "Year 2", "Year 3", "Year 4", "Year 5"],
          facts
            .filter(
              (a) =>
                a.kind === "Balance" &&
                [a.debt, a.year2, a.year3, a.year4, a.year5].some(numeric),
            )
            .reverse()
            .map((a) => [
              a.end,
              ...[a.debt, a.year2, a.year3, a.year4, a.year5].map(fmt),
            ]),
        ),
    ) +
    section(
      "Earnings disclosures",
      grid(
        ["8-K", "Next 20 sessions", "Guidance or outlook passage"],
        earnings.map((e) => [
          external(url(f, e), e.day),
          tile(eventReturn(ctx, r, e.day)),
          esc(e.guidance ?? "–"),
        ]),
      ),
      "First row is the first observed 8-K Item 2.02.",
    ) +
    guidance()
  );
}
function prospectus(r: Item, f: Filings, final?: Event) {
  const docs = f.events.filter(
    (e) =>
      ["S-1", "F-1", "F-1/A", "S-1/A", "424B4"].includes(e.form) &&
      Math.abs(days(e.day, r.row.d)) < 180,
  );
  const primary = final?.primary,
    sold = r.e.sold,
    issued = numeric(primary) && sold && primary <= sold ? primary : null;
  const outstanding = ratio(r.e.cap ? 1e6 * r.e.cap : null, r.price);
  const terms = grid(
    ["Filed", "Form", "Low", "High", "Midpoint", "Proposed", "Cover changes"],
    docs.map((e, i) => {
      const prior = docs[i - 1]?.cover?.split(/\s+/) ?? [];
      const words = e.cover
        ?.split(/\s+/)
        .filter((w) => !prior.includes(w))
        .slice(0, 32)
        .join(" ");
      return [
        external(url(f, e), e.day),
        esc(e.form),
        fmt(e.low),
        fmt(e.high),
        fmt(e.low && e.high ? (e.low + e.high) / 2 : null),
        fmt(e.proposed),
        esc(words ?? "–"),
      ];
    }),
  );
  const passages = Object.entries(final?.passages ?? {})
    .map(
      ([label, v]) =>
        `<details><summary>${esc(label)}</summary><p>…${esc(v)}…</p>${external(url(f, final!), "Open original filing")}</details>`,
    )
    .join("");
  const inputs = [
    ["founder", "Founder shares before"],
    ["retained", "Founder shares after"],
    ["float", "Tradable shares"],
    ["shoe", "Overallotment exercised"],
    ["options", "Option shares"],
    ["warrants", "Warrants"],
    ["convert", "Convertible shares"],
  ]
    .map(([k, l]) => field(k, l, ""))
    .join("");
  const input = (name: string) => (value(name) ? setting(name, 0, 1e12) : null);
  let total = outstanding;
  const waterfall = grid(
    ["Stage", "Additional shares", "Total shares", "Valuation $m"],
    ["Base", "shoe", "options", "warrants", "convert"].map((k) => {
      const n = k === "Base" ? 0 : input(k);
      total = numeric(total) && numeric(n) ? total + n : null;
      return [
        k,
        fmt(n),
        fmt(total),
        fmt(total && r.price ? (total * r.price) / 1e6 : null),
      ];
    }),
  );
  return (
    stats({
      "Primary shares": fmt(issued),
      "Secondary shares": fmt(numeric(issued) && sold ? sold - issued : null),
      "Issuer gross ($m)": fmt(
        numeric(issued) && r.price ? (issued * r.price) / 1e6 : null,
      ),
      "Offered / post-issue": pc(ratio(sold, outstanding)),
      "Option shares": fmt(final?.option),
    }) +
    section(
      "Bookbuilding and amendments",
      terms,
      "Cover changes show newly observed words in the available excerpt. Counts are provisional.",
    ) +
    section(
      "Pricing ranges",
      chart(
        [
          ["Low", docs.map((e) => (e.form === "424B4" ? r.price : e.low))],
          ["High", docs.map((e) => (e.form === "424B4" ? r.price : e.high))],
        ],
        docs.map((e) => e.day),
        false,
      ),
    ) +
    section(
      "Amendment evidence",
      grid(
        ["Filed", "Topic", "Changed passage"],
        docs.flatMap((e, i) =>
          Object.entries(e.sections ?? {})
            .filter(([key, v]) => v !== docs[i - 1]?.sections?.[key])
            .map(([key, v]) => [external(url(f, e), e.day), esc(key), esc(v)]),
        ),
      ),
      "First matching passage per topic when different from the preceding document. Check original filings for omitted changes.",
    ) +
    section(
      "Planned use of proceeds",
      ["Growth", "Debt", "Acquisitions", "Other"]
        .map((k) => field(k, k + " $m", ""))
        .join("") +
        grid(
          ["Allocation", "Amount $m", "Share of entered total"],
          ["Growth", "Debt", "Acquisitions", "Other"].map((k) => [
            k,
            fmt(input(k)),
            pc(
              ratio(
                input(k),
                sum(
                  ["Growth", "Debt", "Acquisitions", "Other"].map(
                    (x) => input(x) ?? 0,
                  ),
                ),
              ),
            ),
          ]),
        ),
      "Enter amounts confirmed in the prospectus. Unspecified uses remain blank.",
    ) +
    section(
      "Prospectus evidence",
      passages || "No extracted passages for this selection.",
      "Review the original filing before relying on automated excerpts.",
    ) +
    section(
      "Share structure and dilution",
      inputs +
        `<p>Founder retention ${pc(ratio(input("retained"), input("founder")))} · Free float ${pc(ratio(input("float"), outstanding))} · Overallotment used ${pc(ratio(input("shoe"), final?.option))}</p>` +
        waterfall,
      "Enter verified share counts. Blank means unknown. Scenarios use the offer price.",
    ) +
    verified(f)
  );
}
type Audit = {
  families: number;
  familyTop: number;
  churn: Value;
  buyers: number;
  material: Value;
  revised: number;
  paired: number;
  quantity: number;
  price: number;
  interaction: number;
};
type Detail = Record<
  string,
  [string, string, number, number, number, number, string, number][]
>;
async function ownership(
  ctx: Context,
  r: Item,
  points: [string, Holding][],
  final?: Event,
) {
  const audit = await archive<Record<string, Record<string, Audit>>>("audit");
  const hist = points.slice().reverse(),
    dates = points.map((x) => x[0]);
  const report =
    section(
      "Reconciliation · " + r.t,
      grid(
        [
          "Quarter",
          "Reported",
          "Outstanding",
          "Source",
          "Ratio",
          "Managers",
          "Families",
          "Top 5",
          "Family top 5",
          "Revised shares",
        ],
        hist.map(([day, x]) => {
          const a = audit[day][r.t];
          return [
            day,
            fmt(x.shares),
            fmt(x.outstanding),
            x.source ?? "–",
            pc(x.own) + (numeric(x.own) && x.own > 1 ? " *" : ""),
            fmt(x.n),
            fmt(a.families),
            pc(x.top),
            pc(a.familyTop),
            ctx.asof === ctx.prices.dates.at(-1) ? fmt(a.revised) : "–",
          ];
        }),
      ),
      "* Above 100%. Check overlaps and security classes. Families group reviewed Vanguard and BlackRock CIKs. Revised shares include late filings.",
    ) +
    section(
      "Position changes",
      grid(
        [
          "Quarter",
          "Buying 3+ quarters",
          "Churn",
          "New weight / typical",
          "Matched",
          "Price $",
          "Shares $",
          "Interaction $",
        ],
        hist.map(([day]) => {
          const a = audit[day][r.t];
          return [
            day,
            fmt(a.buyers),
            pc(a.churn),
            fmt(a.material),
            fmt(a.paired),
            ...[a.price, a.quantity, a.interaction].map((x) =>
              a.paired ? fmt(x) : "–",
            ),
          ];
        }),
      ),
      "Churn is one minus overlapping manager weights. Changes use continuing positions and implied prices. New weights compare with median prior IPO entry.",
    );
  if (!dates.length) return report;
  const date = dates.at(-1)!;
  const load = (day: string) =>
    json<Detail>("./ownership/" + day + ".gz", true);
  const [names, now, prev] = await Promise.all([
    json<Record<string, string>>("./ownership/managers.gz", true),
    load(date),
    dates.length > 1 ? load(dates.at(-2)!) : Promise.resolve({} as Detail),
  ]);
  const ids = [
    ...new Set([...now[r.t], ...(prev[r.t] ?? [])].map((x) => x[0])),
  ];
  const labels = ids.map((id) => id + " · " + (names[id] ?? "Unknown"));
  const manager = ids[labels.indexOf(value("manager"))] ?? ids[0];
  const top = now[r.t]
    .filter((x) => x[2] > 0)
    .slice(0, 12)
    .map((a) => a[0]);
  const holdings = (data: Detail, id: string) =>
    ctx.all.flatMap((x) => {
      const row = data[x.t]?.find((a) => a[0] === id);
      return row && row[2] > 0 ? [{ x, usd: row[4] }] : [];
    });
  const baskets = top.map((id) => new Set(holdings(now, id).map((h) => h.x.t)));
  const pairs = top
    .flatMap((id, i) =>
      top.slice(i + 1).map((b, j) => {
        const a = baskets[i],
          other = baskets[i + j + 1],
          both = [...a].filter((x) => other.has(x));
        return {
          id,
          b,
          both,
          j: both.length / (a.size + other.size - both.length),
        };
      }),
    )
    .sort((a, b) => b.j - a.j);
  const exposure = (data: Detail, day: string) => {
    const a = holdings(data, manager),
      total = sum(a.map((x) => x.usd));
    return new Map(
      [
        (x: Item) => x.row.sec,
        (x: Item) =>
          !x.realCap
            ? "Unknown cap"
            : x.realCap >= 1000
              ? "Cap ≥ $1bn"
              : "Cap < $1bn",
        (x: Item) => (days(x.row.d, day) < 365 ? "Under one year" : "Older"),
      ].flatMap((fn) =>
        group(a, (h) => fn(h.x)).map(
          ([k, g]) => [k, ratio(sum(g.map((x) => x.usd)), total)] as const,
        ),
      ),
    );
  };
  const prior = exposure(prev, dates.at(-2) ?? date),
    current = exposure(now, date);
  const trail =
    value("trail") === "Full history" && manager
      ? await Promise.all(
          dates.map(async (d) => {
            const data =
              d === date ? now : d === dates.at(-2) ? prev : await load(d);
            const row = data[r.t]?.find((x) => x[0] === manager);
            return [
              d,
              esc(row?.[1] ?? "No record"),
              fmt(row?.[2]),
              fmt(row?.[4]),
              pc(row?.[5]),
              row?.[6] ?? "–",
            ];
          }),
        )
      : [];
  return (
    report +
    section(
      "Manager overlap · " + date,
      grid(
        ["Manager", "Manager", "Jaccard", "Shared IPOs"],
        pairs.map((p) => [
          esc(names[p.id] ?? p.id),
          esc(names[p.b] ?? p.b),
          pc(p.j),
          p.both.map(link).join(" "),
        ]),
      ),
      "Edges among the twelve largest reporting holders. Similarity divides shared IPOs by all distinct IPOs held by the pair.",
    ) +
    section(
      "Manager style and anchor review",
      select("manager", "Manager", labels) +
        select("trail", "Position history", [
          "Latest comparison",
          "Full history",
        ]) +
        grid(
          ["IPO exposure", dates.at(-2) ?? "Prior", date],
          [...new Set([...prior.keys(), ...current.keys()])].map((k) => [
            esc(k),
            pc(prior.get(k)),
            pc(current.get(k)),
          ]),
        ) +
        `<p>${esc(final?.passages?.["Anchor investors"] ?? "No extracted anchor passage.")}</p>` +
        (trail.length
          ? grid(
              [
                "Period",
                "Status",
                "Shares",
                "Value $",
                "Portfolio weight",
                "Filed",
              ],
              trail,
            )
          : ""),
      "Choose a verified manager from the latest two observations to review the quarterly trail. Full history downloads each available quarter. Industry, inflation-adjusted issue cap and maturity are separate dollar-weighted breakdowns within covered IPOs.",
    )
  );
}
export async function company(ctx: Context, view: string, r?: Item) {
  if (view === "IPO calendar") return calendar(ctx);
  if (!r) return section("No matching issuer", "Broaden the selection.");
  if (view === "Insiders") return insiders(ctx, r);
  const source: Filings = (await archive<Record<string, Filings>>("filings"))[
    r.t
  ] ?? { cik: "", events: [], former: [] };
  const f = {
    ...source,
    events: source.events.filter((e) => e.day <= ctx.asof),
  };
  const final = f.events.find((e) => e.acc === r.e.final);
  const heading = section(
    r.t + " · " + r.row.c,
    `<p>${esc(r.row.industry)} · ${r.row.d} · ${esc(r.backing)} · ${esc(r.method)} · ${f.cik ? external("https://www.sec.gov/edgar/browse/?CIK=" + f.cik, "CIK " + f.cik) : "CIK unavailable"} · <a href="ownership.html?t=${encodeURIComponent(r.t)}&amp;asof=${ctx.asof}">Institutional holders</a> · <a href="data.html?q=${encodeURIComponent(r.t)}&amp;asof=${ctx.asof}">Fundamentals data</a></p>`,
  );
  if (view === "Prospectus") return heading + prospectus(r, f, final);
  if (view === "Financial quality")
    return heading + (await financials(ctx, r, f));
  if (view === "Filing history") {
    const mode = value("kind") || "All";
    return (
      heading +
      filingNotes(ctx, r, f) +
      section(
        "SEC identity",
        esc(f.symbols?.join(" · ") || r.t),
        "Latest symbols associated with this CIK. Review merger and delisting filings for successor evidence.",
      ) +
      section(
        "Former names",
        grid(
          ["Issuer", "From", "To"],
          f.former
            .filter((a) => a.from <= ctx.asof)
            .map((a) => [esc(a.name), a.from, a.to <= ctx.asof ? a.to : "–"]),
        ),
      ) +
      section(
        "Filing timeline",
        select("kind", "Filter", [
          "All",
          "13D / 13G",
          "Registration",
          "Corporate actions",
          "Results",
        ]) +
          grid(
            ["Filed", "Form", "Items", "Accession", "20 sessions"],
            f.events
              .filter(
                (e) =>
                  mode === "All" ||
                  (mode === "13D / 13G"
                    ? /13[DG]/.test(e.form)
                    : mode === "Registration"
                      ? /^(S-|F-|424|RW)/.test(e.form)
                      : mode === "Results"
                        ? e.items.includes("2.02")
                        : /^(25|S-4|DEFM|15-)/.test(e.form)),
              )
              .reverse()
              .map((e) => [
                e.day,
                external(url(f, e), e.form),
                esc(e.items),
                esc(e.acc),
                tile(eventReturn(ctx, r, e.day)),
              ]),
          ),
      )
    );
  }
  const own = await json<Ownership>("./ownership/history.gz", true);
  const positions = own.periods
    .filter((p) => p.asof <= ctx.asof)
    .flatMap((p) =>
      p.rows
        .filter((x) => x.t === r.t)
        .map((x) => [p.date, x] as [string, Holding]),
    );
  if (view === "Ownership audit")
    return heading + (await ownership(ctx, r, positions, final));
  const { prices } = ctx;
  if (view === "Share supply") {
    const lock = own.lockups[r.t],
      vol = mean(r.bars.slice(-20).map((b) => b[3])),
      units = setting("release", 0, 1e12),
      price = setting("follow", 0);
    return (
      heading +
      section(
        "Release calendar",
        field("release", "Shares becoming tradable", "") +
          field("trigger", "Early release price", "") +
          field("period", "Required closes", 5) +
          stats({
            Scheduled: lock?.[0] ?? "–",
            "Days of volume": fmt(ratio(units || null, vol)),
            "Closes above trigger": value("trigger")
              ? r.bars
                  .slice(-Math.max(1, setting("period", 5)))
                  .filter((b) => b[2] >= setting("trigger", 0)).length
              : "–",
          }) +
          esc(
            final?.passages?.["Early release"] ??
              "No extracted early-release clause.",
          ),
        "Scenario uses the last 20 observed sessions. Verify contractual conditions in the prospectus.",
      ) +
      section(
        "Resales and follow-ons",
        field("follow", "Scenario price", "") +
          grid(
            [
              "Filed",
              "Form",
              "Prior close",
              "Scenario discount",
              "20 sessions",
              "Filing passage",
            ],
            f.events
              .filter(
                (e) =>
                  ["424B3", "424B5", "S-3", "F-3", "144"].includes(e.form) &&
                  e.day > r.row.d,
              )
              .map((e) => {
                const prior = r.bars
                  .filter((b) => prices.dates[b[0]] < e.day)
                  .at(-1)?.[2];
                return [
                  e.day,
                  external(url(f, e), e.form),
                  fmt(prior),
                  pc(price && prior ? 1 - price / prior : null),
                  tile(eventReturn(ctx, r, e.day)),
                  esc(e.supply ?? "–"),
                ];
              }),
          ),
      ) +
      filingNotes(ctx, r, f) +
      section(
        "All scheduled releases",
        grid(
          ["IPO", "Release", "Source accession"],
          ctx.rows
            .filter((x) => own.lockups[x.t])
            .sort((a, b) =>
              own.lockups[a.t][0].localeCompare(own.lockups[b.t][0]),
            )
            .map((x) => [
              link(x.t),
              own.lockups[x.t][0],
              esc(own.lockups[x.t][3]),
            ]),
        ),
      )
    );
  }
  const peers = ctx.all.filter(
    (x) => x.t !== r.t && x.row.industry && x.row.industry === r.row.industry,
  );
  const distance = (x: Item) =>
    Math.abs(x.row.y - r.row.y) +
    (numeric(x.age) && numeric(r.age) ? Math.abs(x.age - r.age) / 5 : 2) +
    (x.realCap && r.realCap ? Math.abs(Math.log(x.realCap / r.realCap)) : 2);
  const matches = peers.sort((a, b) => distance(a) - distance(b)).slice(0, 10);
  const measures: Record<string, (x: Item) => Value> = {
    Age: (x) => x.age,
    "Real cap": (x) => x.realCap,
    "P/S": (x) => x.multiple,
    Margin: (x) => x.margin,
    Return: (x) => x.ret,
    Excess: (x) => x.excess,
  };
  const idx = r.bars.map((b) => prices.dates[b[0]]),
    events = f.events.filter((e) => e.day >= r.row.d && !/13[DG]/.test(e.form));
  const marks = events
    .map(
      (e) =>
        [idx.findIndex((d) => d >= e.day), e.day + " " + e.form] as [
          number,
          string,
        ],
    )
    .filter((x) => x[0] >= 0);
  const ps = med(matches.map((x) => x.multiple));
  const reported = await archive<Record<string, Fact[]>>("financials");
  const priorDay = prices.dates[r.start - 1];
  const listed = peers.flatMap((peer) => {
    const close = peer.map.get(r.start - 1)?.[2];
    if (!close || peer.start >= r.start) return [];
    const history = (reported[peer.t] ?? [])
      .filter(
        (x) => x.filed <= priorDay && x.end <= priorDay && x.end >= peer.row.d,
      )
      .sort(
        (a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed),
      );
    const equity = history.filter((x) => x.shares && x.shares > 0).at(-1);
    const year = history
      .filter((x) => x.kind === "FY" && x.sales && x.sales > 0)
      .at(-1);
    if (!equity || !year) return [];
    const multiple = (close * equity.shares!) / year.sales!;
    return [{ peer, close, equity, year, multiple }];
  });
  const priorMedian = med(listed.map((x) => x.multiple));
  return (
    heading +
    stats({
      Offer: fmt(r.price),
      "Last close": fmt(r.bars.at(-1)?.[2]),
      Return: pc(r.ret),
      Excess: pc(r.excess),
      "P/S vs IPO peers": pc(change(ps, r.multiple)),
      "P/S vs listed peers": pc(change(priorMedian, r.multiple)),
    }) +
    section(
      "Price and filings",
      chart([["Close", r.bars.map((b) => b[2])]], idx, false, marks) +
        `<p>${events
          .slice(-6)
          .map((e) => external(url(f, e), e.form + " · " + e.day))
          .join(" · ")}</p>`,
      "Orange markers show observed corporate and offering filings.",
    ) +
    section(
      "Institutional adoption",
      chart(
        [["Managers", positions.map((x) => x[1].n)]],
        positions.map((x) => x[0]),
        false,
      ),
    ) +
    section(
      "Listed industry peers at pricing",
      grid(
        [
          "IPO",
          "Close " + (priorDay ?? "–"),
          "Shares (m)",
          "Balance date",
          "FY sales $m",
          "Year end",
          "P/S",
        ],
        listed.map(({ peer, close, equity, year, multiple }) => [
          link(peer.t),
          fmt(close),
          fmt(equity.shares),
          equity.end,
          fmt(year.sales),
          year.end,
          fmt(multiple),
        ]),
      ),
      "Previous trading close and latest positive share and annual revenue observations filed by that date. Limited to earlier tracked IPOs. Splits, stale balances and multiple classes can distort estimates.",
    ) +
    section(
      "Industry percentiles",
      grid(
        ["Measure", "Issuer", "Peer median", "Percentile", "Peers"],
        Object.entries(measures).map(([name, fn]) => {
          const v = fn(r),
            a = matches.map(fn).filter(numeric);
          return [
            name,
            fmt(v),
            fmt(med(a)),
            pc(
              numeric(v) && a.length
                ? a.filter((x) => x <= v).length / a.length
                : null,
            ),
            fmt(a.length),
          ];
        }),
      ),
    ) +
    section(
      "Matched IPOs",
      grid(
        ["Company", "Distance", "Age", "Cap $m", "P/S", "Return"],
        matches.map((x) => [
          link(x.t),
          fmt(distance(x)),
          fmt(x.age),
          fmt(x.realCap),
          fmt(x.multiple),
          tile(x.ret),
        ]),
      ),
      "Same GICS industry. Distance adds listing-year difference, age gap / 5 and absolute log cap ratio. Missing age or size adds two. Valuations use each IPO’s own listing date.",
    )
  );
}

function filingNotes(ctx: Context, r: Item, f: Filings) {
  type Observation = {
    day: string;
    acc: string;
    party: string;
    intent: string;
    shares: number | null;
    percent: number | null;
    successor: string;
  };
  const key = "events:" + r.t + "@" + r.row.d;
  const notes = storage<Observation[]>(key, []);
  const choices = f.events
    .filter((e) => /13[DG]|424B|S-3|F-3|8-K|25|S-4|DEFM/.test(e.form))
    .reverse();
  if (!choices.length) return "";
  setTimeout(() => {
    const read = (id: string) =>
      (document.getElementById(id) as HTMLInputElement).value.trim();
    document.getElementById("saveEvent")!.onclick = () => {
      const event = choices[Number(read("filing"))];
      const amount = (id: string) =>
        read(id) && Number.isFinite(Number(read(id))) ? Number(read(id)) : null;
      if (!read("party") && !read("successor")) return;
      notes.push({
        day: event.day,
        acc: event.acc,
        party: read("party"),
        intent: read("intent"),
        shares: amount("quantity"),
        percent: amount("stake"),
        successor: read("successor"),
      });
      store(key, notes);
      location.reload();
    };
    document.querySelectorAll<HTMLElement>("[data-delete-note]").forEach(
      (button) =>
        (button.onclick = () => {
          notes.splice(Number(button.dataset.deleteNote), 1);
          store(key, notes);
          location.reload();
        }),
    );
  });
  const prior = new Map<string, Observation>();
  const rows = notes
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x.day <= ctx.asof)
    .sort((a, b) => a.x.day.localeCompare(b.x.day))
    .map(({ x, i }) => {
      const prev = prior.get(x.party);
      prior.set(x.party, x);
      const event = choices.find((e) => e.acc === x.acc);
      return [
        event ? external(url(f, event), x.day + " " + event.form) : esc(x.day),
        esc(x.party),
        fmt(x.shares),
        fmt(x.percent),
        fmt(
          numeric(x.percent) && numeric(prev?.percent)
            ? x.percent - prev.percent
            : null,
        ),
        esc(x.intent),
        esc(x.successor),
        `<button data-delete-note="${i}">Delete</button>`,
      ];
    });
  return section(
    "Verified filing history",
    `<div class="filters"><select id="filing">${choices.map((e, i) => `<option value="${i}">${e.day} · ${esc(e.form)} · ${esc(e.acc)}</option>`).join("")}</select><input id="party" placeholder="Selling holder or filer"><input type="number" id="quantity" placeholder="Shares"><input id="stake" type="number" placeholder="Stake %"><input id="intent" placeholder="Intent or transaction"><input id="successor" placeholder="Successor ticker / CIK"><button id="saveEvent">Save observation</button></div>` +
      grid(
        [
          "Source",
          "Party",
          "Shares",
          "Stake %",
          "Change pp",
          "Intent",
          "Successor",
          "",
        ],
        rows,
      ),
    "Use the original filing to record selling holders, 13D or 13G changes and successor identifiers. Local records compare each party by exact name.",
  );
}
