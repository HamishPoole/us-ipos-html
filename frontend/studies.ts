import { esc, pct, median } from "./charts";
import {
  average,
  numeric,
  quantile,
  type Value,
  type Listing,
} from "./research-model";
import { grid } from "./research-charts";
import { json } from "./archive";
export { esc, median, average, numeric, quantile, grid };
export type { Value };
export const storage = <T>(name: string, fallback: T): T =>
  JSON.parse(localStorage.getItem("ipo:" + name) ?? "null") ?? fallback;
export const store = (name: string, value: unknown) =>
  localStorage.setItem("ipo:" + name, JSON.stringify(value));
export const value = (name: string) =>
  new URLSearchParams(location.search).get(name) ?? "";
export const fmt = (v: Value) =>
  numeric(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "–";
export const pc = (v: Value) => pct(numeric(v) ? v : null);
export const ratio = (x: Value, y: Value) =>
  numeric(x) && numeric(y) && y !== 0 ? x / y : null;
export const change = (x: Value, y: Value) =>
  numeric(x) && numeric(y) && x > 0 ? y / x - 1 : null;
export const med = (a: Value[]) => median(a.filter(numeric));
export const mean = (a: Value[]) => average(a.filter(numeric));
export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const win = (a: Value[]) =>
  average(a.filter(numeric).map((v) => Number(v > 0)));
export const dev = (a: number[]) => {
  const m = average(a)!;
  return a.length > 1
    ? Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1))
    : null;
};
export const tile = (n: Value) =>
  numeric(n)
    ? `<span class="tone" style="background:color-mix(in srgb,var(--${n > 0 ? "pos" : "neg"}) ${Math.min(50, Math.abs(n) * 90)}%,transparent)">${pc(n)}</span>`
    : "–";
export function group<T>(a: T[], fn: (v: T) => string) {
  const g = new Map<string, T[]>();
  for (const v of a) {
    const k = fn(v);
    if (!g.has(k)) g.set(k, []);
    g.get(k)!.push(v);
  }
  return [...g];
}
export const section = (title: string, body: string, note = "") =>
  `<section class="card"><h2>${esc(title)}</h2>${note ? `<p class="sub">${esc(note)}</p>` : ""}${body}</section>`;
export const stats = (values: Record<string, string | number>) =>
  `<div class="card measures">${Object.entries(values)
    .map(
      ([k, v]) =>
        `<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`,
    )
    .join("")}</div>`;
export const select = (
  id: string,
  label: string,
  options: string[],
  fallback = options[0],
) =>
  `<label>${esc(label)}<select name="${id}">${options.map((v) => `<option ${v === (value(id) || fallback) ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
export const field = (
  id: string,
  label: string,
  init: string | number,
  type = "number",
) =>
  `<label>${label}<input name="${id}" type="${type}" value="${esc(value(id) || init)}" ${type === "number" ? 'min="0" step="any"' : ""}></label>`;
export const setting = (id: string, init: number, max = 1e9) =>
  Math.min(
    max,
    Math.max(
      0,
      value(id) && Number.isFinite(Number(value(id)))
        ? Number(value(id))
        : init,
    ),
  );
export const link = (t: string) =>
  `<a href="company.html?t=${encodeURIComponent(t)}&amp;asof=${encodeURIComponent(value("asof"))}&amp;entry=${setting("entry", 0)}&amp;hold=${setting("hold", 126)}&amp;benchmark=${encodeURIComponent(value("benchmark"))}">${esc(t)}</a>`;
export const resultTable = (
  title: string,
  groups: [string, Value[]][],
  note = "",
) =>
  section(
    title,
    grid(
      [
        "Group",
        "Observed",
        "Median",
        "Mean",
        "Win rate",
        "10th pct",
        "90th pct",
      ],
      groups.map(([name, v]) => {
        const a = v.filter(numeric);
        return [
          esc(name),
          String(a.length),
          tile(med(a)),
          pc(mean(a)),
          pc(win(a)),
          pc(quantile(a, 0.1)),
          pc(quantile(a, 0.9)),
        ];
      }),
    ),
    note,
  );
export function chart(
  series: [string, Value[]][],
  labels: string[] = [],
  percent = true,
  events: [number, string][] = [],
) {
  const all = series.flatMap(([, a]) => a.filter(numeric));
  if (!all.length) return '<p class="sub">No observations available.</p>';
  const min = Math.min(0, ...all),
    max = Math.max(0.001, ...all),
    n = Math.max(...series.map(([, a]) => a.length));
  const X = (i: number) => 85 + (800 * i) / Math.max(n - 1, 1),
    Y = (x: number) => 220 - (195 * (x - min)) / (max - min);
  const colours = ["var(--s1)", "var(--s2)", "var(--neg)", "var(--ink3)"];
  return `<div class="legend">${series.map(([name], i) => `<span><i style="background:${colours[i % 4]}"></i>${esc(name)}</span>`).join("")}</div><div class="plot"><svg viewBox="0 0 960 262" role="img" aria-label="${esc(series[0][0])}">${Array.from(
    { length: 5 },
    (_, i) => {
      const v = min + ((max - min) * i) / 4;
      return `<path d="M85 ${Y(v)}H885" stroke="var(--line)"/><text x="78" y="${Y(v) + 4}" text-anchor="end">${percent ? pct(v, 0) : fmt(v)}</text>`;
    },
  ).join("")}
 ${series.map(([, a], k) => `<path stroke="${colours[k % 4]}" stroke-width="2" fill="none" d="${a.map((v, i) => (numeric(v) ? `${numeric(a[i - 1]) ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}` : "")).join("")}"/>`).join("")}
 ${events.map(([i, label]) => `<path stroke="var(--s2)" opacity=".45" d="M${X(i)} 25V220"><title>${esc(label)}</title></path>`).join("")}
 ${Array.from(
   new Set(Array.from({ length: 6 }, (_, i) => Math.round((i * (n - 1)) / 5))),
 )
   .map(
     (i) =>
       `<text x="${X(i)}" y="244" text-anchor="middle">${esc(labels[i] ?? i)}</text>`,
   )
   .join("")}</svg></div>`;
}
export type Bar = [
  session: number,
  open: number | null,
  close: number,
  volume: number,
];
export type Prices = {
  dates: string[];
  market: Record<string, Value[]>;
  bars: Record<string, Bar[]>;
};
export type Item = Listing & {
  t: string;
  start: number;
  bars: Bar[];
  map: Map<number, Bar>;
  bench: Value[];
  end: number;
  entry: number;
  ret: Value;
  excess: Value;
  path: Value[];
};
export type Context = {
  all: Item[];
  rows: Item[];
  asof: string;
  prices: Prices;
  last: number;
  entry: number;
  hold: number;
  minimum: number;
};
export const archive = <T>(name: string) =>
  json<T>("./lab/" + name + ".gz", true);
export function windowReturn(
  r: Item,
  delay: number,
  hold: number,
  adjust = false,
) {
  const a = r.start + delay,
    b = a + hold;
  const ret = change(r.map.get(a)?.[2], r.map.get(b)?.[2]);
  if (!adjust) return ret;
  const market = change(r.bench[a], r.bench[b]);
  return numeric(ret) && numeric(market) ? ret - market : null;
}
export function returns(a: Value[]) {
  return a.slice(1).map((v, i) => change(a[i], v));
}
export function drawdown(a: Value[]) {
  let high = 0,
    dd = 0,
    longest = 0,
    length = 0;
  for (const v of a) {
    if (!numeric(v)) {
      length = 0;
      continue;
    }
    if (v >= high) {
      high = v;
      length = 0;
    } else {
      longest = Math.max(longest, ++length);
      dd = Math.min(dd, v / high - 1);
    }
  }
  return { dd: high ? dd : null, longest };
}
export function moments(x: number[], y: number[]) {
  const mx = average(x)!,
    my = average(y)!;
  const cov = sum(x.map((v, i) => (v - mx) * (y[i] - my))) / (x.length - 1);
  const beta = ratio(cov, Number(dev(y)) ** 2);
  return {
    corr: ratio(cov, Number(dev(x)) * Number(dev(y))),
    beta,
    residual: numeric(beta) ? dev(x.map((v, i) => v - beta * y[i])) : null,
  };
}
export const sectors: Record<string, string> = {
  "10": "XLE",
  "15": "XLB",
  "20": "XLI",
  "25": "XLY",
  "30": "XLP",
  "35": "XLV",
  "40": "XLF",
  "45": "XLK",
  "50": "XLC",
  "55": "XLU",
  "60": "XLRE",
};
export function features(ctx: Context) {
  const { prices } = ctx;
  return {
    "Offer ($)": (r: Item) => r.price,
    Age: (r: Item) => r.age,
    "First day": (r: Item) => r.e.pop,
    "Real cap ($m)": (r: Item) => r.realCap,
    "Revenue ($m)": (r: Item) => r.e.sales,
    "Price / sales": (r: Item) => r.multiple,
    Margin: (r: Item) => r.margin,
    Revision: (r: Item) => r.revision,
    "Deal size ($m)": (r: Item) => r.proceeds,
    "Bank rank": (r: Item) => r.e.rank,
    VC: (r: Item) => (numeric(r.e.vc) ? Number(r.e.vc === 1) : null),
    "Market heat": (r: Item) => r.heat,
    VIX: (r: Item) => prices.market.VIX?.[r.start - 1],
    "10Y yield": (r: Item) => prices.market.TNX?.[r.start - 1],
  } as Record<string, (r: Item) => Value>;
}
