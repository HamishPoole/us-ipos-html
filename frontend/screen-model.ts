export const metrics = {
  ey: "Earnings yield %",
  relative: "P/E ÷ 5Y peak",
  div: "Dividend yield %",
  ptb: "Price / tangible book",
  pnc: "Price / NCAV",
  dtb: "Debt / tangible book",
  current: "Current ratio",
  dnc: "Debt / NCAV",
  growth: "10Y EPS multiple",
  drops: "10Y EPS declines",
  pe: "Trailing P/E",
  roe: "Return on equity %",
  margin: "Profit margin %",
  sales: "Quarterly sales YoY %",
  cap: "Market cap (local M)",
  eps: "Diluted EPS (TTM)",
};
export type Metric = keyof typeof metrics | `sql:${string}`;
export type Stock = Partial<Record<Metric, number>> & {
  ticker: string;
  market: string;
  name: string;
  sector: string;
  day: string;
  balance: string;
  fy?: string;
  peak?: number;
};
export const ops = ["≥", "≤", ">", "<", "="] as const;
export type Rule = {
  metric: Metric;
  op: (typeof ops)[number];
  limit: number;
  bond: boolean;
  on: boolean;
};
export type Screen = {
  sql?: string;
  rules: Rule[];
  aaa: number;
  market: string;
  sector: string;
  minimum: number;
};
export function rule(
  metric: Metric,
  op: Rule["op"],
  limit: number,
  bond = false,
): Rule {
  return { metric, op, limit, bond, on: true };
}
export const graham = (): Screen => ({
  aaa: 5,
  market: "All",
  sector: "All",
  minimum: 0,
  rules: [
    rule("ey", "≥", 2, true),
    rule("relative", "≤", 0.4),
    rule("div", "≥", 2 / 3, true),
    rule("ptb", "≤", 2 / 3),
    rule("pnc", "≤", 2 / 3),
    rule("dtb", "<", 1),
    rule("current", "≥", 2),
    rule("dnc", "≤", 1),
    rule("growth", "≥", 2),
    rule("drops", "≤", 2),
  ],
});
export function check(stock: Stock, r: Rule, aaa: number) {
  const n = stock[r.metric],
    limit = r.limit * (r.bond ? aaa : 1);
  if (r.metric === "div" && ((stock.eps ?? 1) <= 0 || n === 0)) return false;
  if (n == null || (r.metric === "div" && stock.eps == null)) return null;
  switch (r.op) {
    case "≥":
      return n >= limit;
    case "≤":
      return n <= limit;
    case ">":
      return n > limit;
    case "<":
      return n < limit;
    case "=":
      return n === limit;
  }
}
export function evaluate(
  stock: Stock,
  rules: Rule[],
  aaa: number,
  minimum: number,
) {
  const checks = rules.map((r) => check(stock, r, aaa)),
    passed = checks.filter(Boolean).length,
    missing = checks.filter((v) => v === null).length;
  return {
    stock,
    checks,
    passed,
    missing,
    match: rules.length > 0 && passed >= (minimum || rules.length),
  };
}
