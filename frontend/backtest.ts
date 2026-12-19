import {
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
  numeric,
  pc,
  ratio,
  returns,
  section,
  select,
  setting,
  stats,
  storage,
  store,
  sum,
  tile,
  value,
  type Context,
  type Item,
} from "./studies";
type Settlement = { date: string; price: number; reason: string };
type Ledger = Record<string, Settlement>;
type Trade = {
  r: Item;
  day: number;
  shares: number;
  cost: number;
  mark: number;
  last: number;
  closed: string;
  net: number;
  capacity: number;
  pnl: Map<number, number>;
};
type Paper = {
  date: string;
  cash: number;
  positions: [string, number, number][];
  history: Record<string, number>;
};
const modes = ["Equal", "Inverse volatility", "Issue cap"];
function simulate(c: Context, mode: string, mult: number) {
  const initial = Math.max(1, setting("capital", 100000)),
    limit = setting("limit", 5, 100) / 100,
    target = setting("size", 2, 100) / 100,
    participation = setting("participation", 1, 100) / 100;
  const commission = mult * setting("commission", 1),
    cost = (mult * (setting("spread", 10) / 2 + setting("slip", 5))) / 10000;
  const dates = c.prices.dates,
    ledger = storage<Ledger>("settlements", {});
  const pending = new Map(
    group(
      c.rows.filter((r) => r.start >= 0),
      (r) => String(r.start + c.entry),
    ),
  );
  const trades: Trade[] = [],
    open = new Set<Trade>(),
    levels: number[] = [],
    cashSeries: number[] = [],
    counts: number[] = [],
    concentration: number[] = [],
    changes: number[] = [];
  let cash = initial,
    nav = cash,
    fees = 0,
    blocked = 0,
    clipped = 0;
  const start = Math.max(
    0,
    Math.min(
      c.last,
      ...c.rows.filter((x) => x.start >= 0).map((x) => x.start + c.entry),
    ),
  );
  let peak = nav,
    peakDay = -1,
    trough = -1,
    worst = 0,
    high = -1;
  for (let i = start; i <= c.last; i++) {
    const exposure: Record<string, number> = {};
    for (const t of open) {
      const bar = t.r.map.get(i),
        settle = ledger[t.r.t],
        before = t.mark * t.shares;
      if (bar) {
        t.mark = bar[2];
        t.last = i;
      }
      const terminal =
        settle && settle.date > dates[t.day] && settle.date <= dates[i];
      if (terminal || (bar && i >= t.r.end)) {
        const gross = (terminal ? settle.price : t.mark) * t.shares;
        const fee = terminal ? 0 : Math.min(gross, commission + gross * cost);
        t.net = gross - fee;
        fees += fee;
        cash += t.net;
        t.closed = dates[i] + (terminal ? " " + settle.reason : "");
        open.delete(t);
      }
      t.pnl.set(i, (t.closed ? t.net : t.mark * t.shares) - before);
    }
    const candidates = pending.get(String(i)) ?? [];
    const budget = nav;
    for (const r of candidates.slice().sort((a, b) => a.t.localeCompare(b.t))) {
      const price = r.map.get(i)?.[2],
        prior = r.map.get(i - 1);
      if (!price || !c.hold) {
        blocked++;
        continue;
      }
      let weight = target;
      if (mode === modes[1]) {
        const vol = dev(
          returns(
            Array.from({ length: 21 }, (_, j) => r.map.get(i - 21 + j)?.[2]),
          ).filter(numeric),
        );
        if (
          !vol ||
          i - r.start < 21 ||
          !Array.from({ length: 21 }, (_, j) => r.map.has(i - 21 + j)).every(
            Boolean,
          )
        ) {
          blocked++;
          continue;
        }
        weight *= 0.03 / vol;
      }
      if (mode === modes[2]) {
        if (!r.e.cap) {
          blocked++;
          continue;
        }
        weight *= r.e.cap / 1000;
      }
      const capacity = prior ? prior[2] * prior[3] * participation : 0;
      const wanted = budget * Math.min(limit, weight),
        constrained = value("capacity") === "Enforce";
      if (wanted > capacity) clipped++;
      const shares = Math.floor(
        Math.min(
          wanted,
          constrained ? capacity : Infinity,
          (cash - commission) / (1 + cost),
        ) / price,
      );
      if (shares <= 0) {
        blocked++;
        continue;
      }
      const gross = shares * price,
        fee = commission + gross * cost;
      cash -= gross + fee;
      fees += fee;
      const t = {
        r,
        day: i,
        shares,
        cost: gross + fee,
        mark: price,
        last: i,
        net: 0,
        closed: "",
        capacity,
        pnl: new Map([[i, -fee]]),
      };
      trades.push(t);
      open.add(t);
    }
    const prev = nav;
    nav = cash;
    for (const t of open) {
      const k = t.r.row.sec;
      nav += t.shares * t.mark;
      exposure[k] = (exposure[k] ?? 0) + t.shares * t.mark;
    }
    changes.push(nav - prev);
    levels.push(nav);
    cashSeries.push(cash);
    counts.push(open.size);
    concentration.push(Math.max(0, ...Object.values(exposure)) / (nav || 1));
    if (nav >= peak) {
      peak = nav;
      high = i;
    }
    if (nav / peak - 1 < worst) {
      worst = nav / peak - 1;
      peakDay = high;
      trough = i;
    }
  }
  return {
    initial,
    nav,
    cash,
    trades,
    levels,
    cashSeries,
    counts,
    concentration,
    changes,
    peakDay,
    trough,
    fees,
    blocked,
    clipped,
    start,
    dates: dates.slice(start, c.last + 1),
    stale: [...open].filter((t) => t.last < c.last || t.r.end <= c.last),
  };
}
type Run = ReturnType<typeof simulate>;
const pnl = (t: Trade) => (t.closed ? t.net : t.mark * t.shares) - t.cost;
function attribution(s: Run) {
  const m = mean(s.changes) ?? 0,
    variance = sum(s.changes.map((x) => (x - m) ** 2));
  const table = (groups: [string, Trade[]][]) =>
    grid(
      [
        "Group",
        "Trades",
        "Cost $",
        "Open $",
        "P&L $",
        "Volatility share",
        "Worst drawdown $",
      ],
      groups.map(([k, a]) => {
        let cov = 0,
          drop = 0;
        for (const t of a)
          for (const [i, x] of t.pnl) {
            cov += x * (s.changes[i - s.start] - m);
            if (i > s.peakDay && i <= s.trough) drop += x;
          }
        return [
          esc(k),
          fmt(a.length),
          fmt(sum(a.map((x) => x.cost))),
          fmt(sum(a.map((x) => (x.closed ? 0 : x.shares * x.mark)))),
          fmt(sum(a.map(pnl))),
          pc(ratio(cov, variance)),
          fmt(drop),
        ];
      }),
    );
  return (
    section(
      "Concurrent exposure",
      chart(
        [
          ["Largest sector", s.concentration],
          ["Cash", s.levels.map((x, i) => ratio(s.cashSeries[i], x))],
        ],
        s.dates,
      ) + chart([["Open positions", s.counts]], s.dates, false),
      "Weights use daily closing marks. Volatility shares use covariance with daily dollar P&L divided by portfolio P&L variance. Drawdown contributions span the portfolio peak to trough.",
    ) +
    section(
      "By listing year",
      table(group(s.trades, (t) => String(t.r.row.y))),
    ) +
    section("By sector", table(group(s.trades, (t) => t.r.row.sec))) +
    section(
      "By entry rule",
      table([[value("rule") || "All listings", s.trades]]),
    ) +
    section("By issuer", table(group(s.trades, (t) => t.r.t)))
  );
}
function positions(c: Context, s: Run) {
  const ledger = storage<Ledger>("settlements", {});
  setTimeout(() => {
    document.getElementById("settle")!.onclick = () => {
      const read = (id: string) =>
        (document.getElementById(id) as HTMLInputElement).value;
      if (
        !read("ticker") ||
        !read("date") ||
        !read("payout") ||
        Number(read("payout")) < 0
      )
        return;
      ledger[read("ticker")] = {
        date: read("date"),
        price: Number(read("payout")),
        reason: read("reason"),
      };
      store("settlements", ledger);
      location.reload();
    };
    document.querySelectorAll<HTMLElement>("[data-remove]").forEach(
      (el) =>
        (el.onclick = () => {
          delete ledger[el.dataset.remove!];
          store("settlements", ledger);
          location.reload();
        }),
    );
  });
  return (
    section(
      "Positions",
      grid(
        [
          "IPO",
          "Entry",
          "Shares",
          "Cost $",
          "Capacity $",
          "Last quote",
          "Exit / status",
          "P&L $",
        ],
        s.trades.map((t) => [
          link(t.r.t),
          c.prices.dates[t.day],
          fmt(t.shares),
          fmt(t.cost),
          fmt(t.capacity),
          c.prices.dates[t.last],
          esc(t.closed || (s.stale.includes(t) ? "Unresolved" : "Open")),
          fmt(pnl(t)),
        ]),
      ),
    ) +
    section(
      "Terminal proceeds",
      `<div class="filters"><select id="ticker">${s.trades.map((t) => `<option>${esc(t.r.t)}</option>`).join("")}</select><input type="date" id="date"><input id="payout" type="number" min="0" placeholder="Cash per share"><select id="reason"><option>Acquisition</option><option>Bankruptcy</option><option>Other</option></select><button id="settle">Record payout</button></div>` +
        grid(
          ["IPO", "Date", "Cash / share", "Event", ""],
          Object.entries(ledger).map(([k, x]) => [
            esc(k),
            esc(x.date),
            fmt(x.price),
            esc(x.reason),
            `<button data-remove="${esc(k)}">Remove</button>`,
          ]),
        ),
      "Enter verified cash-equivalent proceeds, including zero recoveries. Local overrides apply to all simulations on the first session on or after that date while held.",
    )
  );
}
function paper(c: Context, s: Run) {
  const papers = storage<Record<string, Paper>>("paper", {});
  setTimeout(() => {
    document.getElementById("freeze")!.onclick = () => {
      const name = (
        document.getElementById("name") as HTMLInputElement
      ).value.trim();
      if (!name || Object.hasOwn(papers, name)) return;
      papers[name] = {
        date: c.asof,
        cash: s.cash,
        positions: s.trades
          .filter((t) => !t.closed)
          .map((t) => [t.r.t, t.shares, t.mark]),
        history: { [c.asof]: s.nav },
      };
      store("paper", papers);
      location.reload();
    };
  });
  return (
    section(
      "Freeze current holdings",
      '<input id="name" placeholder="Unique name"><button id="freeze">Save portfolio</button>',
      "Freezes cash and open positions in this browser. Revisit after a refresh to record new valuations. Static shares, no future trades or payouts.",
    ) +
    Object.entries(papers)
      .filter(([, p]) => p.date <= c.asof)
      .map(([name, p]) => {
        let nav = p.cash,
          complete = true;
        const table = grid(
          ["IPO", "Shares", "Initial", "Current", "Return"],
          p.positions.map(([k, n, x]) => {
            const y = c.all.find((r) => r.t === k)?.map.get(c.last)?.[2];
            if (y) nav += y * n;
            else complete = false;
            return [link(k), fmt(n), fmt(x), fmt(y), pc(change(x, y))];
          }),
        );
        if (complete) {
          p.history[c.asof] = nav;
          store("paper", papers);
        }
        const days = Object.keys(p.history)
          .filter((d) => d <= c.asof)
          .sort();
        return section(
          name,
          table +
            grid(
              ["Snapshot", "Equity $"],
              days.map((d) => [d, fmt(p.history[d])]),
            ),
          p.date +
            " · Cash $" +
            fmt(p.cash) +
            (complete ? "" : " · Missing marks prevent a complete valuation"),
        );
      })
      .join("")
  );
}
export function backtest(c: Context, v: string) {
  if (value("rule") === "First day" && c.entry === 0)
    return section(
      "Choose a later entry",
      "A first-day return screen requires a delay of at least one session.",
    );
  const mode = modes.includes(value("mode")) ? value("mode") : modes[0];
  const s = simulate(c, mode, 1);
  const head =
    section(
      "Simulation settings",
      '<div class="filters">' +
        select("mode", "Sizing", modes) +
        field("capital", "Initial cash", 100000) +
        field("size", "Target %", 2) +
        field("limit", "Max entry %", 5) +
        field("commission", "Per trade $", 1) +
        field("spread", "Full spread bp", 10) +
        field("slip", "Slippage bp", 5) +
        field("participation", "Volume %", 1) +
        select("capacity", "Capacity", ["Report", "Enforce"]) +
        "</div>",
      "Hypothetical closing fills, whole shares, prior NAV, exits before purchases in ticker order. Capacity uses previous daily dollar volume. Enforcement excludes day zero. Missing exits wait for a quote or payout. Stale holdings retain last marks. Screens can contain revised information. No dividends, taxes or cash interest.",
    ) +
    stats({
      "Equity $": fmt(s.nav),
      "Cash $": fmt(s.cash),
      "Net return": pc(s.nav / s.initial - 1),
      Drawdown: pc(drawdown([s.initial, ...s.levels]).dd),
      "Costs $": fmt(s.fees),
      Trades: s.trades.length,
      Skipped: s.blocked,
      "Above capacity": s.clipped,
      Unresolved: s.stale.length,
    });
  if (v === "Positions") return head + positions(c, s);
  if (v === "Paper portfolios") return head + paper(c, s);
  if (v === "Risk & attribution") return head + attribution(s);
  const market =
    c.prices.market[value("benchmark") === "IWM" ? "IWM" : "SP500"];
  return (
    head +
    section(
      "Account value",
      chart(
        [
          ["Portfolio", s.levels.map((x) => x / s.initial - 1)],
          [
            "Broad comparison",
            s.dates.map((_, i) => change(market[s.start], market[i + s.start])),
          ],
        ],
        s.dates,
      ),
      "Passive comparison uses IWM when selected, otherwise S&P 500. The account holds cash between opportunities.",
    ) +
    section(
      "Sizing and execution costs",
      grid(
        [
          "Sizing",
          "Cost multiplier",
          "Trades",
          "Costs $",
          "Net return",
          "Drawdown",
          "Max holdings",
          "Unresolved",
        ],
        modes.flatMap((k) =>
          [0, 1, 2].map((mult) => {
            const r = simulate(c, k, mult);
            return [
              k,
              fmt(mult),
              fmt(r.trades.length),
              fmt(r.fees),
              tile(r.nav / r.initial - 1),
              pc(drawdown([r.initial, ...r.levels]).dd),
              fmt(Math.max(0, ...r.counts)),
              fmt(r.stale.length),
            ];
          }),
        ),
      ),
      "Same candidate list. Inverse volatility scales target by 3% divided by prior 20-session daily volatility and requires 21 prior closes. Cap sizing scales by issue capitalization relative to $1 billion. Limits and cash may change fills.",
    )
  );
}
