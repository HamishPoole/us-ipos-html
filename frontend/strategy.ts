import {
  archive,
  change,
  chart,
  dev,
  drawdown,
  esc,
  field,
  fmt,
  grid,
  group,
  link,
  mean,
  med,
  moments,
  numeric,
  pc,
  quantile,
  ratio,
  resultTable,
  returns,
  section,
  select,
  setting,
  stats,
  storage,
  sum,
  tile,
  value,
  win,
  windowReturn,
  type Context,
  type Item,
  type Value,
} from "./studies";
import { analysis } from "./validation";
const basket = (a: Item[], label: string) =>
  a.length
    ? `<button data-basket="${esc(a.map((x) => x.t).join(","))}">${label} · ${a.length}</button>`
    : "–";
function heat(c: Context) {
  const delays = [0, 1, 5, 10, 20, 60],
    metric = value("metric") || "Median excess",
    paired = value("sample") !== "Available";
  const fn = (r: Item, d: number, h: number) =>
    windowReturn(r, d, h, metric === "Median excess");
  return section(
    "Entry delay × holding period",
    select("metric", "Statistic", [
      "Median excess",
      "Median return",
      "Win rate",
    ]) +
      select("sample", "Sample", ["Common by horizon", "Available"]) +
      grid(
        ["Hold", ...delays.map((d) => "Day " + d)],
        [5, 20, 60, 126, 252, 504].map((h) => {
          const rows = c.rows.filter(
            (r) => !paired || delays.every((d) => numeric(fn(r, d, h))),
          );
          return [
            String(h),
            ...delays.map((d) => {
              const a = rows.filter((r) => numeric(fn(r, d, h)));
              return basket(
                a,
                a.length < c.minimum
                  ? "Limited"
                  : tile(
                      (metric === "Win rate" ? win : med)(
                        a.map((r) => fn(r, d, h)),
                      ),
                    ),
              );
            }),
          ];
        }),
      ),
    "Session zero is the listing close. Common samples require every delay within each row. Click a cell to pin the underlying issuers.",
  );
}
function distribution(c: Context) {
  const rows = c.rows.filter((r) => numeric(r.ret)),
    a = rows.map((r) => r.ret!),
    m = mean(a),
    s = dev(a),
    q = quantile(a, 0.05);
  const bins = [
    -1,
    -0.75,
    -0.5,
    -0.3,
    -0.1,
    0,
    0.1,
    0.3,
    0.5,
    0.75,
    1,
    2,
    5,
    Infinity,
  ];
  const outcomes = group(c.rows, (r) => {
    const p = r.path.slice(c.entry);
    for (const v of p) {
      if (!numeric(v) || !p[0]) return "Incomplete";
      if (v >= p[0] * 2) return "Doubled first";
      if (v <= p[0] * 0.7) return "Lost 30% first";
    }
    return p.length === c.hold + 1 ? "Neither" : "Incomplete";
  });
  return (
    stats({
      "5th percentile": pc(q),
      Median: pc(med(a)),
      "95th percentile": pc(quantile(a, 0.95)),
      "Worst 5% mean": pc(mean(a.filter((x) => x <= q!))),
      Skew: fmt(s ? mean(a.map((x) => ((x - m!) / s) ** 3)) : null),
    }) +
    section(
      "Close-to-close returns",
      '<div id="brush">' +
        bins
          .slice(1)
          .map((hi, i) => {
            const b = rows.filter((r) => r.ret! >= bins[i] && r.ret! < hi);
            return `<div class="bin" data-bin="${i}">${basket(b, pc(bins[i]) + " to " + (isFinite(hi) ? pc(hi) : "∞"))}<i style="width:${(100 * b.length) / (a.length || 1)}%"></i></div>`;
          })
          .join("") +
        "</div>",
      "Lower bound included. Drag across rows to pin a range or click a label to pin one cohort.",
    ) +
    section(
      "Which milestone came first?",
      grid(
        ["Outcome", "Share of selected IPOs"],
        outcomes.map(([k, v]) => [basket(v, k), pc(v.length / c.rows.length)]),
      ),
      "Observed closes only. Incomplete paths stop at their first missing close.",
    )
  );
}
function paths(c: Context) {
  const recovery: { time: number; done: boolean }[] = [],
    vectors: { r: Item; v: number[] }[] = [];
  const table = c.rows.map((r) => {
    const p = r.path.slice(c.entry),
      first = p[0],
      missing = p.findIndex((x) => !numeric(x)),
      a = p.slice(0, missing < 0 ? p.length : missing).filter(numeric);
    const i = a.findIndex((x, j) => j > 0 && x < a[j - 1]);
    if (i >= 0) {
      const j = a.findIndex((x, k) => k > i && x >= a[i - 1]);
      recovery.push({ time: (j < 0 ? a.length - 1 : j) - i, done: j >= 0 });
    }
    if (!first) return [link(r.t), "No entry", ...Array(8).fill("–")];
    const v = a.map((x) => x / first - 1);
    if (a.length === c.hold + 1)
      vectors.push({
        r,
        v: Array.from(
          { length: 21 },
          (_, j) => v[Math.round((j * c.hold) / 20)],
        ),
      });
    const d = drawdown(a);
    let night = 1,
      day = 1,
      ok = true;
    const dollars = a.map((x, j) => {
      const b = r.map.get(r.start + c.entry + j)!;
      if (j) {
        if (b[1]) {
          night *= b[1] / a[j - 1];
          day *= x / b[1];
        } else ok = false;
      }
      return x * b[3];
    });
    return [
      link(r.t),
      fmt(a.length - 1),
      pc(Math.max(...v)),
      pc(Math.min(...v)),
      pc(d.dd),
      fmt(d.longest),
      pc(ok ? night - 1 : null),
      pc(ok ? day - 1 : null),
      fmt(med(dollars.slice(0, 5))),
      pc(
        a.length >= 10
          ? change(med(dollars.slice(0, 5)), med(dollars.slice(-5)))
          : null,
      ),
    ];
  });
  let survival = 1;
  const curve = Array.from(
    { length: Math.max(-1, ...recovery.map((x) => x.time)) + 1 },
    (_, i) => {
      const risk = recovery.filter((x) => x.time >= i),
        done = risk.filter((x) => x.done && x.time === i);
      survival *= 1 - done.length / risk.length;
      return 1 - survival;
    },
  );
  vectors.sort((a, b) => a.v[20] - b.v[20]);
  let centers = [0.15, 0.5, 0.85].map(
    (q) => vectors[Math.floor(q * vectors.length)]?.v,
  );
  const dist = (a: number[], b: number[]) =>
    sum(a.map((x, i) => (x - b[i]) ** 2));
  const assign = () =>
    group(vectors, ({ v }) => {
      const ds = centers.map((x) => dist(x, v));
      return String(ds.indexOf(Math.min(...ds)));
    });
  for (let n = 0; n < 12; n++)
    for (const [i, g] of assign())
      centers[+i] = g[0].v.map((_, j) => mean(g.map((x) => x.v[j]))!);
  const groups = assign();
  const spread = (id: string) => {
    const bid = setting(id + "bid", 0),
      ask = setting(id + "ask", 0);
    return bid && ask >= bid ? (2 * (ask - bid)) / (ask + bid) : null;
  };
  return (
    section(
      "Path clusters",
      chart(
        groups.map(([i]) => ["Group " + (+i + 1), centers[+i]]),
        Array.from({ length: 21 }, (_, j) =>
          String(Math.round((j * c.hold) / 20)),
        ),
      ) +
        groups
          .map(
            ([i, g]) =>
              basket(
                g.map((x) => x.r),
                "Group " + (+i + 1),
              ) +
              " Nearest " +
              g
                .sort((a, b) => dist(a.v, centers[+i]) - dist(b.v, centers[+i]))
                .slice(0, 3)
                .map((x) => link(x.r.t))
                .join(" "),
          )
          .join("<br>"),
      "K-means with up to three groups using 21 normalized closes on complete paths.",
    ) +
    section(
      "Probability of regaining the first lost peak",
      chart([["Recovered", curve]]),
      `Kaplan–Meier estimate by sessions since first decline. ${recovery.length} declines, ${recovery.filter((x) => !x.done).length} censored at last continuous close.`,
    ) +
    section(
      "Excursions and liquidity",
      grid(
        [
          "IPO",
          "Sessions",
          "Best",
          "Worst",
          "Drawdown",
          "Longest below peak",
          "Overnight",
          "Intraday",
          "First 5 median $",
          "Last 5 change",
        ],
        table,
      ),
      "Through the earlier of exit or first gap. Overnight and intraday components compound multiplicatively.",
    ) +
    section(
      "Quoted spread check",
      ["Early", "Late"]
        .map(
          (k) =>
            field(k + "bid", k + " bid", "") +
            field(k + "ask", k + " ask", "") +
            pc(spread(k)),
        )
        .join(" "),
      "Historical quotes unavailable. Enter verified bid and ask pairs to compare spreads relative to the midpoint.",
    )
  );
}
function market(c: Context) {
  const m = c.prices.market;
  const regimes = [
    (r: Item) => {
      const a = m.TNX[r.start - 64],
        b = m.TNX[r.start - 1];
      return !numeric(a) || !numeric(b)
        ? "Unknown"
        : b - a > 0.25
          ? "Rising"
          : a - b > 0.25
            ? "Falling"
            : "Stable";
    },
    (r: Item) => {
      const v = m.VIX[r.start - 1];
      return !numeric(v)
        ? "Unknown"
        : v < 15
          ? "Low"
          : v < 25
            ? "Middle"
            : "High";
    },
    (r: Item) => {
      const prior = c.all.filter((x) => x.start < r.start);
      return !prior.length
        ? "First observed"
        : r.start - Math.max(...prior.map((x) => x.start)) >= 20
          ? "Reopening"
          : "Continuing";
    },
  ];
  const n = Math.max(5, Math.floor(setting("rolling", 60, 252)));
  const focus = c.rows.find((x) => x.t === value("focus")) ?? c.rows[0];
  function sensitivity(r: Item, end: number) {
    const pairs = r.bars
      .filter((b) => b[0] <= end && b[0] > end - n)
      .map(([i, , x]) => [
        change(r.map.get(i - 1)?.[2], x),
        change(r.bench[i - 1], r.bench[i]),
      ])
      .filter((p) => p.every(numeric)) as number[][];
    return pairs.length === n
      ? moments(
          pairs.map((p) => p[0]),
          pairs.map((p) => p[1]),
        )
      : null;
  }
  return (
    regimes
      .map((fn, i) =>
        resultTable(
          [
            "10-year yield · 63 sessions ±25 bp",
            "Prior VIX · thresholds 15 and 25",
            "Issuance gap · 20 sessions",
          ][i],
          group(c.rows, fn).map(([k, a]) => [k, a.map((x) => x.excess)]),
          "Benchmark excess by conditions before listing. Use sector and size filters to narrow comparisons.",
        ),
      )
      .join("") +
    section(
      "Rolling sensitivity",
      field("rolling", "Sessions", 60) +
        (focus
          ? select(
              "focus",
              "Issuer",
              c.rows.map((x) => x.t),
            ) +
            chart(
              [["Beta", focus.bars.map((b) => sensitivity(focus, b[0])?.beta)]],
              focus.bars.map((b) => c.prices.dates[b[0]]),
              false,
            )
          : "") +
        grid(
          [
            "IPO",
            "Last close date",
            "Beta",
            "Correlation",
            "Daily residual σ",
            "Sector pressure",
          ],
          c.rows.map((r) => {
            const end = r.bars.at(-1)?.[0],
              x = end ? sensitivity(r, end) : null;
            const volume = (a: number, b: number) =>
              sum(
                c.all
                  .filter(
                    (t) =>
                      t.row.sec === r.row.sec &&
                      r.start - t.start > a &&
                      r.start - t.start <= b,
                  )
                  .map((t) => t.proceeds ?? 0),
              );
            return [
              link(r.t),
              end ? c.prices.dates[end] : "–",
              fmt(x?.beta),
              fmt(x?.corr),
              pc(x?.residual),
              fmt(ratio(volume(0, 21), volume(21, 273) / 12)),
            ];
          }),
        ),
      "Requires a complete window. Sector pressure divides known preceding 21-session proceeds by the prior 252-session monthly average.",
    )
  );
}

function index(c: Context) {
  const cap = value("weight") === "Issue cap",
    dates = c.prices.dates.slice(0, c.last + 1);
  const daily = new Map<number, { r: Item; ret: number; w: number }[]>();
  for (const r of c.rows)
    for (const [i, , p] of r.bars) {
      if (i <= r.start + c.entry || i > r.end) continue;
      const ret = change(r.map.get(i - 1)?.[2], p),
        w = cap ? r.e.cap : 1;
      if (numeric(ret) && w) {
        if (!daily.has(i)) daily.set(i, []);
        daily.get(i)!.push({ r, ret, w });
      }
    }
  let nav = 1;
  const curve = dates.map((_, i) => {
    const a = daily.get(i);
    if (a) nav *= 1 + sum(a.map((x) => x.ret * x.w)) / sum(a.map((x) => x.w));
    return nav - 1;
  });
  const months = group(
    [...daily.keys()].sort((a, b) => a - b),
    (i) => dates[i].slice(0, 7),
  );
  return (
    section(
      "Rolling IPO index",
      select("weight", "Daily weighting", ["Equal", "Issue cap"]) +
        chart([["Cumulative price return", curve]], dates),
      "Rebalanced at each prior close within the chosen entry and holding window. Missing daily pairs are excluded and empty days earn zero. Gross descriptive index.",
    ) +
    section(
      "Listing vintage × calendar month",
      grid(
        ["Listing", ...months.map((x) => x[0])],
        group(c.rows, (r) => r.row.d.slice(0, 7))
          .sort()
          .map(([m]) => [
            m,
            ...months.map(([, days]) => {
              let level = 1,
                seen = false;
              for (const i of days) {
                const a = daily.get(i)!.filter((x) => x.r.row.d.startsWith(m));
                if (a.length) {
                  seen = true;
                  level *=
                    1 + sum(a.map((x) => x.ret * x.w)) / sum(a.map((x) => x.w));
                }
              }
              return tile(seen ? level - 1 : null);
            }),
          ]),
      ),
    )
  );
}
async function banks(c: Context) {
  const f =
    await archive<
      Record<string, { events: { day: string; banks?: string[] }[] }>
    >("filings");
  const pairs = c.rows.flatMap((r) => {
    const a = [
      ...new Set(
        f[r.t]?.events.filter((e) => e.day <= c.asof && e.banks?.length).at(-1)
          ?.banks ?? [],
      ),
    ].sort();
    return a.flatMap((x, i) =>
      a.slice(i + 1).map((y) => ({ r, key: x + " + " + y })),
    );
  });
  const years = group(c.rows, (x) => String(x.row.y)).sort();
  const ranked = years.map(([y, a]) =>
    group(
      a.filter((x) => x.e.lead),
      (x) => x.e.lead!,
    )
      .map(([name, v]) => ({
        name,
        y,
        n: v.filter((r) => numeric(r.excess)).length,
        m: med(v.map((r) => r.excess)),
      }))
      .filter((x) => x.n >= c.minimum)
      .sort((a, b) => b.m! - a.m!),
  );
  return (
    section(
      "Lead bank persistence",
      grid(
        ["Year", "Lead", "N", "Median excess", "Rank", "Next cohort rank"],
        ranked.flatMap((a, i) =>
          a.map((x, j) => [
            x.y,
            esc(x.name),
            fmt(x.n),
            tile(x.m),
            fmt(j + 1),
            String(
              (ranked[i + 1]?.findIndex((y) => x.name === y.name) ?? -1) + 1 ||
                "–",
            ),
          ]),
        ),
      ),
      "Minimum sample applies per bank and listing year. Lower the threshold for sparse cohorts.",
    ) +
    resultTable(
      "Recurring bookrunner pairs",
      group(pairs, (x) => x.key)
        .filter(([, a]) => a.length > 1)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([k, a]) => [k, a.map((x) => x.r.excess)]),
      "Extracted from available IPO prospectus covers. Use the sector filter for industry comparisons.",
    )
  );
}
export async function strategy(c: Context, v: string) {
  let body = "";
  if (v === "Entry & exit") body = heat(c);
  else if (v === "Distribution") body = distribution(c);
  else if (v === "Price paths") body = paths(c);
  else if (v === "Market context") body = market(c);
  else if (v === "IPO index") body = index(c);
  else if (v === "Industry & banks") body = await banks(c);
  else if (v === "Cohort comparison") {
    const pinned = value("comparison")
        ? value("comparison").split(",")
        : storage<string[]>("pin", []),
      b = c.all.filter((r) => pinned.includes(r.t));
    body =
      resultTable(
        "Same dates and holding rules",
        [
          ["Current", c.rows.map((r) => r.ret)],
          ["Pinned", b.map((r) => r.ret)],
          ["Current excess", c.rows.map((r) => r.excess)],
          ["Pinned excess", b.map((r) => r.excess)],
        ],
        "Shared issuers " + c.rows.filter((r) => pinned.includes(r.t)).length,
      ) + section("Pinned listings", b.map((r) => link(r.t)).join(" · "));
  } else body = await analysis(c, v);
  return '<div id="selection"></div>' + body;
}

export function brush(c: Context) {
  const plot = document.getElementById("brush");
  if (!plot) return;
  let y = 0;
  const index = (e: PointerEvent) =>
    Math.floor(
      ((e.clientY - plot.getBoundingClientRect().top) /
        plot.getBoundingClientRect().height) *
        13,
    );
  plot.onpointerdown = (e) => {
    plot.setPointerCapture(e.pointerId);
    y = index(e);
  };
  plot.onpointerup = (e) => {
    const end = index(e),
      bins = plot.querySelectorAll<HTMLElement>("[data-basket]");
    const selected = new Set<string>();
    for (const button of bins) {
      const i = Number(button.parentElement!.dataset.bin);
      if (i >= Math.min(y, end) && i <= Math.max(y, end))
        for (const t of button.dataset.basket!.split(",")) selected.add(t);
    }
    const rows = c.rows
      .filter((r) => selected.has(r.t))
      .sort((a, b) => a.ret! - b.ret!);
    if (!rows.length) return;
    localStorage.setItem("ipo:pin", JSON.stringify(rows.map((x) => x.t)));
    document.getElementById("selection")!.innerHTML = section(
      "Pinned range",
      rows.map((x) => link(x.t) + " " + pc(x.ret)).join(" · "),
    );
  };
}
