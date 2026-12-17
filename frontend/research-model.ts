export type IPO = (typeof import("../data/tracker.json").rows)[number];
export interface Evidence {
  method: string;
  matched?: boolean;
  crsp?: boolean;
  fund?: boolean;
  unit?: boolean;
  best?: boolean;
  origin?: string;
  founded?: number;
  vc?: number;
  dual?: number;
  unequal?: boolean;
  buyout?: string;
  close?: number;
  open?: number;
  pop?: number;
  recovery?: number;
  cap?: number;
  secCap?: boolean;
  inflation?: number;
  low?: number;
  high?: number;
  proposed?: number;
  sold?: number;
  fee?: number;
  rank?: number;
  lead?: string;
  sales?: number;
  income?: number;
  op?: number;
  period?: string;
  final?: string;
  pre?: string;
  statement?: string;
  bench?: (number | null)[];
  vol?: (number | null)[];
  dd?: (number | null)[];
  r60?: number;
}
export type History = Record<string, [number, number | null, number | null]>;
export type Dataset = {
  rows: Record<string, Evidence>;
  monthly: History;
  cutoff: string;
};
export const horizons = ["1M", "3M", "6M", "1Y", "3Y", "5Y"];
export type Value = number | null | undefined;
export const numeric = (x: Value): x is number =>
  typeof x === "number" && Number.isFinite(x);
export const average = (a: number[]) =>
  a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
export function quantile(a: number[], p: number) {
  const sorted = [...a].sort((x, y) => x - y);
  const i = p * (sorted.length - 1),
    lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}
export function calendar(month: string, offset: number) {
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
}
export function temperature(series: History, month: string) {
  const prior = [1, 2, 3].map((n) => series[calendar(month, -n)]);
  if (prior.some((p) => !p || (p[0] > 0 && p[1] == null))) return null;
  const n = prior.reduce((s, p) => s + p[0], 0);
  return n ? prior.reduce((s, p) => s + p[0] * (p[1] ?? 0), 0) / n / 100 : null;
}
export function enrich(row: IPO, e: Evidence, series: History) {
  const month = row.d.slice(0, 7);
  const age = e.founded ? row.y - e.founded : null;
  const heat = temperature(series, month);
  const prior = [1, 2, 3].map((n) => series[calendar(month, -n)]);
  const volume = prior.every(Boolean)
    ? prior.reduce((sum, m) => sum + m[0], 0)
    : null;
  const underpricing =
    volume && prior.every((m) => !m[0] || numeric(m[2]))
      ? prior.reduce((sum, m) => sum + m[0] * (m[2] ?? 0), 0) / volume / 100
      : null;
  const midpoint = e.low && e.high ? (e.low + e.high) / 2 : null;
  const revision = midpoint && row.of ? row.of / midpoint - 1 : null;
  const range =
    midpoint && e.high && e.low ? (e.high - e.low) / midpoint : null;
  const position =
    midpoint && row.of && e.high && e.low
      ? row.of > e.high
        ? "Above"
        : row.of < e.low
          ? "Below"
          : "Inside"
      : "Unknown";
  const gap = numeric(e.pop) && e.open && row.of ? e.open / row.of - 1 : null;
  const proceeds = e.sold && row.of ? (row.of * e.sold) / 1e6 : null;
  const size = e.proposed && e.sold ? e.sold / e.proposed - 1 : null;
  const money = numeric(e.pop) && proceeds ? proceeds * e.pop : null;
  const sales = numeric(e.sales) && e.inflation ? e.sales * e.inflation : null;
  const margin = e.sales && numeric(e.op) ? e.op / e.sales : null;
  const multiple = e.cap && e.sales ? e.cap / e.sales : null;
  const realCap = e.cap && e.inflation ? e.cap * e.inflation : null;
  const bank = row.group === "Banks",
    insurance = row.group === "Insurance",
    reit = row.industry.includes("REIT");
  const shell = row.classification === "Shell";
  const operating = !shell && !e.fund && !e.unit;
  const eligible =
    operating &&
    e.matched &&
    e.crsp &&
    row.of != null &&
    row.of >= 5 &&
    !bank &&
    !reit &&
    !e.best &&
    e.origin !== "ADR" &&
    !["Direct", "De-SPAC"].includes(e.method) &&
    !/\bL\.?P\.?$/i.test(row.c);
  const price = ["Direct", "De-SPAC"].includes(e.method) ? null : row.of;
  const backing = e.buyout
    ? "Buyout"
    : e.vc === 2
      ? "Growth capital"
      : e.vc === 1
        ? "Venture capital"
        : e.vc === 0
          ? "Other / non-VC"
          : "Unknown";
  const method = shell ? "SPAC / shell" : e.method;
  const group =
    heat === null
      ? "Unknown"
      : heat >= 0.5
        ? "Hot · ≥50%"
        : heat >= 0.25
          ? "Warm · 25–50%"
          : "Cold · <25%";
  const returns = [
    row.r1,
    row.r3,
    row.u ? row.r6 : null,
    row.r12,
    row.r36,
    e.r60,
  ];
  return {
    row,
    e,
    month,
    age,
    volume,
    underpricing,
    heat,
    position,
    revision,
    range,
    gap,
    proceeds,
    size,
    money,
    sales,
    margin,
    multiple,
    realCap,
    bank,
    insurance,
    reit,
    operating,
    eligible,
    price,
    backing,
    method,
    group,
    returns,
  };
}
export type Listing = ReturnType<typeof enrich>;
export function performance(item: Listing, i: number, basis: string) {
  const { e, returns, row } = item;
  const end = returns[i];
  if (!numeric(end) || row.t === "ACDC") return null;
  if (basis === "Offer")
    return numeric(e.pop) ? (1 + end) * (1 + e.pop) - 1 : null;
  if (basis === "Open")
    return e.open && e.close ? ((1 + end) * e.close) / e.open - 1 : null;
  return end;
}
export function outcome(
  item: Listing,
  i: number,
  basis: string,
  metric: string,
): Value {
  const result = performance(item, i, basis);
  const bench = item.e.bench?.[i];
  if (!numeric(result)) return null;
  switch (metric) {
    case "Win rate":
      return Number(result > 0);
    case "Market excess":
      return numeric(bench) ? result - bench : null;
    case "Annualised volatility":
      return item.e.vol?.[i];
    case "Max drawdown":
      return item.e.dd?.[i];
    case "Gain retained":
      return numeric(item.e.pop) && item.e.pop > 0
        ? performance(item, i, "Offer")! / item.e.pop
        : null;
    default:
      return result;
  }
}
export const factors: Record<string, (item: Listing) => Value> = {
  "Offer price ($)": (x) => x.price,
  "Company age (years)": (x) => x.age,
  Founded: (x) => x.e.founded,
  "Offer to close (%)": (x) => x.e.pop,
  "Opening gap (%)": (x) => x.gap,
  "Open to close (%)": (x) => x.row.d1,
  "Price revision (%)": (x) => x.revision,
  "Range width (%)": (x) => x.range,
  "Share revision (%)": (x) => x.size,
  "Revenue ($m)": (x) => x.e.sales,
  "Real revenue ($m)": (x) => x.sales,
  "Price / sales": (x) => x.multiple,
  "Operating margin (%)": (x) => x.margin,
  "Real market cap ($m)": (x) => x.realCap,
  "Deal size ($m)": (x) => x.proceeds,
  "Underwriter rank": (x) => x.e.rank,
  "Gross spread (%)": (x) => x.e.fee,
  "Prior market heat (%)": (x) => x.heat,
  "Prior 3M issuance": (x) => x.volume,
  "Prior 3M underpricing (%)": (x) => x.underpricing,
  "Money left ($m)": (x) => x.money,
  "Recovery (sessions)": (x) => x.e.recovery,
};
