import { sectorCell, listingFilter } from "./gics";
import { drawOfferPrices } from "./offer-prices";
import { $, css, pct, share, esc, el, niceTicks, tipFor, sw } from "./charts";
import snapshotUrl from "../data/winners.json?url";
const response = await fetch(snapshotUrl);
if (!response.ok) {
  $("h1").textContent = "Unable to load IPO data";
  throw new Error(response.statusText);
}
const D: typeof import("../data/winners.json") = await response.json();
const K = D.kpi,
  P = D.persist;

$("#built").textContent = D.built;
$("#cut").textContent = D.cutoff;
$("#lede").textContent =
  `${K.w} of ${K.n} IPOs (${share(K.base)}) closed above their listing-day close six months later. This page looks at what set them apart, how early they could be spotted, and whether the gains lasted.`;
$("#kpis").innerHTML = [
  [K.w, "Six-month winners", `${share(K.base)} of ${K.n} IPOs`],
  [pct(K.med_w), "Median winner's gain", "at six months"],
  [K.dbl, "Doubled or better", `${K.big} gained 50%+`],
  [
    share(P.still12),
    "Still up after a year",
    `of ${P.n12} winners with 1Y data`,
  ],
  [pct(K.dd_med), "Median worst dip first", "winners, within 120 sessions"],
]
  .map(
    ([v, l, d]) =>
      `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`,
  )
  .join("");

// ---------- paths
function drawPaths() {
  const host = $("#paths");
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    H = 320,
    m = { t: 12, r: 16, b: 34, l: 50 };
  const vals = [...D.wp, ...D.lp].filter((v) => v != null),
    vmin = Math.min(...vals),
    vmax = Math.max(...vals);
  const ticks = niceTicks(vmin, vmax, 6);
  const lo = Math.min(vmin, ticks[0]),
    hi = Math.max(vmax, ticks[ticks.length - 1]);
  const x = (i: number) => m.l + ((W - m.l - m.r) * i) / 120,
    y = (v: number) => m.t + ((H - m.t - m.b) * (hi - v)) / (hi - lo);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  for (const t of ticks) {
    el(
      "line",
      {
        x1: m.l,
        x2: W - m.r,
        y1: y(t),
        y2: y(t),
        stroke: t === 0 ? css("--ink3") : css("--grid"),
      },
      svg,
    );
    el(
      "text",
      { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" },
      svg,
    ).textContent = pct(t, 0);
  }
  for (let i = 0; i <= 120; i += 20)
    el(
      "text",
      { x: x(i), y: H - m.b + 18, "text-anchor": "middle" },
      svg,
    ).textContent = String(i);
  el("text", { x: W - m.r, y: H - 2, "text-anchor": "end" }, svg).textContent =
    "trading sessions since listing";
  const ser: [number[], string][] = [
      [D.wp, "--s1"],
      [D.lp, "--s2"],
    ],
    dots: SVGCircleElement[] = [];
  for (const [a, c] of ser) {
    let d = "";
    a.forEach((v, i) => (d += (i ? "L" : "M") + x(i) + "," + y(v)));
    el("path", { d, fill: "none", stroke: css(c), "stroke-width": 2 }, svg);
    dots.push(
      el(
        "circle",
        {
          r: 4,
          fill: css(c),
          stroke: css("--surface"),
          "stroke-width": 2,
          opacity: 0,
        },
        svg,
      ),
    );
  }
  const tip = document.createElement("div");
  tip.className = "tip";
  host.appendChild(tip);
  const cross = el(
    "line",
    { y1: m.t, y2: H - m.b, stroke: css("--ink3"), opacity: 0 },
    svg,
  );
  const hit = el(
    "rect",
    { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: "transparent" },
    svg,
  );
  hit.addEventListener("pointermove", (ev) => {
    const b = svg.getBoundingClientRect(),
      i = Math.max(
        0,
        Math.min(
          120,
          Math.round(
            ((((ev.clientX - b.left) * W) / b.width - m.l) / (W - m.l - m.r)) *
              120,
          ),
        ),
      );
    cross.setAttribute("x1", String(x(i)));
    cross.setAttribute("x2", String(x(i)));
    cross.setAttribute("opacity", String(0.6));
    ser.forEach(([a], k) => {
      dots[k].setAttribute("cx", String(x(i)));
      dots[k].setAttribute("cy", String(y(a[i])));
      dots[k].setAttribute("opacity", String(1));
    });
    tip.innerHTML = `<b>Session ${i}</b><br>${sw("--s1")}<span class="k">Winners</span> ${pct(D.wp[i])}<br>${sw("--s2")}<span class="k">Everyone else</span> ${pct(D.lp[i])}`;
    const l = (x(i) * b.width) / W;
    tip.style.left =
      (l > b.width * 0.6 ? l - tip.offsetWidth - 14 : l + 14) + "px";
    tip.style.top = "8px";
    tip.style.opacity = "1";
  });
  hit.addEventListener("pointerleave", () => {
    tip.style.opacity = "0";
    cross.setAttribute("opacity", String(0));
    dots.forEach((d) => d.setAttribute("opacity", String(0)));
  });
  $("#pathLegend").innerHTML =
    `<span><i style="background:${css("--s1")}"></i>Winners (${D.cw})</span><span><i style="background:${css("--s2")}"></i>Everyone else (${D.cl})</span>`;
  const gap = (i: number) => Math.round((D.wp[i] - D.lp[i]) * 100);
  $("#pathTake").textContent =
    `The gap is ${gap(5)} points after a week, ${gap(20)} after a month and ${gap(60)} after three months. Everyone else peaked at a median ${pct(K.peak_l)} above the listing close; ${share(K.l_up)} were up 20%+ at some point and still finished below.`;
}

// ---------- profile (win-rate bars with base-rate rule)
$("#profSub").textContent =
  `Share of each group that finished above the listing-day close. The dashed line is the overall rate (${share(K.base)}).`;
function drawProfile() {
  const host = $("#profile");
  host.innerHTML = "";
  for (const g of D.profile) {
    const c = document.createElement("section");
    c.className = "card";
    const best = g.rows.reduce((a, b) => (b.rate > a.rate ? b : a));
    c.innerHTML = `<h2>${esc(g.title)}</h2><div class="chart"></div><p class="take">Best: ${esc(best.b)}, ${share(best.rate)} win rate (${best.lift.toFixed(1)}× the average).</p>`;
    host.appendChild(c);
    const ch = c.querySelector(".chart")!,
      W = Math.max(300, ch.clientWidth),
      rowH = 28,
      m = { t: 8, r: 110, b: 24, l: 150 };
    const H = m.t + m.b + rowH * g.rows.length,
      mx = Math.max(0.6, ...g.rows.map((r) => r.rate));
    const x = (v: number) => m.l + ((W - m.l - m.r) * v) / mx;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, ch);
    for (const t of niceTicks(0, mx, 4)) {
      el(
        "line",
        { x1: x(t), x2: x(t), y1: m.t, y2: H - m.b, stroke: css("--grid") },
        svg,
      );
      el(
        "text",
        { x: x(t), y: H - 6, "text-anchor": "middle" },
        svg,
      ).textContent = share(t);
    }
    const tip = tipFor(ch);
    g.rows.forEach((r, i) => {
      const y0 = m.t + i * rowH + 6,
        h = rowH - 12;
      const t = el(
        "text",
        { x: m.l - 10, y: y0 + h / 2 + 4, "text-anchor": "end" },
        svg,
      );
      t.textContent = r.b;
      t.style.fill = css("--ink2");
      t.style.fontSize = "12px";
      el(
        "rect",
        {
          x: m.l,
          y: y0,
          width: Math.max(2, x(r.rate) - m.l),
          height: h,
          rx: 4,
          fill: css(r.lift >= 1 ? "--s1" : "--neutral"),
        },
        svg,
      );
      const v = el("text", { x: W - m.r + 10, y: y0 + h / 2 + 4 }, svg);
      v.innerHTML = `<tspan font-weight="600">${share(r.rate)}</tspan><tspan dx="6">${r.w}/${r.n}</tspan>`;
      v.style.fill = css("--ink");
      v.style.fontSize = "12px";
      const hr = el(
        "rect",
        { x: 0, y: y0 - 6, width: W, height: rowH, fill: "transparent" },
        svg,
      );
      hr.addEventListener("pointermove", (ev) =>
        tip.show(
          `<b>${esc(r.b)}</b><br><span class="k">Winners</span> ${r.w} of ${r.n}<br><span class="k">Win rate</span> ${share(r.rate)}<br><span class="k">Lift vs average</span> ${r.lift.toFixed(2)}×`,
          ev,
        ),
      );
      hr.addEventListener("pointerleave", tip.hide);
    });
    el(
      "line",
      {
        x1: x(K.base),
        x2: x(K.base),
        y1: m.t - 4,
        y2: H - m.b,
        stroke: css("--ink"),
        "stroke-dasharray": "4 3",
        "stroke-width": 1.5,
      },
      svg,
    );
  }
}

// ---------- heatmap
function drawHeat() {
  const mx = Math.max(
    ...D.heat
      .flat()
      .filter(Boolean)
      .map((c) => c.rate),
  );
  const mix = (t: number) => {
    const a = [205, 226, 251],
      b = [28, 92, 171];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
  };
  let h = `<table class="heat"><tr><th></th>${D.d1.map((d) => `<th>${esc(d)}</th>`).join("")}</tr>`;
  D.heat.forEach((row, i) => {
    h +=
      `<tr><th class="r">${esc(D.tiers[i])}</th>` +
      row
        .map((c) =>
          c
            ? `<td class="c" style="background:${mix(c.rate / mx)};color:${c.rate / mx > 0.55 ? "#fff" : "#0d366b"}">${share(c.rate)}<small>n ${c.n}</small></td>`
            : `<td class="c" style="color:var(--ink3)">–</td>`,
        )
        .join("") +
      "</tr>";
  });
  $("#heat").innerHTML = h + "</table>";
  const best = D.heat
    .flatMap((row, i) =>
      row.map((c, j) => ({ ...c, a: D.tiers[i], b: D.d1[j] })),
    )
    .filter((c) => c.n >= 10)
    .sort((a, b) => b.rate - a.rate)[0];
  if (!best) return;
  $("#heatTake").textContent =
    `Best combination with 10+ IPOs: offers of ${best.a} that traded ${best.b.toLowerCase()} on day one, ${share(best.rate)} win rate (n ${best.n}).`;
}

// ---------- signals
function drawSignals() {
  const host = $("#signals");
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    H = 240,
    m = { t: 12, r: 16, b: 34, l: 44 },
    S = D.signals;
  const x = (i: number) => m.l + ((W - m.l - m.r) * i) / (S.length - 1),
    y = (v: number) => m.t + (H - m.t - m.b) * (1 - v);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    el(
      "line",
      { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: css("--grid") },
      svg,
    );
    el(
      "text",
      { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" },
      svg,
    ).textContent = share(t);
  }
  el(
    "line",
    {
      x1: m.l,
      x2: W - m.r,
      y1: y(K.base),
      y2: y(K.base),
      stroke: css("--ink3"),
      "stroke-dasharray": "4 3",
    },
    svg,
  );
  S.forEach(
    (s, i) =>
      (el(
        "text",
        { x: x(i), y: H - m.b + 18, "text-anchor": "middle" },
        svg,
      ).textContent = `day ${s.k}`),
  );
  const tip = tipFor(host);
  for (const [key, c] of [
    ["up", "--s1"],
    ["dn", "--s2"],
  ] as const) {
    let d = "";
    S.forEach((s, i) => (d += (i ? "L" : "M") + x(i) + "," + y(s[key])));
    el("path", { d, fill: "none", stroke: css(c), "stroke-width": 2 }, svg);
    S.forEach((s, i) =>
      el(
        "circle",
        {
          cx: x(i),
          cy: y(s[key]),
          r: 4,
          fill: css(c),
          stroke: css("--surface"),
          "stroke-width": 2,
        },
        svg,
      ),
    );
  }
  S.forEach((s, i) => {
    const r = el(
      "rect",
      { x: x(i) - 20, y: 0, width: 40, height: H, fill: "transparent" },
      svg,
    );
    r.addEventListener("pointermove", (ev) =>
      tip.show(
        `<b>Session ${s.k}</b><br>${sw("--s1")}<span class="k">Above listing close</span> ${share(s.up)} win (n ${s.up_n})<br>${sw("--s2")}<span class="k">At or below</span> ${share(s.dn)} win (n ${s.dn_n})<br><span class="k">Winners already above</span> ${share(s.cap)}`,
        ev,
      ),
    );
    r.addEventListener("pointerleave", tip.hide);
  });
  $("#sigLegend").innerHTML =
    `<span><i style="background:${css("--s1")}"></i>Above the listing close that day</span><span><i style="background:${css("--s2")}"></i>At or below</span><span><i style="background:${css("--ink3")}"></i>Average</span>`;
  const s20 = S.find((s) => s.k === 20)!,
    s60 = S.find((s) => s.k === 60)!;
  $("#sigTake").textContent =
    `After 20 sessions, IPOs above their listing close won ${share(s20.up)} of the time vs ${share(s20.dn)} for those below (${(s20.up / s20.dn).toFixed(1)}×). By session 60 the split is ${share(s60.up)} vs ${share(s60.dn)}, but ${share(1 - s60.cap)} of eventual winners were still below at that point.`;
}

// ---------- settle histogram + road stats
function drawSettle() {
  const host = $("#settle");
  host.innerHTML = "";
  const edges = [0, 1, 11, 21, 41, 61, 81, 101, 122],
    labels = [
      "never",
      "1–10",
      "11–20",
      "21–40",
      "41–60",
      "61–80",
      "81–100",
      "101–120",
    ];
  const bins = labels.map((l, i) => ({
    l,
    n: D.settle.filter((v) => v >= edges[i] && v < edges[i + 1]).length,
  }));
  const W = Math.max(300, host.clientWidth),
    H = 200,
    m = { t: 10, r: 8, b: 30, l: 30 },
    mx = Math.max(...bins.map((b) => b.n)),
    bw = (W - m.l - m.r) / bins.length;
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - v / mx);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  for (const t of niceTicks(0, mx, 4)) {
    el(
      "line",
      { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: css("--grid") },
      svg,
    );
    el(
      "text",
      { x: m.l - 6, y: y(t) + 4, "text-anchor": "end" },
      svg,
    ).textContent = String(t);
  }
  const tip = tipFor(host);
  bins.forEach((b, i) => {
    el(
      "rect",
      {
        x: m.l + i * bw + 2,
        y: y(b.n),
        width: bw - 4,
        height: H - m.b - y(b.n),
        rx: 4,
        fill: css("--s1"),
      },
      svg,
    );
    el(
      "text",
      { x: m.l + i * bw + bw / 2, y: H - 10, "text-anchor": "middle" },
      svg,
    ).textContent = b.l;
    const r = el(
      "rect",
      {
        x: m.l + i * bw,
        y: m.t,
        width: bw,
        height: H - m.t - m.b,
        fill: "transparent",
      },
      svg,
    );
    r.addEventListener("pointermove", (ev) =>
      tip.show(
        `<b>${b.l === "never" ? "Never closed below" : "Last below in sessions " + b.l}</b><br>${b.n} winners (${share(b.n / D.settle.length)})`,
        ev,
      ),
    );
    r.addEventListener("pointerleave", tip.hide);
  });
  $("#road").innerHTML =
    `<div>Winners that never closed below the listing close</div><div><b>${share(K.never_below)}</b></div>
    <div>Winners that fell 20%+ below it first</div><div><b>${share(K.dd20)}</b></div>
    <div>Median session they last closed below it</div><div><b>${Math.round(K.settle_med)}</b></div>`;
}

// ---------- persistence
function drawPersist() {
  const items: [string, number, number, string][] = [
    ["Winners still up at 1 year", P.still12, P.n12, "--s1"],
    ["Winners still up at 3 years", P.still36, P.n36, "--s1"],
    ["Losers back above by 1 year", P.lose_recover12, P.lose_n12, "--neutral"],
  ];
  $("#persist").innerHTML = items
    .map(
      ([l, v, n, c]) =>
        `<div class="row"><span>${l}</span><div class="track"><div class="fill" style="width:${v * 100}%;background:var(${c})"></div></div><span class="v">${share(v)} <span class="count">n ${n}</span></span></div>`,
    )
    .join("");
  $("#persistTake").textContent =
    `Six-month winners had a median one-year change of ${pct(P.med12)}${P.med36 != null ? ` and ${pct(P.med36)} at three years` : ""}. Being up at six months made it ${(P.still12 / P.lose_recover12).toFixed(1)}× as likely to be up at one year as being down.`;
}

// ---------- table with sparklines
const cols = [
  ["t", "Ticker"],
  ["c", "Company"],
  ["sec", "GICS sector"],
  ["d", "IPO date"],

  ["of", "Offer"],
  ["d1", "Day-1 move"],
  ["r1", "1M"],
  ["r6", "6M"],
  ["r12", "1Y"],
  ["si", "Since IPO"],
  ["p", "First 120 sessions"],
];
$("#tbl thead").innerHTML =
  "<tr>" +
  cols
    .map(
      ([k, l]) =>
        `<th class="${["t", "c", "sec"].includes(k) ? "l" : ""}">${l}</th>`,
    )
    .join("") +
  "</tr>";
function spark(p: (number | null)[]) {
  const v = p.filter((x) => x != null);
  if (!v.length) return "";
  const lo = Math.min(0, ...v),
    hi = Math.max(0, ...v),
    W = 140,
    H = 26;
  const y = (q: number) => 2 + ((H - 4) * (hi - q)) / (hi - lo || 1);
  let d = "",
    pen = false;
  p.forEach((q, i) => {
    if (q == null) {
      pen = false;
      return;
    }
    d += (pen ? "L" : "M") + ((i * W) / 120).toFixed(1) + "," + y(q).toFixed(1);
    pen = true;
  });
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--ink3)" stroke-dasharray="2 2"/><path d="${d}" fill="none" stroke="var(--s1)" stroke-width="1.5"/></svg>`;
}
const matchesListing = listingFilter(D.table, render);
function render() {
  const q = $("#q").value.trim().toLowerCase(),
    list = D.table.filter((r) => matchesListing(r, q));
  const pc = (v: number | null) =>
    typeof v !== "number"
      ? `<td class="na">–</td>`
      : `<td class="${v < 0 ? "neg" : "pos"}">${pct(v)}</td>`;
  $("#tbl tbody").innerHTML = list
    .map(
      (r) =>
        `<tr><td class="l"><b>${esc(r.t)}</b></td><td class="co l" title="${esc(r.c)}">${esc(r.c)}</td>${sectorCell(r)}<td>${r.d}</td><td>${r.of == null ? "–" : r.of.toFixed(2)}</td>${pc(r.d1)}${pc(r.r1)}${pc(r.r6)}${pc(r.r12)}${pc(r.si)}<td class="spark">${spark(r.p)}</td></tr>`,
    )
    .join("");
  $("#count").textContent = `${list.length} IPOs`;
}
$("#q").addEventListener("input", render);

$("#theme").addEventListener("click", () => {
  const r = document.documentElement,
    dark = r.dataset.theme
      ? r.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
  r.dataset.theme = dark ? "light" : "dark";
  drawAll();
});
function drawOffers() {
  drawOfferPrices(D.offerPrices, K.base, Number($("#smoothing").value));
}
$("#smoothing").addEventListener("change", drawOffers);
function drawAll() {
  drawOffers();
  drawPaths();
  drawProfile();
  drawHeat();
  drawSignals();
  drawSettle();
  drawPersist();
}
drawAll();
render();
let rz: number;
addEventListener("resize", () => {
  clearTimeout(rz);
  rz = window.setTimeout(drawAll, 120);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawAll);
