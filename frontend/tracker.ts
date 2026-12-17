import { sectorCell, listingFilter } from "./gics";
import {
  $,
  css,
  pct,
  share,
  fmtN,
  esc,
  median,
  el,
  niceTicks,
  tipFor,
  sw,
} from "./charts";
import snapshotUrl from "../data/tracker.json?url";
const response = await fetch(snapshotUrl);
if (!response.ok) {
  $("h1").textContent = "Unable to load IPO data";
  throw new Error(response.statusText);
}
const D: typeof import("../data/tracker.json") = await response.json();
type Row = (typeof D.rows)[number];
type Summary = (typeof D.splits)[number]["rows"][number];
type Series = { v: (number | null)[]; c: string };
interface ChartOptions {
  H?: number;
  series: Series[];
  band?: number[][];
  xmax?: number;
  yfmt?: (v: number) => string;
  ylo: number;
  yhi: number;
  tipHTML: (session: number) => string;
  zero?: boolean;
}
const unsuccessful =
  new URLSearchParams(location.search).get("view") === "unsuccessful";
const eligible = D.rows.filter(
  (r): r is Row & { r6: number } => r.u && r.r6 !== null,
);
const used = unsuccessful ? eligible.filter((r) => r.r6 <= 0) : eligible;
const rows = unsuccessful ? used : D.rows;
if (unsuccessful) {
  document.title = "US IPO tracker · Unsuccessful IPOs";
  $(".nav .on").classList.remove("on");
  $("#unsuccessful").classList.add("on");
  $("h1").textContent = "Unsuccessful IPOs";
  $("#tableTitle").textContent = "Six-month results";
  $("#overviewStats").hidden = true;
  // Recompute the comparison band using only available closes in this cohort.
  D.med.forEach((_, i) => {
    const values = used
      .map((r) => r.p?.[i])
      .filter((v) => v != null)
      .sort((a, b) => a - b);
    function quantile(fraction: number) {
      if (!values.length) throw new Error("No session data");
      const index = (values.length - 1) * fraction;
      const low = Math.floor(index);
      return (
        values[low] + (values[Math.ceil(index)] - values[low]) * (index - low)
      );
    }
    D.cnt[i] = values.length;
    D.q25[i] = quantile(0.25);
    D.med[i] = quantile(0.5);
    D.q75[i] = quantile(0.75);
  });
}
$(".nav .on").setAttribute("aria-current", String("page"));
const byT = Object.fromEntries(rows.map((r) => [r.t, r]));
$("#built").textContent = D.built;
$("#lede").textContent = unsuccessful
  ? `These IPOs closed at or below their listing-day close six months later. The comparison includes only IPOs with both closes available through ${D.cutoff}.`
  : `Daily closes through ${D.cutoff} for ${fmtN(rows.length)} US listings listed since ${D.first}. Every change is measured from the listing-day close, so it shows what a buyer at the first close would have made. Dividends excluded.`;
const above = used.filter((r) => r.r6 > 0).length;
const oneYear = used.filter((r) => Number.isFinite(r.r12));
const recovered = oneYear.filter((r) => r.r12 != null && r.r12 > 0).length;
const figures = unsuccessful
  ? [
      [
        fmtN(used.length),
        "Unsuccessful IPOs",
        `${share(used.length / eligible.length)} of ${eligible.length} comparisons`,
      ],
      [
        pct(median(used.map((r) => r.r6))),
        "Median six-month change",
        "from the listing-day close",
      ],
      [
        used.filter((r) => r.r6 <= -0.5).length,
        "Down at least 50%",
        "at six months",
      ],
      [used.filter((r) => r.r6 === 0).length, "Unchanged", "at six months"],
      [
        oneYear.length ? share(recovered / oneYear.length) : "–",
        "Above listing close at 1Y",
        `${recovered} of ${oneYear.length} with data`,
      ],
    ]
  : [
      [fmtN(rows.length), "IPOs tracked", `listed since ${D.first}`],
      [
        fmtN(rows.filter((r) => r.n > 0).length),
        "With price history",
        `${fmtN(D.dailyRows)} daily closes`,
      ],
      [
        fmtN(used.length),
        "Six-month comparisons",
        "listed at least six months ago",
      ],
      [
        pct(median(used.map((r) => r.r6))),
        "Median six-month change",
        "from the listing-day close",
      ],
      [
        share(above / used.length),
        "Above day-1 close at 6M",
        `${above} of ${used.length}`,
      ],
    ];
$("#kpis").innerHTML = figures
  .map(
    ([v, l, d]) =>
      `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`,
  )
  .join("");
$("#foot").textContent =
  "Prices: IBKR regular-session daily bars. Horizon change = close on the last NYSE session on or before the anniversary ÷ listing-day close − 1. ETFs, notes, rights, warrants and spin-offs excluded; one IPO with a broken price series (ACDC) excluded. Delisted issuers often lack histories, so early and long-horizon figures are likely too favourable. A snapshot, not a live feed.";

// ---------- path chart
const pickable = rows.filter((r) => r.p).sort((a, b) => b.d.localeCompare(a.d));
$("#tickers").innerHTML = pickable
  .map((r) => `<option value="${esc(r.t)}">${esc(r.c)}</option>`)
  .join("");
const requested = new URLSearchParams(location.search).get("ticker");
let selected = pickable.find((r) => r.t === requested)?.t ?? pickable[0].t;
$("#recent").hidden = unsuccessful;
if (!unsuccessful) {
  for (const row of pickable.slice(0, 12)) {
    const button = document.createElement("button");
    button.dataset.t = row.t;
    button.title = row.c;
    button.innerHTML = `<small>${esc(row.d)}</small><strong>${esc(row.t)}</strong><span>${pct(row.si)}</span>`;
    button.addEventListener("click", () => selectIPO(row));
    $("#recentList").append(button);
  }
}
function selectIPO(row: Row) {
  selected = row.t;
  $("#pick").value = row.t;
  drawPath();
  markSel();
}
function lineChart(
  host: Element,
  {
    H = 320,
    series,
    band,
    xmax = 120,
    yfmt = (v) => pct(v, 0),
    ylo,
    yhi,
    tipHTML,
    zero = true,
  }: ChartOptions,
) {
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    m = { t: 12, r: 16, b: 34, l: 50 };
  const ticks = niceTicks(ylo, yhi, 6);
  const lo = Math.min(ylo, ticks[0]),
    hi = Math.max(yhi, ticks[ticks.length - 1]);
  const x = (i: number) => m.l + ((W - m.l - m.r) * i) / xmax,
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
        stroke: zero && t === 0 ? css("--ink3") : css("--grid"),
      },
      svg,
    );
    el(
      "text",
      { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" },
      svg,
    ).textContent = yfmt(t);
  }
  for (let i = 0; i <= xmax; i += 20)
    el(
      "text",
      { x: x(i), y: H - m.b + 18, "text-anchor": "middle" },
      svg,
    ).textContent = String(i);
  el("text", { x: W - m.r, y: H - 2, "text-anchor": "end" }, svg).textContent =
    "trading sessions since listing";
  if (band) {
    let d = "";
    band[1].forEach((v, i) => (d += (i ? "L" : "M") + x(i) + "," + y(v)));
    for (let i = band[0].length - 1; i >= 0; i--)
      d += "L" + x(i) + "," + y(band[0][i]);
    el("path", { d: d + "Z", fill: css("--band") }, svg);
  }
  const dots: SVGCircleElement[] = [];
  for (const s of series) {
    let p = "",
      pen = false;
    s.v.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      p += (pen ? "L" : "M") + x(i) + "," + y(v);
      pen = true;
    });
    el(
      "path",
      {
        d: p,
        fill: "none",
        stroke: css(s.c),
        "stroke-width": 2,
        "stroke-linejoin": "round",
      },
      svg,
    );
    dots.push(
      el(
        "circle",
        {
          r: 4,
          fill: css(s.c),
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
          xmax,
          Math.round(
            ((((ev.clientX - b.left) * W) / b.width - m.l) / (W - m.l - m.r)) *
              xmax,
          ),
        ),
      );
    cross.setAttribute("x1", String(x(i)));
    cross.setAttribute("x2", String(x(i)));
    cross.setAttribute("opacity", String(0.6));
    series.forEach((s, k) => {
      const v = s.v[i];
      if (v == null) {
        dots[k].setAttribute("opacity", String(0));
        return;
      }
      dots[k].setAttribute("cx", String(x(i)));
      dots[k].setAttribute("cy", String(y(v)));
      dots[k].setAttribute("opacity", String(1));
    });
    tip.innerHTML = tipHTML(i);
    const left = (x(i) * b.width) / W;
    tip.style.left =
      (left > b.width * 0.6 ? left - tip.offsetWidth - 14 : left + 14) + "px";
    tip.style.top = "8px";
    tip.style.opacity = "1";
  });
  hit.addEventListener("pointerleave", () => {
    tip.style.opacity = "0";
    cross.setAttribute("opacity", String(0));
    dots.forEach((d) => d.setAttribute("opacity", String(0)));
  });
}
function drawPath() {
  document
    .querySelectorAll<HTMLElement>("#recentList button")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.t === selected),
      ),
    );
  const sel = byT[selected],
    sp = sel && sel.p ? sel.p : [];
  const vals = [...D.q25, ...D.q75, ...sp].filter((v) => v != null);
  const series: Series[] = [{ v: D.med, c: "--s2" }];
  if (sp.length) series.push({ v: sp, c: "--s1" });
  lineChart($("#path"), {
    H: 340,
    series,
    band: [D.q25, D.q75],
    ylo: Math.min(-0.8, ...vals),
    yhi: Math.max(0.2, ...vals),
    tipHTML: (i) =>
      `<b>Session ${i}</b><br>` +
      (sp.length
        ? `${sw("--s1")}<span class="k">${esc(selected)}</span> ${sp[i] == null ? "no close" : pct(sp[i])}<br>`
        : "") +
      `${sw("--s2")}<span class="k">Median</span> ${pct(D.med[i])}<br><span class="k">Middle half</span> ${pct(D.q25[i])} to ${pct(D.q75[i])}<br><span class="k">IPOs with a close</span> ${D.cnt[i]}`,
  });
  $("#pathLegend").innerHTML =
    `<span><i style="background:${css("--s1")}"></i>${esc(selected)} · ${esc(sel.c)} · ${sel.d} · ${sel.r6 == null ? "Since IPO " + pct(sel.si) : "6M " + pct(sel.r6)}</span><span><i style="background:${css("--s2")}"></i>Median</span><span><i class="band"></i>Middle half (25th–75th percentile)</span>`;
}
$("#pick").addEventListener("change", (e) => {
  const v = $("#pick").value.trim().toUpperCase();
  const h = byT[v] || pickable.find((r) => r.c.toUpperCase().includes(v));
  if (h && h.p) {
    selectIPO(h);
  }
});

function drawHit() {
  lineChart($("#hit"), {
    H: 260,
    series: [{ v: D.hit.map((v, i) => (i ? v : null)), c: "--s1" }],
    ylo: 0,
    yhi: 0.6,
    zero: false,
    yfmt: (v) => share(v),
    tipHTML: (i) =>
      `<b>Session ${i}</b><br>${share(D.hit[i] || 0)} above the listing-day close<br><span class="k">IPOs with a close</span> ${D.cnt[i]}`,
  });
}

// ---------- dot + interval plot
function dotPlot(
  host: Element,
  items: Summary[],
  { label = (r: Summary) => r.b, metric = "six-month change" } = {},
) {
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    rowH = 30,
    m = {
      t: 4,
      r: 128,
      b: 26,
      l: Math.min(
        170,
        Math.max(
          70,
          7 * Math.max(...items.map((r) => String(label(r)).length)),
        ),
      ),
    };
  const H = m.t + m.b + rowH * items.length;
  let lo = Math.min(...items.map((r) => r.lo)),
    hi = Math.max(0, ...items.map((r) => r.hi));
  const ticks = niceTicks(lo, hi, 4);
  lo = Math.min(lo, ticks[0]);
  hi = Math.max(hi, ticks[ticks.length - 1]);
  const x = (v: number) => m.l + ((W - m.l - m.r) * (v - lo)) / (hi - lo);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  for (const t of ticks) {
    el(
      "line",
      {
        x1: x(t),
        x2: x(t),
        y1: m.t,
        y2: H - m.b,
        stroke: t === 0 ? css("--ink3") : css("--grid"),
      },
      svg,
    );
    el(
      "text",
      { x: x(t), y: H - 6, "text-anchor": "middle" },
      svg,
    ).textContent = pct(t, 0);
  }
  const tip = tipFor(host);
  items.forEach((r, i) => {
    const cy = m.t + i * rowH + rowH / 2;
    const lab = el(
      "text",
      { x: m.l - 10, y: cy + 4, "text-anchor": "end" },
      svg,
    );
    lab.textContent = label(r);
    lab.style.fill = css("--ink2");
    lab.style.fontSize = "12px";
    el(
      "line",
      {
        x1: x(r.lo),
        x2: x(r.hi),
        y1: cy,
        y2: cy,
        stroke: css("--ink3"),
        "stroke-width": 2,
        "stroke-linecap": "round",
      },
      svg,
    );
    el(
      "circle",
      {
        cx: x(r.med),
        cy,
        r: 5.5,
        fill: css(r.med < 0 ? "--neg" : "--pos"),
        stroke: css("--surface"),
        "stroke-width": 2,
      },
      svg,
    );
    const v = el("text", { x: W - m.r + 10, y: cy + 4 }, svg);
    v.innerHTML = `<tspan font-weight="600">${pct(r.med)}</tspan><tspan dx="6">n ${r.n}</tspan>`;
    v.style.fill = css("--ink");
    v.style.fontSize = "12px";
    const h = el(
      "rect",
      { x: 0, y: cy - rowH / 2, width: W, height: rowH, fill: "transparent" },
      svg,
    );
    h.addEventListener("pointermove", (ev) =>
      tip.show(
        `<b>${esc(label(r))}</b><br><span class="k">Median ${metric}</span> ${pct(r.med)}<br><span class="k">90% interval</span> ${pct(r.lo)} to ${pct(r.hi)}<br><span class="k">Mean</span> ${pct(r.mean)}<br><span class="k">Finished above zero</span> ${share(r.above)}<br><span class="k">IPOs</span> ${r.n}`,
        ev,
      ),
    );
    h.addEventListener("pointerleave", tip.hide);
  });
}
function takeaway(sp: (typeof D.splits)[number]) {
  const r = sp.rows,
    best = r.reduce((a, b) => (b.med > a.med ? b : a)),
    worst = r.reduce((a, b) => (b.med < a.med ? b : a));
  const gap = Math.round((best.med - worst.med) * 100),
    sep = best.lo > worst.hi;
  return `Best: ${best.b} (${pct(best.med)}). Worst: ${worst.b} (${pct(worst.med)}). Gap ${gap} points${sep ? ", and the intervals don't overlap." : "; the intervals overlap."}`;
}
function drawSplits() {
  const host = $("#splits");
  host.innerHTML = "";
  for (const sp of D.splits) {
    const c = document.createElement("section");
    c.className = "card";
    c.innerHTML = `<h2>${esc(sp.title)}</h2><p class="sub">${esc(sp.sub)}</p><div class="chart"></div><p class="take">${esc(takeaway(sp))}</p>`;
    host.appendChild(c);
    dotPlot(c.querySelector(".chart")!, sp.rows, {
      metric: sp.id === "mom" ? "month 1 to 6 change" : "six-month change",
    });
  }
  // distribution as the last tile
  const c = document.createElement("section");
  c.className = "card";
  c.innerHTML = `<h2>Distribution of six-month changes</h2><p class="sub">${used.length} IPOs in 10-point bins</p><div class="chart"></div><p class="take">Mean ${pct(used.reduce((a, r) => a + r.r6, 0) / used.length)} vs median ${pct(median(used.map((r) => r.r6)))}: a few big winners pull the mean up.</p>`;
  host.appendChild(c);
  drawDist(c.querySelector(".chart")!);
}
function drawDist(host: Element) {
  const edges: number[] = [];
  for (let v = -1; v < 1.0001; v += 0.1) edges.push(+v.toFixed(1));
  const bins = edges
    .slice(0, -1)
    .map((e, i) => ({ lo: e, hi: edges[i + 1], n: 0 }));
  bins.push({ lo: 1, hi: Infinity, n: 0 });
  used.forEach((r) => {
    const i =
      r.r6 >= 1
        ? bins.length - 1
        : Math.min(bins.length - 2, Math.floor((r.r6 + 1) / 0.1 + 1e-9));
    bins[i].n++;
  });
  const W = Math.max(300, host.clientWidth),
    H = 230,
    m = { t: 10, r: 8, b: 30, l: 34 };
  const max = Math.max(...bins.map((b) => b.n)),
    bw = (W - m.l - m.r) / bins.length,
    y = (v: number) => m.t + (H - m.t - m.b) * (1 - v / max);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  for (const t of niceTicks(0, max, 4)) {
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
    const x0 = m.l + i * bw + 1;
    el(
      "rect",
      {
        x: x0,
        y: y(b.n),
        width: bw - 2,
        height: Math.max(0, H - m.b - y(b.n)),
        rx: 3,
        fill: css(b.lo < 0 ? "--neg" : "--pos"),
      },
      svg,
    );
    const h = el(
      "rect",
      { x: x0, y: m.t, width: bw, height: H - m.t - m.b, fill: "transparent" },
      svg,
    );
    const label =
      b.hi === Infinity
        ? "+100% or more"
        : `${pct(b.lo, 0)} to ${pct(b.hi, 0)}`;
    h.addEventListener("pointermove", (ev) =>
      tip.show(
        `<b>${label}</b><br>${b.n} IPOs (${share(b.n / used.length)})`,
        ev,
      ),
    );
    h.addEventListener("pointerleave", tip.hide);
  });
  (
    [
      [-1, "−100%"],
      [-0.5, "−50%"],
      [0, "0"],
      [0.5, "+50%"],
      [1, "≥+100%"],
    ] as const
  ).forEach(([v, t]) => {
    const i = Math.round((v + 1) / 0.1);
    el(
      "text",
      {
        x: m.l + i * bw + (v === 1 ? bw / 2 : 0),
        y: H - 10,
        "text-anchor": "middle",
      },
      svg,
    ).textContent = String(t);
  });
}

// ---------- table
const cols: [keyof Row, string, string][] = [
  ["t", "Ticker", "s"],
  ["c", "Company", "s"],
  ["sec", "GICS sector", "s"],
  ["d", "IPO date", "s"],
  ["of", "Offer", "n"],
  ["d1", "Day-1 move", "p"],
  ["r1", "1M", "p"],
  ["r3", "3M", "p"],
  ["r6", "6M", "p"],
  ["r12", "1Y", "p"],
  ["r36", "3Y", "p"],
  ["si", "Since IPO", "p"],
];
let sortKey: keyof Row = unsuccessful ? "r6" : "d",
  sortDir = unsuccessful ? 1 : -1;
$("#tbl thead").innerHTML =
  "<tr>" +
  cols
    .map(
      ([k, l, t]) =>
        `<th data-k="${k}" class="${t === "s" && k !== "d" ? "l" : ""}" scope="col">${l}</th>`,
    )
    .join("") +
  "</tr>";
document.querySelectorAll<HTMLElement>("#tbl th").forEach((th) =>
  th.addEventListener("click", () => {
    const k = (th as HTMLElement).dataset.k as keyof Row;
    sortDir =
      sortKey === k
        ? -sortDir
        : cols.find((c) => c[0] === k)![2] === "s"
          ? 1
          : -1;
    sortKey = k;
    render();
  }),
);
[...new Set(rows.map((r) => r.y))]
  .sort()
  .forEach((y) =>
    $("#fYear").insertAdjacentHTML("beforeend", `<option>${y}</option>`),
  );
["Under $5", "$5 to $15", "$15 and up"].forEach((y) =>
  $("#fTier").insertAdjacentHTML("beforeend", `<option>${y}</option>`),
);
const matchesListing = listingFilter(rows, render);
["#q", "#fYear", "#fTier"].forEach((s) =>
  $(s).addEventListener("input", render),
);
function cellHTML(r: Row, k: keyof Row, t: string) {
  if (k === "sec") return sectorCell(r);
  const v = r[k];
  if (t === "p")
    return typeof v !== "number"
      ? `<td class="na">–</td>`
      : `<td class="${v < 0 ? "neg" : v > 0 ? "pos" : ""}">${pct(v)}</td>`;
  if (t === "n")
    return typeof v !== "number"
      ? `<td class="na">–</td>`
      : `<td>${v.toFixed(2)}</td>`;
  if (k === "c") return `<td class="co" title="${esc(v)}">${esc(v)}</td>`;
  if (k === "t") return `<td><b>${esc(v)}</b></td>`;
  return `<td class="${k === "d" ? "" : "l"}">${esc(v || "")}</td>`;
}
function render() {
  const q = $("#q").value.trim().toLowerCase(),
    y = $("#fYear").value,
    ti = $("#fTier").value;
  const list = rows.filter(
    (r) =>
      (!y || String(r.y) === y) &&
      (!ti || r.tier === ti) &&
      matchesListing(r, q),
  );
  list.sort((a, b) => {
    const A = a[sortKey],
      B = b[sortKey];
    if (A == null || A === "") return 1;
    if (B == null || B === "") return -1;
    return (A < B ? -1 : A > B ? 1 : 0) * sortDir;
  });
  document
    .querySelectorAll<HTMLElement>("#tbl th")
    .forEach((th) =>
      th.setAttribute(
        "aria-sort",
        String(
          th.dataset.k === sortKey
            ? sortDir > 0
              ? "ascending"
              : "descending"
            : "none",
        ),
      ),
    );
  $("#tbl tbody").innerHTML = list
    .map(
      (r) =>
        `<tr data-t="${esc(r.t)}" class="${r.t === selected ? "sel" : ""}">` +
        cols.map(([k, , t]) => cellHTML(r, k, t)).join("") +
        "</tr>",
    )
    .join("");
  $("#count").textContent = `${fmtN(list.length)} IPOs`;
}
function markSel() {
  document
    .querySelectorAll("#tbl tbody tr")
    .forEach((tr) =>
      tr.classList.toggle("sel", (tr as HTMLElement).dataset.t! === selected),
    );
}
$("#tbl tbody").addEventListener("click", (e) => {
  if ((e.target as Element).closest("details")) return;
  const tr = (e.target as Element).closest("tr");
  if (!tr) return;
  const r = byT[(tr as HTMLElement).dataset.t!];
  if (r && r.p) {
    selectIPO(r);
    $("#path").scrollIntoView({ behavior: "smooth", block: "center" });
  }
});

$("#theme").addEventListener("click", () => {
  const root = document.documentElement,
    dark = root.dataset.theme
      ? root.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  drawAll();
});
function drawAll() {
  drawPath();
  if (unsuccessful) return;
  drawHit();
  dotPlot($("#hz"), D.horizons, { metric: "change" });
  drawSplits();
}
if (requested && byT[requested]) {
  $("#q").value = requested;
  if (byT[requested].p) $("#pick").value = requested;
}
drawAll();
render();
let rz: number;
addEventListener("resize", () => {
  clearTimeout(rz);
  rz = setTimeout(drawAll, 120);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawAll);
