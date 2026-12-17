import { $, css, el, share, tipFor } from "./charts";

type Offer = { price: number; wins: number; count: number };
const percent = (value: number) => (value * 100).toFixed(1) + "%";
const dollars = (price: number) =>
  "$" + price.toFixed(Number.isInteger(price) ? 0 : 2);

function estimate(offers: Offer[], price: number, bandwidth: number) {
  let total = 0,
    squares = 0,
    wins = 0;
  for (const offer of offers) {
    const distance = Math.log(offer.price / price) / bandwidth;
    const weight = Math.exp(-0.5 * distance ** 2);
    total += weight * offer.count;
    squares += weight ** 2 * offer.count;
    wins += weight * offer.wins;
  }
  // Kish effective sample size accounts for repeated offers at each price.
  const n = total ** 2 / squares;
  const rate = wins / total;
  const z = 1.96;
  const denominator = 1 + z ** 2 / n;
  const center = (rate + z ** 2 / (2 * n)) / denominator;
  const half =
    (z * Math.sqrt((rate * (1 - rate)) / n + z ** 2 / (4 * n * n))) /
    denominator;
  return { price, n, rate, low: center - half, high: center + half };
}

export function drawOfferPrices(
  offers: Offer[],
  base: number,
  bandwidth: number,
) {
  const host = $("#offerChart");
  host.replaceChildren();
  const caption = $("#offerPeak");
  if (!offers.length) {
    caption.textContent = "No eligible offer prices.";
    return;
  }
  const points = offers.map((o) => estimate(offers, o.price, bandwidth));
  const supported = points.filter((p) => p.n >= 30);
  const peak = supported.reduce<(typeof points)[number] | undefined>(
    (best, p) => (!best || p.rate > best.rate ? p : best),
    undefined,
  );
  const width = Math.max(260, host.clientWidth);
  const left = 43,
    right = width - 14,
    top = 24,
    bottom = 276;
  const min = offers[0].price,
    max = offers[offers.length - 1].price;
  const x = (price: number) =>
    left +
    ((right - left) * Math.log(price / min)) / (Math.log(max / min) || 1);
  const y = (rate: number) => bottom - (bottom - top) * rate;
  const svg = el(
    "svg",
    {
      viewBox: `0 0 ${width} 330`,
      role: "img",
      "aria-label": "Six-month win rates by IPO offer price",
      "aria-describedby": "offerPeak",
    },
    host,
  );
  for (let i = 0; i <= 5; i++) {
    const cy = y(i / 5);
    el(
      "line",
      { x1: left, x2: right, y1: cy, y2: cy, stroke: css("--grid") },
      svg,
    );
    el(
      "text",
      { x: left - 8, y: cy + 4, "text-anchor": "end" },
      svg,
    ).textContent = share(i / 5);
  }
  let last = -Infinity;
  for (const price of [min, 4, 5, 7, 10, 15, 20, 30, 40, 60, 100, 150, max]) {
    if (price < min || price > max || x(price) - last < 38) continue;
    last = x(price);
    el(
      "text",
      { x: last, y: bottom + 22, "text-anchor": "middle" },
      svg,
    ).textContent = dollars(price);
  }
  el(
    "text",
    { x: (left + right) / 2, y: 322, "text-anchor": "middle" },
    svg,
  ).textContent = "Offer price (USD, log scale)";
  el(
    "line",
    {
      x1: left,
      x2: right,
      y1: y(base),
      y2: y(base),
      stroke: css("--ink2"),
      "stroke-dasharray": "4 4",
    },
    svg,
  );
  el(
    "text",
    { x: right, y: y(base) - 7, "text-anchor": "end" },
    svg,
  ).textContent = "Overall " + percent(base);
  // Break the curve wherever the local sample falls below the support threshold.
  let segment: typeof points = [];
  function drawSegment() {
    if (segment.length < 2) return;
    const path = (key: "low" | "high" | "rate", values = segment) =>
      values.map((p) => x(p.price) + "," + y(p[key])).join(" ");
    el(
      "polygon",
      {
        points: path("high") + " " + path("low", [...segment].reverse()),
        fill: css("--band"),
      },
      svg,
    );
    el(
      "polyline",
      {
        points: path("rate"),
        fill: "none",
        stroke: css("--s1"),
        "stroke-width": 3,
      },
      svg,
    );
  }
  for (const p of points) {
    if (p.n >= 30) segment.push(p);
    else {
      drawSegment();
      segment = [];
    }
  }
  drawSegment();
  const tip = tipFor(host);
  offers.forEach((o, i) => {
    const p = points[i];
    const dot = el(
      "circle",
      {
        cx: x(o.price),
        cy: y(o.wins / o.count),
        r: Math.max(2.5, Math.sqrt(o.count)),
        fill: css("--s1"),
        "fill-opacity": 0.45,
        stroke: css("--s1"),
      },
      svg,
    );
    dot.addEventListener("pointermove", (event) =>
      tip.show(
        `<b>${dollars(o.price)}</b> · ${o.wins} of ${o.count} won (${percent(o.wins / o.count)})<br>` +
          (p.n >= 30
            ? `Local estimate ${percent(p.rate)}<br>95% interval ${percent(p.low)}–${percent(p.high)}<br>Effective sample ${p.n.toFixed(1)}`
            : "Too few nearby IPOs to estimate"),
        event,
      ),
    );
    dot.addEventListener("pointerleave", tip.hide);
  });
  if (!peak) {
    caption.textContent = "Too few nearby IPOs to estimate a peak.";
    return;
  }
  el(
    "circle",
    {
      cx: x(peak.price),
      cy: y(peak.rate),
      r: 6,
      fill: css("--s2"),
      stroke: css("--surface"),
      "stroke-width": 2,
      "pointer-events": "none",
    },
    svg,
  );
  caption.textContent = `The estimated win rate peaks near ${dollars(peak.price)} at ${percent(peak.rate)} (approx. 95% interval ${percent(peak.low)}–${percent(peak.high)}), compared with ${percent(base)} overall.`;
}
