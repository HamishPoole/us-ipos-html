import {
  esc,
  section,
  grid,
  select,
  field,
  setting,
  value,
  link,
  archive,
  storage,
  store,
  change,
  sectors,
  numeric,
  features,
  type Prices,
  type Context,
  type Item,
} from "./studies";
import { included } from "./cohort";
import { enrich, type Dataset, type IPO } from "./research-model";
import { json } from "./archive";
import tracker from "../data/tracker.json?url";
import research from "../data/research.json?url";
import { strategy, brush } from "./strategy";
import { company } from "./company";
import { backtest } from "./backtest";
const $ = (id: string) => document.getElementById(id)!;
const page = location.pathname.split("/").pop()!.split(".")[0];
const views: Record<string, string[]> = {
  company: [
    "Profile",
    "Prospectus",
    "Financial quality",
    "Filing history",
    "Insiders",
    "Share supply",
    "Ownership audit",
    "IPO calendar",
    "Workspace",
  ],
  strategy: [
    "Entry & exit",
    "Distribution",
    "Price paths",
    "Market context",
    "IPO index",
    "Industry & banks",
    "Validation",
    "Regression",
    "Factor interactions",
    "Cohort comparison",
    "Workspace",
  ],
  backtesting: [
    "Simulation",
    "Risk & attribution",
    "Positions",
    "Paper portfolios",
    "Workspace",
  ],
};
const download = (obj: unknown) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  a.download = "ipo-" + page + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
type Journal = {
  date: string;
  hypothesis: string;
  review: string;
  url: string;
};
type Snapshot = { date: string; data: Record<string, string> };
type Watch = {
  tickers: string[];
  notes: string;
  floor: number;
  last: Record<string, string>;
  prices?: Record<string, number | undefined>;
};
function workspace(ctx: Context) {
  const { rows, asof } = ctx;
  const saved = storage<Record<string, string>>("screens", {});
  const notes = storage<Journal[]>("journal", []);
  const snap = storage<Snapshot | null>("snapshot", null);
  const fingerprint = (r: Item) =>
    [r.bars.at(-1)?.[2], r.ret, r.row.sec, r.e.sales, r.e.sold, r.e.final].join(
      " / ",
    );
  const now = Object.fromEntries(rows.map((r) => [r.t, fingerprint(r)]));
  const diff = snap
    ? [...new Set([...Object.keys(snap.data), ...Object.keys(now)])].filter(
        (t) => snap.data[t] !== now[t],
      )
    : [];
  return (
    section(
      "Saved screens",
      grid(
        ["Name", "Screen"],
        Object.entries(saved).map(([k, url]) => [
          esc(k),
          `<a href="${esc(url)}">Open</a>`,
        ]),
      ),
    ) +
    section(
      "Research journal",
      `<div class="filters"><input id="hypothesis" placeholder="Hypothesis and expected result"><label>Review <input id="review" type="date"></label><button id="record">Record</button></div>` +
        grid(
          ["Recorded", "Hypothesis", "Review", "Screen"],
          notes.map((n) => [
            n.date,
            esc(n.hypothesis),
            esc(n.review),
            `<a href="${esc(n.url)}">Revisit</a>`,
          ]),
        ),
    ) +
    section(
      "Snapshot comparison",
      `<button id="snapshot">Save current baseline</button>` +
        (snap
          ? grid(
              ["IPO", snap.date, asof],
              diff.map((t) => [
                link(t),
                esc(snap.data[t] ?? "Added"),
                esc(now[t] ?? "Removed"),
              ]),
            )
          : ""),
      "Compares the selected cohort’s last close, return, sector, revenue, shares sold and accession with the saved baseline.",
    ) +
    section(
      "Watchlists",
      `<div class="filters"><input id="listName" placeholder="List name"><input id="tickers" placeholder="RIVN, BROS"><input id="notes" placeholder="Research notes"><label>Alert below ($)<input type="number" min="0" id="floor"></label><button id="watch">Save list</button></div>` +
        Object.entries(storage<Record<string, Watch>>("lists", {}))
          .map(
            ([name, l]) =>
              `<p><b>${esc(name)}</b> · ${esc(l.notes)} · ${l.tickers.map(link).join(" ")}</p>`,
          )
          .join(""),
      "Leave tickers blank to save the selected cohort. Alerts run when a research page opens. Browser storage is local to this site.",
    )
  );
}
async function init() {
  const [raw, source, prices] = await Promise.all([
    json<{ rows: IPO[] }>(tracker),
    json<Dataset>(research),
    archive<Prices>("prices"),
  ]);
  const { dates, bars, market } = prices;
  if (source.cutoff !== dates.at(-1))
    throw Error("Price and research dates differ");
  const asof =
    /^\d{4}-\d\d-\d\d$/.test(value("asof")) && value("asof") < source.cutoff
      ? value("asof")
      : source.cutoff;
  const last = dates.filter((d) => d <= asof).length - 1;
  const entry = Math.floor(setting("entry", 0, 1000)),
    hold = Math.max(1, Math.floor(setting("hold", 126, 1260)));
  const minimum = Math.max(2, Math.floor(setting("minimum", 10, 834)));
  const all: Item[] = raw.rows
    .filter((r) => r.d <= asof)
    .map((row) => {
      const start = dates.indexOf(row.d),
        t = row.t;
      const data = (bars[t] ?? []).filter((b) => b[0] <= last);
      const map = new Map(data.map((b) => [b[0], b]));
      const bench =
        market[
          value("benchmark") === "Sector ETF"
            ? sectors[row.gics.slice(0, 2)]
            : value("benchmark") || "SP500"
        ] ?? [];
      const end = start + entry + hold;
      const ret = change(map.get(start + entry)?.[2], map.get(end)?.[2]);
      const bm = change(bench[start + entry], bench[end]);
      const evidence = source.rows[t + "@" + row.d];
      const item = enrich(row, evidence, source.monthly);
      const path = Array.from(
        { length: Math.max(0, Math.min(last - start + 1, entry + hold + 1)) },
        (_, i) => map.get(start + i)?.[2],
      );
      return {
        ...item,
        t,
        bars: data,
        map,
        start,
        entry,
        end,
        bench,
        ret,
        excess: numeric(ret) && numeric(bm) ? ret - bm : null,
        path,
      };
    });
  const lists = storage<Record<string, Watch>>("lists", {});
  const list = Object.hasOwn(lists, value("list"))
    ? lists[value("list")]
    : null;
  const members = new Set(value("members").split(","));
  const shared = (t: string) =>
    value("members") ? members.has(t) : included(t);
  const config = { all, asof, prices, entry, hold, last, minimum, rows: all };
  const factors = features(config);
  const chosen = Object.hasOwn(factors, value("rule")) ? value("rule") : "";
  const rows = all.filter(
    (r) =>
      shared(r.t) &&
      (!list || list.tickers.includes(r.t)) &&
      (!value("sector") ||
        value("sector") === "All sectors" ||
        r.row.sec === value("sector")) &&
      (!value("vintage") ||
        value("vintage") === "All years" ||
        String(r.row.y) === value("vintage")) &&
      (!value("universe") ||
        value("universe") === "All listings" ||
        r.eligible) &&
      (!factors[chosen] ||
        Number(factors[chosen](r) ?? NaN) >= Number(value("threshold"))),
  );
  const ctx = { ...config, rows };
  const view = views[page].includes(value("view"))
    ? value("view")
    : views[page][0];
  const names = rows.map((r) => r.t).sort();
  const target =
    rows.find((r) => r.t === value("t")) ??
    rows.find((r) => r.t === "RIVN") ??
    rows[0];
  $("stamp").textContent =
    `${asof} · ${rows.length} listing${rows.length === 1 ? "" : "s"} · ${rows.filter((r) => numeric(r.ret)).length} complete windows`;
  $("settings").innerHTML =
    `<form id="form"><div class="filters">${select("view", "Analysis", views[page])}${page === "company" && target ? select("t", "Issuer", names, target.t) : ""}${field("asof", "Replay through", asof, "date")}${select("benchmark", "Benchmark", ["SP500", "IWM", "Sector ETF"])}${field("entry", "Entry delay", 0)}${field("hold", "Hold sessions", 126)}<button>Apply</button></div>
 <details id="filters" ${value("sector") || value("rule") ? "open" : ""}><summary>Screen, save and compare</summary><div class="filters">
 ${select("sector", "Sector", ["All sectors", ...new Set(all.map((r) => r.row.sec))])}${select("vintage", "Listing", ["All years", ...new Set(all.map((r) => String(r.row.y)))])}${select("universe", "Universe", ["All listings", "Ritter screen"])}${select("list", "Watchlist", ["All IPOs", ...Object.keys(lists)])}${select("rule", "Factor", ["Any", ...Object.keys(factors)])}${field("threshold", "At least (ratio or units)", 0, "text")}${field("minimum", "Minimum sample", 10)}
 </div></details></form><div class="filters tools"><button id="sync">Use across tabs</button><button id="pin">Pin comparison</button><button id="save">Save screen</button><button id="share">Copy link</button><button id="export">Export</button><a href="${page}.html">Reset</a><span id="status"></span></div>
 <div id="alerts"></div>`;
  const form = $("form") as HTMLFormElement;
  form.onsubmit = (e) => {
    e.preventDefault();
    const params = new URLSearchParams(location.search);
    const data = new FormData(form);
    if (
      (data.get("t") !== target?.t && page === "company") ||
      data.get("view") !== view
    )
      for (const k of [...params.keys()])
        if (!data.has(k) && k !== "members") params.delete(k);
    data.forEach((v, k) => params.set(k, String(v)));
    location.search = params.toString();
  };
  form.onchange = (e) => {
    if (
      e.target instanceof HTMLSelectElement ||
      (e.target as HTMLInputElement).type === "date"
    )
      form.requestSubmit();
  };
  const go = (key: string, v: string) => {
    const u = new URL(location.href);
    u.searchParams.set(key, v);
    location.href = u.href;
  };
  const status = (s: string) => {
    $("status").textContent = s;
  };
  const canonical = new URL(location.href);
  if (page === "company" && target) canonical.searchParams.set("t", target.t);
  canonical.searchParams.set("asof", asof);
  if (list || storage("active", null) !== null) {
    canonical.searchParams.set(
      "members",
      rows.map((r) => r.t).join(",") || "-",
    );
    canonical.searchParams.delete("list");
  }
  if (view === "Cohort comparison" && !value("comparison"))
    canonical.searchParams.set(
      "comparison",
      storage<string[]>("pin", []).join(","),
    );
  const url = canonical.pathname + canonical.search;
  for (const a of document.querySelectorAll<HTMLAnchorElement>(".nav a")) {
    const next = new URL(a.href);
    if (!/\/(company|strategy|backtesting|data)\.html$/.test(next.pathname))
      continue;
    for (const k of [
      "asof",
      "entry",
      "hold",
      "sector",
      "vintage",
      "universe",
      "rule",
      "threshold",
      "benchmark",
      "minimum",
      "list",
      "members",
    ]) {
      if (next.pathname.endsWith("/data.html")) {
        if (k === "asof") next.searchParams.set("asof", asof);
        if (k === "members" && rows.length !== all.length)
          next.searchParams.set(
            "members",
            rows.map((x) => x.t).join(",") || "-",
          );
      } else if (value(k)) next.searchParams.set(k, value(k));
    }
    a.href = next.href;
  }
  const note = document.createElement("p");
  note.className = "sub";
  note.textContent =
    "Replay limits dated observations. Issuer identity, classifications and listing attributes use the current research snapshot. Prices exclude dividends. Blank cells indicate unavailable evidence." +
    (value("members")
      ? " This link contains a fixed selection. Using later fundamentals to select earlier trades introduces hindsight. Reset to remove it."
      : "");
  $("settings").append(note);
  const selected = rows.map((r) => r.t);
  $("sync").onclick = () => {
    store("active", selected);
    location.reload();
  };
  $("pin").onclick = () => {
    store("pin", selected);
    status("Pinned " + selected.length + " IPOs");
  };
  $("save").onclick = () => {
    const k = prompt("Screen name");
    if (k) {
      store("screens", {
        ...storage("screens", {}),
        [k]: location.pathname + location.search,
      });
      status("Saved");
    }
  };
  $("share").onclick = async () => {
    try {
      await navigator.clipboard.writeText(canonical.href);
      status("Link copied");
    } catch {
      prompt("Copy link", canonical.href);
    }
  };
  $("export").onclick = () =>
    download({
      asof,
      url,
      source: source.cutoff,
      units: "Price returns in decimals, delays in sessions",
      entry,
      hold,
      rows: rows.map((r) => ({
        ticker: r.t,
        issuer: r.row.c,
        date: r.row.d,
        sector: r.row.sec,
        ret: r.ret,
        excess: r.excess,
        ...Object.fromEntries(
          Object.entries(factors).map(([k, f]) => [k, f(r) ?? null]),
        ),
      })),
      tables: [...document.querySelectorAll("#lab table")].map((table) =>
        [...table.querySelectorAll("tr")].map((tr) =>
          [...tr.children].map((td) => td.textContent),
        ),
      ),
    });
  $("theme").onclick = () =>
    (document.documentElement.dataset.theme =
      getComputedStyle(document.documentElement).colorScheme === "dark"
        ? "light"
        : "dark");
  const observe = async () => {
    const filings =
      await archive<Record<string, { events: { day: string }[] }>>("filings");
    const hist = await json<{
      periods: { asof: string; rows: { t: string; demand: number | null }[] }[];
    }>("./ownership/history.gz", true);
    const recent = hist.periods.filter((p) => p.asof <= asof).at(-1);
    return Object.fromEntries(
      all.map((r) => [
        r.t,
        [
          filings[r.t]?.events.filter((e) => e.day <= asof).at(-1)?.day,
          recent?.rows.find((x) => x.t === r.t)?.demand,
        ].join(" / "),
      ]),
    );
  };
  if (asof === source.cutoff && Object.keys(lists).length)
    void observe().then((current) => {
      const alerts = Object.entries(lists).flatMap(([name, l]) =>
        l.tickers.flatMap((t) => {
          const close = all.find((r) => r.t === t)?.bars.at(-1)?.[2];
          const reason = [
            close && close < l.floor && (l.prices?.[t] ?? Infinity) >= l.floor
              ? "crossed below $" + l.floor
              : "",
            l.last[t] !== current[t] ? "filing or ownership changed" : "",
          ].filter(Boolean);
          return reason.length
            ? [esc(name) + " · " + link(t) + " · " + esc(reason.join(", "))]
            : [];
        }),
      );
      $("alerts").innerHTML = alerts.join("<br>");
    });
  $("lab").innerHTML =
    view === "Workspace"
      ? workspace(ctx)
      : page === "strategy"
        ? await strategy(ctx, view)
        : page === "backtesting"
          ? backtest(ctx, view)
          : await company(ctx, view, target);
  if (view === "Distribution") brush(ctx);
  if (view === "Workspace") {
    const read = (id: string) => ($(id) as HTMLInputElement).value.trim();
    $("record").onclick = () => {
      if (read("hypothesis")) {
        store("journal", [
          {
            date: new Date().toISOString().slice(0, 10),
            hypothesis: read("hypothesis"),
            review: read("review"),
            url,
          },
          ...storage<Journal[]>("journal", []),
        ]);
        location.reload();
      }
    };
    $("watch").onclick = async () => {
      const name = read("listName");
      if (name && !["All IPOs", "__proto__", "constructor"].includes(name)) {
        lists[name] = {
          tickers: read("tickers")
            ? read("tickers")
                .toUpperCase()
                .split(/[, ]+/)
                .filter((t) => all.some((r) => r.t === t))
            : selected,
          notes: read("notes"),
          floor: Number(read("floor")),
          last: await observe(),
          prices: Object.fromEntries(all.map((x) => [x.t, x.bars.at(-1)?.[2]])),
        };
        store("lists", lists);
        location.reload();
      }
    };
    $("snapshot").onclick = () => {
      store("snapshot", {
        date: asof,
        data: Object.fromEntries(
          rows.map((r) => [
            r.t,
            [
              r.bars.at(-1)?.[2],
              r.ret,
              r.row.sec,
              r.e.sales,
              r.e.sold,
              r.e.final,
            ].join(" / "),
          ]),
        ),
      });
      location.reload();
    };
  }
  for (const control of document.querySelectorAll<HTMLSelectElement>(
    "#lab select[name]",
  ))
    control.onchange = () => go(control.name, control.value);
  const inputs = [
    ...document.querySelectorAll<HTMLInputElement>("#lab input[name]"),
  ];
  if (inputs.length) {
    const apply = document.createElement("button");
    apply.className = "apply";
    apply.textContent = "Recalculate";
    for (const panel of new Set(inputs.map((i) => i.closest("section")!))) {
      const button = apply.cloneNode(true) as HTMLButtonElement;
      button.onclick = () => apply.click();
      panel.append(button);
    }
    apply.onclick = () => {
      const url = new URL(location.href);
      for (const i of inputs) {
        if (!i.reportValidity()) return;
        url.searchParams.set(i.name, i.value);
      }
      location.href = url.href;
    };
    for (const i of inputs)
      i.onkeydown = (e) => {
        if (e.key === "Enter") apply.click();
      };
  }
  for (const button of document.querySelectorAll<HTMLElement>("[data-basket]"))
    button.onclick = () => {
      const tickers = button.dataset.basket!.split(",");
      store("pin", tickers);
      $("selection").innerHTML = section(
        "Selected IPOs",
        tickers.map(link).join(" · "),
        "Pinned for cohort comparison.",
      );
      $("selection").scrollIntoView({ block: "nearest" });
    };
}
init().catch((e) => {
  console.error(e);
  $("lab").textContent = "Research data unavailable. " + e.message;
});
