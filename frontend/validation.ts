import {
  dev,
  esc,
  features,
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
  section,
  select,
  setting,
  sum,
  tile,
  value,
  type Context,
  type Item,
} from "./studies";
import { json } from "./archive";
function ranks(a: number[]) {
  const order = a.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x),
    out: number[] = [];
  for (let i = 0; i < a.length; ) {
    let j = i + 1;
    while (j < a.length && order[j].x === order[i].x) j++;
    for (let k = i; k < j; k++) out[order[k].i] = (i + j - 1) / 2;
    i = j;
  }
  return out;
}
// Modified Gram-Schmidt with column dropping for exact aliases
function fit(columns: [string, number[]][], y: number[]) {
  const q: number[][] = [],
    names: string[] = [],
    upper: number[][] = [];
  const dot = (a: number[], b: number[]) => sum(a.map((x, i) => x * b[i]));
  for (const [name, x] of columns) {
    let z = x;
    const co = q.map((v) => {
      const w = dot(v, z);
      z = z.map((x, i) => x - w * v[i]);
      return w;
    });
    const norm = Math.sqrt(dot(z, z));
    if (norm < 1e-8 || q.length >= y.length - 1) continue;
    q.push(z.map((v) => v / norm));
    names.push(name);
    upper.push([...co, norm]);
  }
  const beta = q.map((x) => dot(x, y));
  for (let i = q.length - 1; i >= 0; i--) {
    beta[i] /= upper[i][i];
    for (let j = 0; j < i; j++) beta[j] -= upper[i][j] * beta[i];
  }
  return names.map((k, i) => [esc(k), fmt(100 * beta[i])]);
}
function regression(c: Context, key: string) {
  const f = features(c),
    names = Object.keys(f);
  const complete = c.rows.filter(
    (r) =>
      numeric(r.excess) &&
      numeric(f[key](r)) &&
      numeric(r.age) &&
      r.realCap &&
      r.realCap > 0,
  );
  const col = (fn: (r: Item) => number) => complete.map(fn);
  const controls: [string, number[]][] = [
    ["Intercept", col(() => 1)],
    [key, col((r) => f[key](r)!)],
    ["Age", col((r) => r.age!)],
    ["Log cap", col((r) => Math.log(r.realCap!))],
  ];
  for (const fn of [(r: Item) => r.row.sec, (r: Item) => String(r.row.y)])
    for (const [k] of group(complete, fn).slice(1))
      controls.push([k, col((r) => +(fn(r) === k))]);
  const matrix = names.map((k) => [
    esc(k),
    ...names.map((l) => {
      const a = c.rows.filter((r) => numeric(f[k](r)) && numeric(f[l](r)));
      return a.length >= c.minimum
        ? fmt(
            moments(
              ranks(a.map((r) => f[k](r)!)),
              ranks(a.map((r) => f[l](r)!)),
            ).corr,
          ) +
            " (" +
            a.length +
            ")"
        : "–";
    }),
  ]);
  const results = names
    .map((k) => {
      const a = c.rows.filter((r) => numeric(f[k](r)) && numeric(r.excess)),
        b = c.rows.filter((r) => !numeric(f[k](r)));
      const corr =
        a.length >= c.minimum
          ? moments(
              ranks(a.map((r) => f[k](r)!)),
              ranks(a.map((r) => r.excess!)),
            ).corr
          : null;
      const z = Math.abs(corr ?? 0) * Math.sqrt(Math.max(0, a.length - 1));
      const p = numeric(corr)
        ? Math.min(1, Math.exp(-0.717 * z - 0.416 * z * z))
        : null;
      return { k, a, b, corr, p, q: p };
    })
    .sort((a, b) => (a.p ?? 2) - (b.p ?? 2));
  let adj = 1;
  const tests = results.filter((x) => numeric(x.p));
  for (let i = tests.length - 1; i >= 0; i--)
    tests[i].q = adj = Math.min(adj, (tests[i].p! * tests.length) / (i + 1));
  return (
    section(
      "Conditional excess return",
      grid(
        ["Term", "Percentage points / unit"],
        complete.length >= Math.max(c.minimum, controls.length + 2)
          ? fit(
              controls,
              col((r) => r.excess!),
            )
          : [],
      ),
      `OLS on ${complete.length} complete records with sector and listing year indicators. First category omitted. Redundant columns dropped. Descriptive associations only.`,
    ) +
    section(
      "Factor coverage and multiple tests",
      grid(
        [
          "Factor",
          "Paired",
          "Rank ρ",
          "Approx p",
          "BH q",
          "Mean excess",
          "Missing",
          "Missing mean excess",
          "Age paired",
          "Age missing",
        ],
        results.map(({ k, a, b, corr, p, q }) => [
          esc(k),
          fmt(a.length),
          fmt(corr),
          pc(p),
          pc(q),
          pc(mean(a.map((x) => x.excess))),
          fmt(b.length),
          pc(mean(b.map((x) => x.excess))),
          fmt(med(a.map((x) => x.age))),
          fmt(med(b.map((x) => x.age))),
        ]),
      ),
      "Two-sided normal approximation to rank tests. Benjamini–Hochberg applies to the displayed eligible factors only. Dependence and small samples limit inference.",
    ) +
    section(
      "Spearman correlations",
      grid(["Pairwise", ...names], matrix),
      "Parentheses give common sample sizes.",
    )
  );
}
async function validation(c: Context, key: string) {
  const f = features(c)[key],
    a = c.rows.filter((x) => numeric(f(x)) && numeric(x.excess));
  const walk = group(a, (r) => String(r.row.y))
    .sort()
    .map(([y, b]) => {
      const train = a.filter((x) => c.prices.dates[x.end] < y + "-01-01"),
        cut = med(train.map(f));
      const avg = (u: Item[]) => mean(u.map((x) => x.excess));
      const hi = avg(train.filter((r) => f(r)! >= cut!)),
        lo = avg(train.filter((r) => f(r)! < cut!));
      if (train.length < c.minimum || !numeric(hi) || !numeric(lo))
        return [y, fmt(train.length), "Insufficient history", "–", "–", "–"];
      const test = b.filter((x) => f(x)! >= cut! === hi >= lo);
      return [
        y,
        fmt(train.length),
        (hi >= lo ? "≥ " : "< ") + fmt(cut),
        fmt(test.length),
        test.length >= c.minimum ? pc(avg(test)) : "–",
        pc(avg(b)),
      ];
    });
  const total = sum(a.map((x) => x.excess!)),
    trim = Math.floor(a.length * 0.05);
  const scores = a.map((x) => x.excess!).sort((a, b) => a - b);
  type Point = { t: string; excess: number; demand: number };
  const history = await json<{
    periods: { end: string; asof: string; rows: Point[] }[];
  }>("./ownership/history.gz", true);
  const set = new Set(c.rows.map((r) => r.t));
  const blocks = history.periods
    .filter((p) => p.asof <= c.asof && p.end <= c.asof)
    .map((p) =>
      p.rows.filter(
        (r) =>
          set.has(r.t) &&
          numeric(r.excess) &&
          numeric(r.demand) &&
          r.demand > 0,
      ),
    );
  const points = blocks.flat(),
    clusters = group(points, (r) => r.t).map((x) => x[1]);
  let seed = 831;
  const pick = (n: number) =>
    Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  const enough =
    clusters.length >= c.minimum &&
    blocks.filter((x) => x.length).length >= setting("periods", 4) &&
    points.length >= setting("obs", 20);
  function interval(byTime: boolean) {
    if (!enough) return "Insufficient observations";
    const groups = (byTime ? blocks : clusters).map((g) => [
      sum(g.map((x) => x.excess)),
      g.length,
    ]);
    const means: number[] = [];
    for (let b = 0; b < 500; b++) {
      let s = 0,
        n = 0;
      for (let i = 0; i < groups.length; ) {
        let j = pick(groups.length);
        for (let h = 0; h < (byTime ? 2 : 1) && i < groups.length; h++, i++) {
          const [v, k] = groups[(j + h) % groups.length];
          s += v;
          n += k;
        }
      }
      if (n) means.push(s / n);
    }
    return pc(quantile(means, 0.025)) + " to " + pc(quantile(means, 0.975));
  }
  return (
    section(
      "Walk-forward · " + key,
      grid(
        [
          "Test year",
          "Training N",
          "Frozen rule",
          "Test N",
          "Selected excess",
          "All test excess",
        ],
        walk,
      ),
      "Train on completed windows before January. Select the stronger side of the training median. Only scored test outcomes shown. Revised listing data and filters can introduce hindsight.",
    ) +
    section(
      "Repeated observations · positive 13F demand",
      field("periods", "Minimum quarters", 4) +
        field("obs", "Minimum observations", 20) +
        grid(
          [
            "Issuers",
            "Quarters",
            "Observations",
            "Mean excess",
            "Issuer 95%",
            "Quarter block 95%",
          ],
          [
            [
              fmt(clusters.length),
              fmt(blocks.filter((x) => x.length).length),
              fmt(points.length),
              enough ? pc(mean(points.map((x) => x.excess))) : "–",
              interval(false),
              interval(true),
            ],
          ],
        ),
      "Fixed six-month ownership study on selected names. 500 seeded resamples of whole issuer histories or circular two-quarter blocks. Minimum sample sets the issuer floor.",
    ) +
    section(
      "Influence · " + key,
      grid(
        ["IPO", "Excess", "Mean without IPO"],
        a
          .sort(
            (x, y) =>
              Math.abs(y.excess! - total / a.length) -
              Math.abs(x.excess! - total / a.length),
          )
          .slice(0, 20)
          .map((x) => [
            link(x.t),
            tile(x.excess),
            pc(a.length > 1 ? (total - x.excess!) / (a.length - 1) : null),
          ]),
      ),
      `Mean ${pc(mean(scores))} · after trimming 5% per tail ${pc(mean(scores.slice(trim, scores.length - trim)))}`,
    )
  );
}
export async function analysis(c: Context, v: string) {
  const f = features(c),
    names = Object.keys(f),
    key = names.includes(value("x")) ? value("x") : names[0],
    other = names.includes(value("y")) ? value("y") : names[1];
  const controls = select("x", "Factor", names);
  if (v === "Validation") return controls + (await validation(c, key));
  if (v === "Regression") return controls + regression(c, key);
  const a = c.rows.filter(
    (x) => numeric(x.excess) && numeric(f[key](x)) && numeric(f[other](x)),
  );
  const cuts = [key, other].map((k) => med(a.map(f[k])));
  return (
    controls +
    select("y", "Second factor", names, other) +
    section(
      "Joint median splits",
      grid(
        [key + " × " + other, "N", "Mean excess", "Approx 95%"],
        [0, 1, 2, 3].map((i) => {
          const b = a
            .filter((r) =>
              [key, other].every(
                (k, j) => f[k](r)! >= cuts[j]! === Boolean(i & (1 << j)),
              ),
            )
            .map((r) => r.excess!);
          const m = mean(b),
            d = (1.96 * Number(dev(b))) / Math.sqrt(b.length);
          return [
            cuts
              .map((x, j) => (i & (1 << j) ? "≥ " : "< ") + fmt(x))
              .join(" / "),
            fmt(b.length),
            b.length >= c.minimum ? tile(m) : "–",
            b.length >= c.minimum ? pc(m! - d) + " to " + pc(m! + d) : "–",
          ];
        }),
      ),
      "Unadjusted normal intervals assume independent issuers. Small groups suppressed.",
    )
  );
}
