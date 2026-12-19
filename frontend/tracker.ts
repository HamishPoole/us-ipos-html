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
} from "./charts";
import snapshotUrl from "../data/tracker.json?url";
import reference from "../data/reference-ipos.json";
const response = await fetch(snapshotUrl);
if (!response.ok) {
  $("h1").textContent = "Unable to load IPO data";
  throw new Error(response.statusText);
}
const D: typeof import("../data/tracker.json") = await response.json();
type Row = (typeof D.rows)[number];
type Summary = (typeof D.splits)[number]["rows"][number];
/** `dash`, `width` and `label` override the defaults; a label is drawn at the line's end. */
type Series = {
  v: (number | null)[];
  c: string;
  dash?: string;
  width?: number;
  label?: string;
};
interface ChartOptions {
  H?: number;
  series: Series[];
  band?: number[][];
  xmax?: number;
  yfmt?: (v: number) => string;
  ylo: number;
  yhi: number;
  tipHTML: (session: number) => string | Promise<string>;
  zero?: boolean;
  /** A title for the vertical axis. */
  ytitle?: string;
  /** Clicking pins the hover box and adds this footer, e.g. a link onward. */
  pin?: (session: number) => string;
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
// The "More pages" menu closes on Escape or a click anywhere else.
const navMore = document.querySelector<HTMLDetailsElement>(".nav-more");
if (navMore) {
  document.addEventListener("click", (e) => {
    if (!navMore.contains(e.target as Node)) navMore.open = false;
  });
  navMore.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !navMore.open) return;
    navMore.open = false;
    navMore.querySelector("summary")!.focus();
  });
}
const byT = Object.fromEntries(rows.map((r) => [r.t, r]));
$("#built").textContent = "Updated " + D.built;
$("#lede").innerHTML = unsuccessful
  ? `These IPOs closed at or below their listing-day close six months later. The comparison includes only IPOs with both closes available through <strong>${esc(D.cutoff)}</strong>.`
  : `Daily closes through <strong>${esc(D.cutoff)}</strong> for <strong>${fmtN(rows.length)} US IPOs</strong> since ${esc(D.first)}. Every change is measured from the listing-day close: what a buyer at the first close would have made, before dividends.`;
/** "2026-12-04" → "4 Dec 2026". */
const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(m) - 1]} ${y}`;
};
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
        "Above listing-day close at 6M",
        `${above} of ${used.length}`,
      ],
    ];
$("#kpis").innerHTML = figures
  .map(
    ([v, l, d]) =>
      `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`,
  )
  .join("");
$("#foot").innerHTML = `<b>Notes</b><ul>
<li>Prices are IBKR regular-session daily bars. A snapshot, not a live feed.</li>
<li>Horizon change = close on the last NYSE session on or before the anniversary ÷ listing-day close − 1.</li>
<li>ETFs, notes, rights, warrants and spin-offs are excluded, as is one IPO with a broken price series (ACDC).</li>
<li>Delisted issuers often lack histories, so early and long-horizon figures are likely too favourable.</li></ul>`;

// ---------- path chart
const pickable = rows.filter((r) => r.p).sort((a, b) => b.d.localeCompare(a.d));
$("#tickers").innerHTML = pickable
  .map((r) => `<option value="${esc(r.t)}">${esc(r.c)}</option>`)
  .join("");
const requested = new URLSearchParams(location.search).get("ticker");
// Open on the newest IPO with a month of trading, so the first chart has a
// path to compare; the Recent IPOs strip still starts with the newest listing.
const sessions = (r: Row) => {
  let i = (r.p ?? []).length - 1;
  while (i >= 0 && r.p![i] == null) i--;
  return i;
};
let selected =
  pickable.find((r) => r.t === requested)?.t ??
  (pickable.find((r) => sessions(r) >= 20) ?? pickable[0]).t;
$("#recent").hidden = unsuccessful;
if (!unsuccessful) {
  for (const row of pickable.slice(0, 12)) {
    const button = document.createElement("button");
    button.dataset.t = row.t;
    button.title = row.c;
    button.setAttribute(
      "aria-label",
      row.t + " · " + row.c + " · " + pct(row.si),
    );
    const sign =
      row.si == null ? "" : row.si < 0 ? "neg" : row.si > 0 ? "pos" : "";
    button.innerHTML = `<small>${longDate(row.d)}</small><strong>${esc(row.t)}</strong><span class="co">${esc(row.c)}</span><span class="${sign}">${pct(row.si)} <span class="since">since listing close</span></span>`;
    button.addEventListener("click", () => selectIPO(row));
    $("#recentList").append(button);
  }
}
if (!unsuccessful && pickable[0])
  $("#recent > summary small").textContent =
    `The 12 newest listings · newest ${pickable[0].t}, ${longDate(pickable[0].d)}`;
function selectIPO(row: Row) {
  selected = row.t;
  $("#jumpNote").hidden = true;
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
    pin,
    ytitle,
  }: ChartOptions,
) {
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    m = { t: 12, r: 16, b: 40, l: ytitle ? 62 : 50 };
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
        "stroke-width": zero && t === 0 ? 1.5 : 1,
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
      { x: x(i), y: H - m.b + 16, "text-anchor": "middle" },
      svg,
    ).textContent = String(i);
  el(
    "text",
    {
      x: m.l + (W - m.l - m.r) / 2,
      y: H - 2,
      "text-anchor": "middle",
      class: "axis-title",
    },
    svg,
  ).textContent = "trading sessions since IPO";
  if (ytitle)
    el(
      "text",
      {
        x: 0,
        y: 0,
        transform: `translate(12 ${m.t + (H - m.t - m.b) / 2}) rotate(-90)`,
        "text-anchor": "middle",
        class: "axis-title",
      },
      svg,
    ).textContent = ytitle;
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
        "stroke-dasharray":
          s.dash ??
          (
            {
              "--peer": "6 3",
              "--sector": "2 3",
              "--group": "10 4",
              "--industry": "7 3 2 3",
            } as Record<string, string>
          )[s.c] ??
          "none",
        "stroke-width": s.width ?? (s.c === "--s1" ? 2.5 : 2),
        "stroke-linejoin": "round",
      },
      svg,
    );
    let end = s.v.length - 1;
    while (end >= 0 && s.v[end] == null) end--;
    if (s.label && end >= 0) {
      const text = el(
        "text",
        {
          x: x(end),
          y: y(s.v[end]!) - 7,
          "text-anchor": end > xmax / 2 ? "end" : "start",
          stroke: css("--surface"),
          "stroke-width": 3,
          "paint-order": "stroke",
        },
        svg,
      );
      text.textContent = s.label;
      text.style.fill = css("--ink2");
    }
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
  let active = -1,
    pinned = false;
  const sessionAt = (clientX: number) => {
    const b = svg.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        xmax,
        Math.round(
          ((((clientX - b.left) * W) / b.width - m.l) / (W - m.l - m.r)) * xmax,
        ),
      ),
    );
  };
  function hide() {
    active = -1;
    pinned = false;
    tip.classList.remove("pinned");
    tip.style.opacity = "0";
    cross.setAttribute("opacity", String(0));
    dots.forEach((d) => d.setAttribute("opacity", String(0)));
  }
  function focus(i: number) {
    const b = svg.getBoundingClientRect();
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
    if (i === active) return;
    active = i;
    function show(html: string) {
      if (active !== i || !tip.isConnected) return;
      tip.innerHTML =
        html +
        (!pin
          ? ""
          : pinned
            ? pin(i)
            : '<div class="tip-hint">Click to pin this session and open its fundamentals</div>');
      const left = (x(i) * b.width) / W;
      tip.style.left =
        Math.max(
          0,
          left + tip.offsetWidth + 14 > b.width
            ? left - tip.offsetWidth - 14
            : left + 14,
        ) + "px";
      tip.style.top = "8px";
      tip.style.opacity = "1";
    }
    const content = tipHTML(i);
    if (typeof content === "string") show(content);
    else {
      if (!tip.innerHTML) show("Loading earnings…");
      content.then(show).catch(() => {
        show("Earnings archive unavailable");
        active = -1;
      });
    }
  }
  hit.addEventListener("pointermove", (ev) => {
    if (!pinned) focus(sessionAt(ev.clientX));
  });
  hit.addEventListener("pointerleave", () => {
    if (!pinned) hide();
  });
  if (pin) {
    // A click pins the box so its link can be reached; clicking the same
    // session again, the close button, Escape or anywhere else unpins it.
    hit.addEventListener("click", (ev) => {
      const i = sessionAt(ev.clientX);
      if (pinned && i === active) return hide();
      pinned = true;
      active = -1;
      tip.classList.add("pinned");
      focus(i);
    });
    tip.addEventListener("click", (e) => {
      if ((e.target as Element).closest(".unpin")) hide();
    });
    unpinPath = hide;
  }
}
/** Unpins the price chart's hover box; replaced each time the chart redraws. */
let unpinPath: (() => void) | undefined;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") unpinPath?.();
});
document.addEventListener("click", (e) => {
  if (!(e.target as Element).closest("#path")) unpinPath?.();
});
const levels = [
  ["all", "Overall", 0, "--s2"],
  ["sec", "GICS sector", 2, "--sector"],
  ["group", "GICS industry group", 4, "--group"],
  ["industry", "GICS industry", 6, "--industry"],
  ["subIndustry", "GICS sub-industry", 8, "--peer"],
] as const;
const enabled = new Set<string>(levels.map(([key]) => key));
let revision = 0;
const age = (i: number) =>
  i === 0
    ? "Listing-day close"
    : i + " session" + (i === 1 ? "" : "s") + " since IPO";
$("#better").onchange = () => void drawPath();
/** The fundamentals explorer for a listing, as of a session after its IPO. */
const fundamentalsHref = (row: Row, session: number) =>
  `fundamentals-explorer.html?t=${encodeURIComponent(row.t)}&d=${row.d}&s=${session}`;
async function drawPath() {
  const rev = ++revision;
  document
    .querySelectorAll<HTMLElement>("#recentList button")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.t === selected),
      ),
    );
  const sel = byT[selected],
    sp = sel.p ?? [];
  let last = Math.min(sp.length, D.med.length) - 1;
  while (last >= 0 && sp[last] == null) last--;
  const pool = used.filter(
    (r) =>
      r !== sel &&
      r.p &&
      !(["CCHH", "FDVS"].includes(sel.t) && ["CCHH", "FDVS"].includes(r.t)),
  );
  const choice = $("#better").value;
  const filter = ($("#better") as unknown as HTMLSelectElement)
    .selectedOptions[0].text;
  let matches: (Set<unknown> | null)[] | undefined;
  if (choice) {
    $("#path").textContent = "Checking peer earnings…";
    $("#peerSummary").textContent = "";
    try {
      matches = await (
        await import("./path-earnings")
      ).betterPeers(sel, pool, choice);
    } catch {
      if (rev === revision)
        $("#path").textContent =
          "Earnings unavailable. Turn off the filter to see all peers.";
      return;
    }
    if (rev !== revision) return;
  }
  const comparisons = levels.map(([field, title, digits, color]) => {
    const code = sel.gics.slice(0, digits);
    const peers = !digits
      ? pool
      : code
        ? pool.filter((r) => r.gics.startsWith(code))
        : [];
    const samples = D.med.map((_, i) =>
      peers
        .map((r) => (!matches || matches[i]?.has(r) ? r.p?.[i] : null))
        .filter((v) => v != null),
    );
    return {
      peers,
      field,
      title,
      color,
      code,
      name:
        field !== "all"
          ? sel[field]
          : unsuccessful
            ? "Unsuccessful IPOs"
            : "All eligible IPOs",
      v: digits || choice ? samples.map(median) : D.med,
      counts: digits || choice ? samples.map((s) => s.length) : D.cnt,
      available: samples.some((s) => s.length),
    };
  });
  const choices = $("#peerChoices");
  choices.innerHTML = comparisons
    .map(({ field, title, color, code, name, v, counts, available }, index) => {
      const n = counts[last];
      const status = available
        ? n
          ? `${pct(v[last])} · ${n} ${index ? (n === 1 ? "peer" : "peers") : "IPOs"}`
          : "No shared close"
        : choice
          ? "No matches"
          : code
            ? "No eligible peers"
            : "Unclassified";
      return `<label style="--lineColor:var(${color})"><span><input type="checkbox" data-level="${field}" ${enabled.has(field) && available ? "checked" : ""} ${available ? "" : "disabled"} />${title}</span><strong>${esc(name || "Unavailable")}</strong><small>${status}</small></label>`;
    })
    .join("");
  const visible = comparisons.filter(
    (c) => c.available && enabled.has(c.field),
  );
  const series: Series[] = visible.map((c) => ({ v: c.v, c: c.color }));
  const shown = COMPANIES.filter(
    ([t]) => companiesOn.has(t) && t !== sel.t && companyPaths.has(t),
  );
  for (const [t, name, dash] of shown)
    series.push({
      v: companyPaths.get(t)!.p,
      c: "--ink2",
      dash,
      width: 1.5,
      label: name,
    });
  series.push({ v: sp, c: "--s1" });
  const band = !choice && enabled.has("all") ? [D.q25, D.q75] : undefined;
  const vals = [...series.flatMap((s) => s.v), ...(band?.flat() ?? [])].filter(
    (v) => v != null,
  );
  const ticker = esc(selected);
  const keys = visible.map(
    ({ color, title, name }) =>
      `<span title="${esc(title)} median · ${esc(name)}"><i style="background:var(${color})"></i>${title.replace("GICS ", "").replace(/^./, (c) => c.toUpperCase())}</span>`,
  );
  $("#pathLegend").innerHTML =
    `<div class="legend"><span title="Listed ${sel.d}"><i style="background:var(--s1)"></i><b>${ticker}</b> · ${esc(sel.c)}</span><span><b>${pct(sp[last])}</b> · ${age(last)}</span><a class="fx-link" href="${fundamentalsHref(sel, Math.max(0, last))}">Fundamentals ›</a></div>` +
    (keys.length
      ? `<div class="legend"><b>Medians</b> ${keys.join(" ")}${band ? ' <span title="Overall 25th–75th percentile"><i class="band"></i>Middle 50% of IPOs</span>' : ""}</div>`
      : "") +
    (shown.length
      ? `<div class="legend"><b>Companies</b> ${shown
          .map(
            ([t, name]) =>
              `<span title="Listed ${companyPaths.get(t)!.d}"><i style="background:var(--ink2)"></i>${name} · ${companyPaths.get(t)!.d.slice(0, 4)}</span>`,
          )
          .join(" ")}</div>`
      : "");
  $("#activeCount").textContent =
    `· ${visible.length} of 5 shown${choice ? " · " + filter : ""}`;
  const primary = visible
    .slice()
    .reverse()
    .find((c) => c.v[last] != null);
  const ret = sp[last];
  let summary =
    last < 0
      ? "No closing prices available."
      : last === 0
        ? `${selected} is at the listing-day close.`
        : `After ${last} trading session${last === 1 ? "" : "s"}, ${selected} returned ${pct(ret)}.`;
  if (primary && ret != null) {
    const m = primary.v[last]!,
      n = primary.counts[last];
    const gap = Math.abs((ret - m) * 100);
    const group =
      primary.field === "all"
        ? primary.name
        : `${primary.name} (${selected}’s ${primary.title})`;
    summary += ` The median for ${group} was ${pct(m)} across ${n} ${n === 1 ? "IPO" : "IPOs"}. ${selected} ${gap < 0.05 ? "matched that median to one decimal place" : (ret > m ? "led" : "trailed") + " by " + gap.toFixed(1) + " percentage points"}.`;
  }
  if (choice && !primary)
    summary += matches?.[last]
      ? " No matching peers in the selected groups."
      : " Required fundamentals unavailable at this session.";
  if (!sel.gics) summary += " GICS classification unavailable.";
  $("#peerSummary").textContent = summary;
  lineChart($("#path"), {
    H: 340,
    ytitle: "Change from listing-day close",
    series,
    band,
    ylo: Math.min(-0.05, ...vals),
    yhi: Math.max(0.05, ...vals),
    tipHTML: async (i) =>
      (await import("./path-earnings")).earningsBox(
        sel,
        i,
        visible.map((c) => ({
          ...c,
          peers: matches ? c.peers.filter((p) => matches[i]?.has(p)) : c.peers,
        })),
      ),
    pin: (i) =>
      `<div class="tip-actions"><a class="open-fundamentals" href="${fundamentalsHref(sel, i)}">Open fundamentals explorer →</a><button type="button" class="unpin" aria-label="Unpin the hover box">×</button></div>`,
  });
}
// ---------- company comparisons: well-known IPOs, each from its own listing day
const COMPANIES = [
  ["ANT", "Anthropic", "5 3"],
  ["SPCX", "SpaceX", "1 3"],
  ["ARM", "Arm", "9 3 2 3"],
  ["ABNB", "Airbnb", "8 2"],
  ["DASH", "DoorDash", "2 2 6 2"],
  ["WE", "WeWork", "3 2"],
] as const;
// Airbnb and DoorDash (December 2020) predate the tracker and come from
// data/reference-ipos.json.
// WeWork has no price history in the available sources.
const companyPaths = new Map<string, { d: string; p: (number | null)[] }>();
for (const [t] of COMPANIES) {
  const row =
    D.rows.find((r) => r.t === t && r.p) ??
    reference.rows.find((r) => r.t === t);
  if (row?.p) companyPaths.set(t, { d: row.d, p: row.p });
}
const companiesOn = new Set<string>();
$("#companyChoices").innerHTML = COMPANIES.map(([t, name]) => {
  const path = companyPaths.get(t);
  return path
    ? `<label class="company-toggle" title="Listed ${path.d}"><input type="checkbox" data-company="${t}" />${name}</label>`
    : `<label class="company-toggle" title="No price history in the available sources"><input type="checkbox" data-company="${t}" disabled />${name} <small>no data</small></label>`;
}).join("");
$("#companyChoices").addEventListener("change", (e) => {
  const key = (e.target as HTMLInputElement).dataset.company!;
  if (companiesOn.has(key)) companiesOn.delete(key);
  else companiesOn.add(key);
  drawPath();
  document
    .querySelector<HTMLInputElement>(`input[data-company="${key}"]`)
    ?.focus({ preventScroll: true });
});
$("#peerChoices").addEventListener("change", (e) => {
  const key = (e.target as HTMLInputElement).dataset.level!;
  if (enabled.has(key)) enabled.delete(key);
  else enabled.add(key);
  drawPath();
  document
    .querySelector<HTMLInputElement>(`input[data-level="${key}"]`)
    ?.focus({ preventScroll: true });
});
$("#pick").addEventListener("change", (e) => {
  const v = $("#pick").value.trim().toUpperCase();
  const h = byT[v] || pickable.find((r) => r.c.toUpperCase().includes(v));
  if (h && h.p) {
    selectIPO(h);
  }
});

// ---------- jump to the most under- or overvalued IPO (magic formula)
const rankings = new Map<number, ReturnType<typeof rank>>();
function rank(session: number) {
  return import("./path-valuation").then((m) =>
    m.rankValuations(pickable, session),
  );
}
const sessionName = (n: number) =>
  n ? `${n} trading sessions` : "the listing day";
// Each button steps one place further down its end of the ranking per click,
// wrapping round at the end; changing the session starts both over.
const steps = { under: 0, over: 0 };
const ordinal = (n: number) =>
  n +
  (n % 100 >= 11 && n % 100 <= 13
    ? "th"
    : (["th", "st", "nd", "rd"][n % 10] ?? "th"));
function resetSteps() {
  steps.under = steps.over = 0;
  document
    .querySelectorAll<HTMLElement>(".jump-btn small")
    .forEach((small) => (small.textContent = small.dataset.first!));
}
document
  .querySelectorAll<HTMLElement>(".jump-btn small")
  .forEach((small) => (small.dataset.first = small.textContent!));
$("#jumpSession").addEventListener("change", resetSteps);
const percent = (v: number) =>
  (v < 0 ? "−" : "") +
  Math.abs(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) +
  "%";
async function jump(direction: "under" | "over") {
  const session = Number($("#jumpSession").value);
  const status = $("#jumpResult");
  status.textContent = "Ranking IPOs on the magic formula…";
  if (!rankings.has(session)) rankings.set(session, rank(session));
  let ranked;
  try {
    ranked = await rankings.get(session)!;
  } catch {
    rankings.delete(session);
    status.textContent = "The financial statements are unavailable. Try again.";
    return;
  }
  if (ranked.length < 2) {
    status.textContent = `Too few IPOs have operating income, a balance sheet and a market value after ${sessionName(session)}. Try a later session.`;
    return;
  }
  const n = ranked.length,
    step = steps[direction] % n,
    place = step + 1;
  steps[direction] = step + 1;
  const pick = direction === "under" ? ranked[step] : ranked[n - 1 - step];
  const next = (place % n) + 1;
  document.querySelector<HTMLElement>(
    `.jump-btn.${direction} small`,
  )!.textContent =
    `Click again for the ${next === 1 ? "most" : ordinal(next) + " most"} ${direction}valued · ${place} of ${n}`;
  selectIPO(byT[pick.row.t]);
  status.textContent = "";
  // The explanation sits above the chart, where the jump lands.
  const note = $("#jumpNote");
  note.hidden = false;
  note.scrollIntoView({ behavior: "smooth", block: "start" });
  note.innerHTML =
    `<a href="${fundamentalsHref(byT[pick.row.t], session)}" title="Open the fundamentals explorer"><b>${esc(pick.row.t)}</b></a> is the ${place === 1 ? "" : ordinal(place) + " "}most ${direction}valued of ${n} IPOs on Greenblatt's magic formula after ${sessionName(session)}: ` +
    `earnings yield ${percent(pick.earningsYield)} (rank ${pick.yieldRank} of ${n}) and return on capital ${percent(pick.returnOnCapital)} (rank ${pick.capitalRank} of ${n}). ` +
    `<small>EBIT ${esc(pick.ebitBasis)} · ${esc(pick.balanceBasis)}.</small>`;
}
document
  .querySelectorAll<HTMLButtonElement>(".jump-btn")
  .forEach((button) =>
    button.addEventListener("click", () =>
      jump(button.dataset.dir as "under" | "over"),
    ),
  );

function drawHit() {
  lineChart($("#hit"), {
    H: 260,
    series: [
      {
        v: D.hit.map((v, i) => (i ? v : null)),
        c: "--s1",
        label: share(D.hit[D.hit.length - 1] || 0),
      },
    ],
    ytitle: "Share of IPOs",
    ylo: 0,
    yhi: 0.6,
    zero: false,
    yfmt: (v) => share(v),
    tipHTML: (i) =>
      `<b>${age(i)}</b><br>${share(D.hit[i] || 0)} above the listing-day close<br><span class="k">IPOs with a close</span> ${D.cnt[i]}`,
  });
}

// ---------- dot + interval plot
function dotPlot(
  host: Element,
  items: Summary[],
  {
    label = (r: Summary) => r.b,
    metric = "six-month change",
    minHeight = 0,
  } = {},
) {
  host.innerHTML = "";
  const W = Math.max(300, host.clientWidth),
    narrow = W < 480,
    m = { t: 4, r: narrow ? 96 : 128, b: 26, l: 70 };
  // Rows stretch to minHeight so a short list can sit level with a taller chart.
  const rowH = Math.max(30, Math.floor((minHeight - m.t - m.b) / items.length));
  const H = m.t + m.b + rowH * items.length;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
  // Fit the label column to the longest label, up to 30% of a phone screen.
  const probe = el("text", {}, svg);
  probe.style.fontSize = "12px";
  const widths = items.map((r) => {
    probe.textContent = String(label(r));
    return probe.getComputedTextLength();
  });
  probe.remove();
  m.l = Math.round(
    Math.min(narrow ? W * 0.3 : 200, Math.max(70, Math.max(...widths) + 16)),
  );
  let lo = Math.min(...items.map((r) => r.lo)),
    hi = Math.max(0, ...items.map((r) => r.hi));
  // About one tick per 56px, so labels never run together on a phone.
  const ticks = niceTicks(
    lo,
    hi,
    Math.max(2, Math.min(4, Math.floor((W - m.l - m.r) / 56))),
  );
  lo = Math.min(lo, ticks[0]);
  hi = Math.max(hi, ticks[ticks.length - 1]);
  const x = (v: number) => m.l + ((W - m.l - m.r) * (v - lo)) / (hi - lo);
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
      {
        x: x(t),
        y: H - 6,
        "text-anchor": "middle",
        "font-weight": t === 0 ? 650 : 400,
      },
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
    lab.style.fill = css("--ink");
    lab.style.fontSize = "12px";
    // Shorten labels that would run off the left edge; the tooltip has them in full.
    let text = String(label(r));
    lab.textContent = text;
    while (text.length > 3 && lab.getComputedTextLength() > m.l - 14) {
      text = text.slice(0, -1);
      lab.textContent = text.trimEnd() + "…";
    }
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
        r: 6,
        fill: css("--ink"),
        stroke: css("--surface"),
        "stroke-width": 2,
      },
      svg,
    );
    const v = el("text", { x: W - m.r + 10, y: cy + 4 }, svg);
    v.innerHTML = `<tspan font-weight="600">${pct(r.med)}</tspan><tspan dx="6" fill="${css("--ink3")}">n=${r.n}</tspan>`;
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
  return `Best: <b>${esc(best.b)}</b> (${pct(best.med)}). Worst: <b>${esc(worst.b)}</b> (${pct(worst.med)}). Gap ${gap} points${sep ? ", and the intervals don't overlap." : "; the intervals overlap."}`;
}
function drawSplits() {
  const host = $("#splits");
  host.innerHTML = "";
  for (const sp of D.splits) {
    const c = document.createElement("section");
    c.className = "card";
    c.innerHTML = `<h2>${esc(sp.title)}</h2><p class="sub">${esc(sp.sub)}</p><div class="chart"></div><p class="take">${takeaway(sp)}</p>`;
    host.appendChild(c);
    dotPlot(c.querySelector(".chart")!, sp.rows, {
      metric: sp.id === "mom" ? "month 1 to 6 change" : "six-month change",
    });
  }
  // distribution as the last tile
  const c = document.createElement("section");
  c.className = "card";
  c.innerHTML = `<h2>Distribution of six-month changes</h2><p class="sub key">${used.length} IPOs in 10-point bins<i style="background:var(--neg)"></i>fell<i style="background:var(--pos)"></i>rose</p><div class="chart"></div><p class="take">Mean ${pct(used.reduce((a, r) => a + r.r6, 0) / used.length)} vs median ${pct(median(used.map((r) => r.r6)))}: a few big winners pull the mean up.</p>`;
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
    m = { t: 10, r: 8, b: 30, l: 46 };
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
  el(
    "text",
    {
      x: 0,
      y: 0,
      transform: `translate(11 ${m.t + (H - m.t - m.b) / 2}) rotate(-90)`,
      "text-anchor": "middle",
      class: "axis-title",
    },
    svg,
  ).textContent = "IPOs";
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
const after = (span: string) =>
  `Change from the listing-day close to the close ${span} after listing`;
// [field, heading, type, explanation shown on hover]
const cols: [keyof Row, string, string, string][] = [
  ["t", "Ticker", "s", ""],
  ["c", "Company", "s", ""],
  ["sec", "GICS sector", "s", "Expand a sector to see its four GICS levels"],
  ["d", "IPO date", "s", "First day of trading"],
  ["of", "Offer", "n", "Final IPO offer price, US$"],
  [
    "d1",
    "Open→close",
    "p",
    "Listing day: change from the first trade to the close",
  ],
  ["r1", "1M", "p", after("one month")],
  ["r3", "3M", "p", after("three months")],
  ["r6", "6M", "p", after("six months")],
  ["r12", "1Y", "p", after("one year")],
  ["r36", "3Y", "p", after("three years")],
  ["si", "Since IPO", "p", `Change from the listing-day close to ${D.cutoff}`],
];
let sortKey: keyof Row = unsuccessful ? "r6" : "d",
  sortDir = unsuccessful ? 1 : -1;
$("#tbl thead").innerHTML =
  "<tr>" +
  cols
    .map(
      ([k, l, t, help]) =>
        `<th data-k="${k}" class="${t === "s" && k !== "d" ? "l" : ""}" scope="col" tabindex="0"${help ? ` title="${esc(help)}"` : ""}>${l}</th>`,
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
$("#tbl thead").addEventListener("keydown", (e) => {
  const th = (e.target as Element).closest<HTMLElement>("th");
  if (!th || (e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault();
  th.click();
});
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
const filterMenus = () => [
  ...document.querySelectorAll<HTMLSelectElement>(".filters select"),
];
/** Shows how many hidden filters are set, and offers to clear them all. */
function filterStatus() {
  const hidden = filterMenus().filter(
    (s) => s.value && s.closest(".more-filters"),
  ).length;
  $("#moreCount").textContent = hidden ? `· ${hidden} active` : "";
  $("#clearFilters").hidden =
    !$("#q").value.trim() && !filterMenus().some((s) => s.value);
}
$("#clearFilters").addEventListener("click", () => {
  $("#q").value = "";
  for (const s of filterMenus()) s.value = "";
  // The GICS menus narrow each other's choices, so let them rebuild.
  filterMenus()
    .find((s) => s.getAttribute("aria-label") === "GICS sector")
    ?.dispatchEvent(new Event("change"));
  render();
  $("#q").focus();
});
function cellHTML(r: Row, k: keyof Row, t: string) {
  if (k === "sec") return sectorCell(r);
  const v = r[k];
  if (t === "p")
    return typeof v !== "number"
      ? `<td class="na" title="Not available">–</td>`
      : `<td class="${v < 0 ? "neg" : v > 0 ? "pos" : ""}">${pct(v)}</td>`;
  if (t === "n")
    return typeof v !== "number"
      ? `<td class="na" title="Not available">–</td>`
      : `<td>$${v.toFixed(2)}</td>`;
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
  // Rows with a price path can be plotted. One of them is in the tab order and
  // the arrow keys move between them (see the keydown handler below).
  $("#tbl tbody").innerHTML = list
    .map(
      (r) =>
        `<tr data-t="${esc(r.t)}" class="${r.t === selected ? "sel" : ""}${r.p ? "" : " nopath"}" ${r.p ? 'tabindex="-1"' : 'title="No price history to plot"'}>` +
        cols.map(([k, , t]) => cellHTML(r, k, t)).join("") +
        "</tr>",
    )
    .join("");
  (
    document.querySelector<HTMLElement>("#tbl tbody tr.sel[tabindex]") ??
    document.querySelector<HTMLElement>("#tbl tbody tr[tabindex]")
  )?.setAttribute("tabindex", "0");
  $("#count").textContent =
    list.length === rows.length
      ? `${fmtN(list.length)} IPOs`
      : `${fmtN(list.length)} of ${fmtN(rows.length)} IPOs`;
  $("#empty").hidden = list.length > 0;
  filterStatus();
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
    $("#pathLegend").scrollIntoView({ behavior: "smooth", block: "center" });
  }
});
$("#tbl tbody").addEventListener("keydown", (e) => {
  const tr = e.target as HTMLElement;
  if (tr.tagName !== "TR") return; // keys inside the sector details
  const all = [
    ...document.querySelectorAll<HTMLElement>("#tbl tbody tr[tabindex]"),
  ];
  let i = all.indexOf(tr);
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    tr.click();
    return;
  }
  if (e.key === "ArrowDown") i++;
  else if (e.key === "ArrowUp") i--;
  else if (e.key === "Home") i = 0;
  else if (e.key === "End") i = all.length - 1;
  else return;
  e.preventDefault();
  const next = all[Math.max(0, Math.min(all.length - 1, i))];
  tr.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});

const isDark = () => {
  const root = document.documentElement;
  return root.dataset.theme
    ? root.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
};
// The button names the mode it switches to.
const themeLabel = () =>
  ($("#theme").textContent = isDark() ? "Light mode" : "Dark mode");
themeLabel();
$("#theme").addEventListener("click", () => {
  document.documentElement.dataset.theme = isDark() ? "light" : "dark";
  themeLabel();
  drawAll();
});
$("#emptyClear").addEventListener("click", () => $("#clearFilters").click());
function drawAll() {
  drawPath();
  if (unsuccessful) return;
  drawHit();
  dotPlot($("#hz"), D.horizons, {
    metric: "change",
    // Level with the chart beside it while the two sit side by side.
    minHeight: matchMedia("(min-width: 901px)").matches ? 260 : 0,
  });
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
  rz = window.setTimeout(drawAll, 120);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawAll);
