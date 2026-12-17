import { esc, pct } from "./charts";
import {
  average,
  quantile,
  numeric,
  type Listing,
  type Value,
} from "./research-model";

export function statistic(values: number[], metric: string) {
  if (!values.length) return null;
  return ["Mean return", "Win rate"].includes(metric)
    ? average(values)
    : quantile(values, 0.5);
}

export function curve(
  rows: Listing[],
  factor: (r: Listing) => Value,
  outcome: (r: Listing) => Value,
  metric: string,
  width: number,
  confidence: number,
  percentages: boolean,
) {
  const pairs = rows
    .flatMap((r) => {
      const x = factor(r),
        y = outcome(r);
      return numeric(x) && numeric(y) ? [{ x, y }] : [];
    })
    .sort((a, b) => a.x - b.x);
  if (pairs.length < 5)
    return '<p class="sub">Fewer than five paired observations. Try another factor or a wider sample.</p>';
  const unique = [...new Set(pairs.map((p) => p.x))];
  const points = unique.filter(
    (_, i) =>
      i % Math.ceil(unique.length / 40) === 0 || i === unique.length - 1,
  );
  // Keep ties together, including at the boundary of the local neighbourhood.
  const n = Math.max(5, Math.ceil(width * pairs.length));
  let seed = 32467;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const alpha = (1 - confidence) / 2;
  const estimates = points.map((x) => {
    const sorted = [...pairs].sort(
      (a, b) => Math.abs(a.x - x) - Math.abs(b.x - x),
    );
    const radius = Math.abs(sorted[n - 1].x - x);
    const values = sorted
      .filter((p) => Math.abs(p.x - x) <= radius)
      .map((p) => p.y);
    const value = statistic(values, metric)!;
    const samples = Array.from(
      { length: 300 },
      () =>
        statistic(
          Array.from(
            values,
            () => values[Math.floor(random() * values.length)],
          ),
          metric,
        )!,
    );
    return {
      x,
      value,
      n: values.length,
      lo: quantile(samples, alpha),
      hi: quantile(samples, 1 - alpha),
    };
  });
  const low = Math.min(0, ...estimates.map((p) => p.lo)),
    high = Math.max(0.01, ...estimates.map((p) => p.hi));
  const min = points[0],
    max = points[points.length - 1];
  const X = (x: number) =>
    min === max ? 475 : 80 + (790 * (x - min)) / (max - min);
  const Y = (v: number) => 240 - (210 * (v - low)) / (high - low);
  const xy = (p: (typeof estimates)[number], k: "lo" | "hi" | "value") =>
    X(p.x) + "," + Y(p[k]);
  const fmt = (v: number) =>
    percentages
      ? pct(v)
      : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const best = estimates.reduce((a, b) => (a.value >= b.value ? a : b));
  const label = (p: typeof best) =>
    `${fmt(p.x)} · ${pct(p.value)} · ${pct(p.lo)} to ${pct(p.hi)} · n = ${p.n}`;
  const ticks = Array.from(
    { length: 5 },
    (_, i) => low + (i * (high - low)) / 4,
  );
  return `<svg class="curve" viewBox="0 0 950 282" role="img" aria-label="Local estimates and confidence band">
 ${ticks.map((v) => `<path stroke="var(--line)" d="M80 ${Y(v)}H870"/><text x="70" y="${Y(v) + 5}" text-anchor="end">${pct(v, 0)}</text>`).join("")}
 ${Array.from(
   { length: min === max ? 1 : 6 },
   (_, i) => min + ((max - min) * i) / 5,
 )
   .map(
     (v) => `<text text-anchor="middle" x="${X(v)}" y="267">${fmt(v)}</text>`,
   )
   .join("")}
 <polygon fill="var(--band)" points="${estimates
   .map((p) => xy(p, "lo"))
   .concat([...estimates].reverse().map((p) => xy(p, "hi")))
   .join(" ")}"/>
 <polyline fill="none" stroke="var(--s1)" stroke-width="3" points="${estimates.map((p) => xy(p, "value")).join(" ")}"/>
 ${estimates.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.value)}" r="${p === best ? 6 : 4}" fill="${p === best ? "var(--s2)" : "var(--s1)"}"><title>${label(p)}</title></circle>`).join("")}</svg>
 <p class="take">Highest local estimate at ${label(best)}</p>
 <p class="sub">${pairs.length} pairs · nearest ${n} observations including ties · ${Math.round(confidence * 100)}% pointwise bootstrap intervals, 300 resamples. Orange marks the sample peak. Small or overlapping samples can give unstable peaks.</p>`;
}

export function grid(headers: string[], body: string[][]) {
  return `<div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${headers.length}">No observations with these inputs</td></tr>`}</tbody></table></div>`;
}
