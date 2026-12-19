import {
  archive,
  esc,
  fmt,
  pc,
  stats,
  grid,
  storage,
  store,
  value,
} from "./studies";
import {
  feedStatus,
  clustered,
  filterAction,
  label,
  move,
  parseFeed,
  columns,
  identity,
  type Imported,
  type Action,
  type Book,
  type Num,
  type Revision,
} from "./analyst-model";

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const modes = [
  "Risk watch",
  "All actions",
  "Downgrades",
  "Target cuts",
  "Multiple brokers",
  "Upgrades",
  "Target raises",
  "Initiations",
  "EPS revisions",
];
const markets = ["ASX", "NYSE", "NASDAQ"];
const options = (a: string[]) =>
  a.map((x) => `<option>${esc(x)}</option>`).join("");
const price = (x: Num) => (x == null ? "–" : x.toFixed(2));
const precision = (x: Num) => (x == null ? "–" : String(Number(x.toFixed(4))));
const change = (x: Num) =>
  `<span class="${!x ? "" : x < 0 ? "fall" : "rise"}">${pc(x)}</span>`;
const when = (s: string, days: number) =>
  new Date(Date.parse(s) - days * 86400000).toISOString().slice(0, 10);
type Draft = {
  email: string;
  scope: string;
  rule: string;
  cut: number;
  market: string;
};
function download(rows: unknown[][]) {
  const text = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (typeof v === "string" && /^[=+@-]/.test(v) ? "'" : "") +
            String(v ?? "").replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = "analyst-changes.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function init() {
  const data = await archive<Book>("analysts"),
    { events, estimates, names, checked, sources } = data;
  const bundled = sources.length;
  const imports = storage<Imported[]>("analyst-imports", []);
  const articles = new Set(
    events.filter((a) => a[1].startsWith("ASX:")).map((a) => a[8]),
  ).size;
  const merged = new Map(events.map((a) => [identity(a), a]));
  for (const { action, url } of imports) {
    if (!Object.hasOwn(names, action[1]) || !url.startsWith("https://"))
      continue;
    const index = sources.push(url) - 1;
    merged.set(identity(action), [...action.slice(0, 8), index] as Action);
  }
  events.length = 0;
  for (const action of merged.values()) events.push(action);
  events.sort((a, b) => b[0].localeCompare(a[0]));
  const clusters = clustered(events);
  const watch = new Set(
    storage<string[]>("analyst-watch", ["ASX:REH", "ASX:CSL"]),
  );
  const draft = storage<Draft>("analyst-email", {
    email: "",
    scope: "Watchlist",
    rule: "Risk watch",
    cut: 10,
    market: "All exchanges",
  });
  const last = events[0][0];
  const firms = [...new Set(events.map((a) => a[2]))].sort();
  const coverage = markets.map((m) => {
    const keys = Object.keys(names).filter((k) => k.startsWith(m + ":"));
    const actions = events.filter((a) => a[1].startsWith(m + ":"));
    return [
      m,
      fmt(keys.length),
      m === "ASX"
        ? "Selected reports"
        : fmt(keys.filter((k) => checked[k]).length),
      fmt(new Set(actions.map((a) => a[1])).size),
      fmt(actions.length),
      actions[0]?.[0] ?? "–",
      fmt(
        new Set(
          estimates.filter((e) => e[1].startsWith(m + ":")).map((e) => e[1]),
        ).size,
      ),
    ];
  });
  $("stamp").textContent =
    "ASX · NYSE · Nasdaq  /  Latest broker report " + last;
  $("settings").innerHTML =
    `<p class="sub">Track rating downgrades and target cuts across the three exchanges. This snapshot has partial coverage. Check each report before relying on a change.</p>
 <p class="sub" id="feedStatus">${esc(feedStatus(data.health))}</p>
 <details class="sources"><summary>Coverage and sources · ${fmt(events.length)} broker actions</summary>
 ${grid(["Market", "Listed stocks", "US feeds checked", "With actions", "Actions", "Latest action", "With EPS revisions"], coverage)}
 <p>ASX actions come from ${articles} published sources including Market Index Evening Wrap reports. US actions come from Yahoo Finance in rotating batches. Only a subset of stocks is checked each day. Dates are report dates. Dashes mean unavailable. Unadjusted targets can be affected by splits. EPS estimates come from a separate EODHD snapshot. Missing reports do not imply unchanged ratings.</p></details>
 <details class="sources"><summary>Import broker CSV · ${imports.length} local reports</summary>
 <p>Use exchange-qualified symbols such as ASX:CSL and ISO dates. Actions are down, up, main, reit, init, resume or drop. Include an HTTPS source link. Imports stay on this browser and replace duplicate reports with the same date, listing, broker and action.</p>
 <div class="filters"><button id="template">CSV template</button><input id="feed" type="file" accept=".csv" aria-label="Broker CSV"><button id="removeImports">Clear local reports</button><span id="importNote" role="status"></span></div></details>
 <section class="card tools" id="monitor"><div class="head"><h2>Watchlist</h2><button id="draft">Email alerts · WIP</button></div>
 <div class="filters"><div id="chips"></div><input aria-label="Add stock" id="addKey" list="listings" placeholder="Ticker or company"><datalist id="listings"></datalist><button id="add">+ Watch</button><button id="watchOnly" aria-pressed="false">Watchlist only</button><span id="message" role="status"></span></div>
 <div id="emailPanel" hidden><p><strong>Email alerts are a work in progress.</strong> This preview stays in this browser. Nothing is sent or scheduled.</p>
 <div class="filters"><label>Email<input id="email" type="email" placeholder="you@example.com"></label><label>Listings<select id="scope">${options(["Watchlist", "All covered stocks"])}</select></label>
 <label>Exchange<select id="mailMarket">${options(["All exchanges", ...markets])}</select></label>
 <label>Trigger<select id="trigger">${options(["Risk watch", "Downgrades", "Target cuts", "Multiple brokers"])}</select></label>
 <label>Target cut ≥ %<input id="mailCut" type="number" min="0" max="100" step="any"></label><button id="save">Save draft</button><button id="clear">Delete draft</button></div>
 <div id="saved" role="status"></div><pre id="preview"></pre></div></section>
 <div id="modes">${modes.map((m) => `<button data-mode="${m}">${m}</button>`).join("")}</div>
 <div class="filters"><label>Search<input type="search" id="q" placeholder="Ticker, company or broker"></label>
 <label>Market<select id="market">${options(["All exchanges", ...markets])}</select></label>
 <label id="firmField">Broker<select id="firm">${options(["All brokers", ...firms])}</select></label>
 <label>From<input id="from" type="date"></label><label>Through<input id="through" type="date"></label>
 <label id="cutField">Target cut ≥ %<input type="number" step="any" min="0" max="100" id="cut"></label>
 <label id="lookField">EPS window<select id="look">${options(["30 days", "7 days", "60 days", "90 days"])}</select></label>
 <label>Order<select id="order">${options(["Newest", "Largest cut", "Largest increase"])}</select></label><a href="analysts.html">Reset</a></div>`;
  $("lab").innerHTML =
    '<div id="totals"></div><section class="card"><div class="head"><h2 id="heading"></h2><button id="csv">Export CSV</button></div><p class="sub" id="definition"></p><div id="rows"></div><div class="filters"><button id="prev">Previous</button><span id="range"></span><button id="next">Next</button></div></section>';
  $("template").onclick = () => download([columns]);
  $("removeImports").onclick = () => {
    localStorage.removeItem("ipo:analyst-imports");
    location.reload();
  };
  $("feed").onchange = async () => {
    const file = $("feed").files?.[0];
    if (!file) return;
    try {
      const updates = parseFeed(await file.text(), names);
      const all = new Map(
        [...imports, ...updates].map((x) => [identity(x.action), x]),
      );
      store("analyst-imports", [...all.values()]);
      location.href = "analysts.html?mode=All+actions";
    } catch (err) {
      $("importNote").textContent = String(err);
    }
  };
  let mode = modes.includes(value("mode")) ? value("mode") : modes[0],
    only = value("watch") === "1",
    page = 0;
  const fields = [
    "q",
    "market",
    "firm",
    "from",
    "through",
    "cut",
    "look",
    "order",
  ];
  const defaults: Record<string, string> = {
    cut: "10",
    from: when(last, 89),
    through: last,
  };
  for (const id of fields) {
    const el = $(id);
    if (new URLSearchParams(location.search).has(id)) el.value = value(id);
    else if (defaults[id]) el.value = defaults[id];
    if (el instanceof HTMLSelectElement && el.selectedIndex < 0)
      el.selectedIndex = 0;
  }
  const cut = (id: string) =>
    Math.max(0, Math.min(100, $(id).value === "" ? 10 : Number($(id).value)));
  const company = (key: string) =>
    `<button class="ticker" data-key="${esc(key)}">${esc(key)}</button><small>${esc(names[key]?.[0] ?? "")}</small>`;
  const match = (key: string, day: string, broker: string, query: string) => {
    return (
      (!only || watch.has(key)) &&
      (!$("from").value || day >= $("from").value) &&
      (!$("through").value || day <= $("through").value) &&
      ($("market").value === "All exchanges" ||
        key.startsWith($("market").value + ":")) &&
      (!query ||
        (Object.hasOwn(names, query.toUpperCase())
          ? key === query.toUpperCase()
          : [key, names[key]?.[0], broker].some((x) =>
              x?.toLowerCase().includes(query),
            )))
    );
  };
  const watchBtn = (key: string) =>
    `<button data-pin="${esc(key)}" aria-label="Watch ${esc(key)}" aria-pressed="${watch.has(key)}">${watch.has(key) ? "★" : "☆"}</button>`;
  const source = (a: Action) =>
    `<a target="_blank" rel="noopener noreferrer" href="${esc(sources[a[8]])}">${a[8] >= bundled ? "Local source" : a[1].startsWith("ASX:") ? "Report" : "Yahoo"} ↗</a>`;
  function brokerRow(a: Action) {
    const [date, key, firm, old, rating, , before, after] = a;
    const count = clusters.get(a) ?? 0;
    return [
      watchBtn(key),
      date,
      company(key),
      esc(firm),
      `<strong class="${a[5] === "down" ? "fall" : a[5] === "up" ? "rise" : ""}">${label(a)}</strong>`,
      esc(old ?? "–"),
      esc(rating ?? "–"),
      price(before),
      price(after),
      change(move(before, after)),
      count >= 2 ? `<b class="fall">${count}</b>` : fmt(count || null),
      source(a),
    ];
  }
  function epsPrior(a: Revision) {
    const offset: Record<string, 5 | 6 | 7 | 8> = {
      "7 days": 5,
      "30 days": 6,
      "60 days": 7,
      "90 days": 8,
    };
    return a[offset[$("look").value]];
  }
  const epsRow = (a: Revision) => [
    watchBtn(a[1]),
    a[0],
    company(a[1]),
    a[2],
    a[3]?.endsWith("q") ? "Quarter" : "Year",
    precision(epsPrior(a)),
    precision(a[4]),
    change(move(epsPrior(a), a[4])),
    fmt(a[9]),
    fmt(a[10]),
    fmt(a[11]),
  ];
  const audit = (key: string) =>
    events.some((a) => a[1] === key)
      ? ""
      : checked[key]
        ? " · No reported changes"
        : " · No broker feed";
  function render() {
    const isEPS = mode === "EPS revisions";
    $("firmField").hidden = isEPS;
    $("lookField").hidden = !isEPS;
    $("cutField").hidden = !["Risk watch", "Target cuts"].includes(mode);
    $("watchOnly").setAttribute("aria-pressed", String(only));
    $("chips").innerHTML = [...watch]
      .map(
        (k) =>
          `<span><button data-key="${esc(k)}">${esc(k)}${audit(k)}</button><button data-pin="${esc(k)}" aria-label="Remove ${esc(k)}">×</button></span>`,
      )
      .join("");
    document
      .querySelectorAll<HTMLButtonElement>("[data-mode]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.mode === mode)),
      );
    const query = $("q").value.trim().toLowerCase(),
      threshold = cut("cut");
    const actions = isEPS
      ? []
      : events.filter(
          (a) =>
            match(a[1], a[0], a[2], query) &&
            ($("firm").value === "All brokers" || a[2] === $("firm").value) &&
            filterAction(a, mode, threshold, clusters.get(a) ?? 0),
        );
    const eps = isEPS
      ? estimates.filter(
          (a) =>
            match(a[1], a[0], "", query) &&
            a[4] != null &&
            epsPrior(a) != null &&
            epsPrior(a) !== a[4],
        )
      : [];
    const delta = (a: Revision | Action) =>
      a.length === 9 ? move(a[6], a[7]) : move(epsPrior(a), a[4]);
    const rows = isEPS ? eps : actions;
    if ($("order").value !== "Newest")
      rows.sort((a, b) => {
        const x = delta(a),
          y = delta(b);
        if (x == null || y == null)
          return Number(x == null) - Number(y == null);
        return ($("order").value === "Largest cut" ? 1 : -1) * (x - y);
      });
    const start = page * 50;
    $("totals").innerHTML = stats({
      Listings: fmt(new Set(rows.map((a) => a[1])).size),
      Observations: fmt(rows.length),
      ...(isEPS
        ? {
            "EPS cuts": eps.filter((a) => a[4]! < epsPrior(a)!).length,
            "EPS raises": eps.filter((a) => a[4]! > epsPrior(a)!).length,
          }
        : {
            "Rating downgrades": actions.filter((a) => a[5] === "down").length,
            "Target cuts": actions.filter((a) => (delta(a) ?? 0) < 0).length,
            "Multiple brokers": new Set(
              actions
                .filter((a) => (clusters.get(a) ?? 0) >= 2)
                .map((a) => a[1]),
            ).size,
          }),
    });
    $("heading").textContent = mode;
    $("definition").textContent = isEPS
      ? "Historical consensus EPS snapshots by fiscal period. Dates filter collection days. Changes compare the selected window with the estimate in that snapshot, divided by the absolute prior value. These are not individual rating changes."
      : (mode === "Risk watch"
          ? "Includes any rating downgrade, a target cut of at least " +
            threshold +
            "%, or cuts from multiple brokers. "
          : "") +
        "The 7d column counts distinct brokers reporting a downgrade or target cut for that listing over seven calendar days through the report, across all filters. Targets in AUD for ASX and USD for US listings.";
    $("rows").innerHTML = isEPS
      ? grid(
          [
            "",
            "Collected",
            "Listing",
            "Period end",
            "Type",
            "Prior EPS",
            "EPS",
            "Change",
            "Down 30d",
            "Up 30d",
            "Analysts",
          ],
          eps.slice(start, start + 50).map(epsRow),
        )
      : grid(
          [
            "",
            "Reported",
            "Listing",
            "Broker",
            "Action",
            "Prior rating",
            "Rating",
            "Prior target",
            "Target",
            "Change",
            "7d",
            "Source",
          ],
          actions.slice(start, start + 50).map(brokerRow),
        );
    $("range").textContent =
      `${rows.length ? start + 1 : 0}–${Math.min(start + 50, rows.length)} of ${fmt(rows.length)}`;
    $("prev").disabled = !page;
    $("next").disabled = start + 50 >= rows.length;
    $("csv").disabled = !rows.length;
    $("csv").onclick = () =>
      download(
        isEPS
          ? [
              [
                "Collected",
                "Listing",
                "Company",
                "Period end",
                "Type",
                "Prior EPS " + $("look").value,
                "EPS",
                "Change fraction",
                "Down 30d",
                "Up 30d",
                "Analysts",
              ],
              ...eps.map((a) => [
                a[0],
                a[1],
                names[a[1]][0],
                a[2],
                a[3],
                epsPrior(a),
                a[4],
                delta(a),
                a[9],
                a[10],
                a[11],
              ]),
            ]
          : [
              [
                "Date",
                "Listing",
                "Company",
                "Broker",
                "Action",
                "Prior rating",
                "Rating",
                "Currency",
                "Prior target",
                "Target",
                "Change fraction",
                "Negative brokers 7d",
                "Source",
              ],
              ...actions.map((a) => [
                a[0],
                a[1],
                names[a[1]][0],
                a[2],
                label(a),
                a[3],
                a[4],
                a[1].startsWith("ASX:") ? "AUD" : "USD",
                a[6],
                a[7],
                delta(a),
                clusters.get(a),
                sources[a[8]],
              ]),
            ],
      );
    const params = new URLSearchParams({ mode });
    for (const id of fields)
      if (
        $(id).value !== defaults[id] &&
        ($(id).value || ["from", "through"].includes(id))
      )
        params.set(id, $(id).value);
    if (only) params.set("watch", "1");
    history.replaceState(null, "", "?" + params);
  }
  function preview() {
    const selected = events.filter(
      (a) =>
        ($("scope").value !== "Watchlist" || watch.has(a[1])) &&
        ($("mailMarket").value === "All exchanges" ||
          a[1].startsWith($("mailMarket").value + ":")) &&
        filterAction(
          a,
          $("trigger").value,
          cut("mailCut"),
          clusters.get(a) ?? 0,
        ),
    );
    const day = selected[0]?.[0];
    const hits = selected.filter((a) => a[0] === day);
    $("preview").textContent = day
      ? "Example daily digest · Latest matching day " +
        day +
        " · " +
        hits.length +
        " reports\n\n" +
        hits
          .slice(0, 12)
          .map((a) =>
            [
              a[1],
              a[2],
              label(a),
              a[3] && a[4] ? a[3] + " → " + a[4] : a[4],
              pc(move(a[6], a[7])),
            ]
              .filter((x) => x && x !== "–")
              .join(" · "),
          )
          .join("\n") +
        (hits.length > 12 ? "\n… and " + (hits.length - 12) + " more" : "")
      : "No matching broker reports in this snapshot.";
  }
  function fill(d: Draft) {
    $("email").value = d.email;
    $("scope").value = d.scope;
    $("trigger").value = d.rule;
    $("mailCut").value = String(d.cut);
    $("mailMarket").value = d.market;
    preview();
  }
  fill(draft);
  $("draft").onclick = () => {
    $("emailPanel").hidden = !$("emailPanel").hidden;
  };
  $("emailPanel").oninput = () => {
    $("saved").textContent = "";
    preview();
  };
  $("save").onclick = () => {
    if (!$("email").reportValidity() || !$("mailCut").reportValidity()) return;
    store("analyst-email", {
      email: $("email").value.trim(),
      scope: $("scope").value,
      rule: $("trigger").value,
      cut: cut("mailCut"),
      market: $("mailMarket").value,
    });
    $("saved").textContent = "Draft saved locally. Delivery is off.";
  };
  $("clear").onclick = () => {
    localStorage.removeItem("ipo:analyst-email");
    fill({
      email: "",
      scope: "Watchlist",
      rule: "Risk watch",
      cut: 10,
      market: "All exchanges",
    });
    $("saved").textContent = "Draft deleted.";
  };
  function reset() {
    page = 0;
    render();
  }
  function toggle(key: string) {
    if (watch.has(key)) watch.delete(key);
    else watch.add(key);
    store("analyst-watch", [...watch]);
    preview();
    reset();
  }
  const keys = Object.keys(names);
  const matches = (q: string) =>
    keys.filter(
      (k) =>
        k.toLowerCase().includes(q) || names[k][0].toLowerCase().includes(q),
    );
  $("addKey").oninput = () => {
    const q = $("addKey").value.trim().toLowerCase();
    $("listings").innerHTML = matches(q)
      .sort(
        (a, b) =>
          Number(b.split(":")[1].toLowerCase() === q) -
          Number(a.split(":")[1].toLowerCase() === q),
      )
      .slice(0, 25)
      .map((k) => `<option value="${esc(k)}">${esc(names[k][0])}</option>`)
      .join("");
    $("message").textContent = "";
  };
  $("addKey").onkeydown = (e) => {
    if (e.key === "Enter") $("add").click();
  };
  $("add").onclick = () => {
    const q = $("addKey").value.trim().toUpperCase();
    const exact = keys.filter(
      (k) =>
        k === q || k.split(":")[1] === q || names[k][0].toUpperCase() === q,
    );
    if (exact.length !== 1) {
      $("message").textContent = "Choose a listing with its exchange.";
      return;
    }
    if (!watch.has(exact[0])) toggle(exact[0]);
    $("addKey").value = "";
    $("message").textContent = "Watching " + exact[0] + audit(exact[0]);
  };
  document.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    const { key, pin, mode: choice } = b.dataset;
    if (choice) {
      mode = choice;
      reset();
    }
    if (pin) toggle(pin);
    if (key) {
      only = false;
      $("q").value = key;
      $("market").value = "All exchanges";
      $("firm").value = "All brokers";
      $("from").value = "";
      $("through").value = last;
      mode = "All actions";
      reset();
    }
  });
  $("theme").onclick = () =>
    (document.documentElement.dataset.theme =
      getComputedStyle(document.documentElement).colorScheme === "dark"
        ? "light"
        : "dark");
  $("watchOnly").onclick = () => {
    only = !only;
    reset();
  };
  for (const key of fields) $(key).oninput = reset;
  $("prev").onclick = () => {
    page--;
    render();
  };
  $("next").onclick = () => {
    page++;
    render();
  };
  render();
}
init().catch((e) => {
  console.error(e);
  $("lab").textContent = "Analyst archive unavailable. Reload to retry.";
});
