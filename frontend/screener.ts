import { archive, esc, fmt, grid, stats, storage, store } from "./studies";
import {
  evaluate,
  graham,
  metrics,
  ops,
  rule,
  type Screen,
  type Stock,
  type Metric,
} from "./screen-model";
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const options = (
  values: string[],
  chosen = "",
  labels: Record<string, string> = {},
) =>
  values
    .map(
      (v) =>
        `<option value="${esc(v)}" ${v === chosen ? "selected" : ""}>${esc(Object.hasOwn(labels, v) ? labels[v] : v)}</option>`,
    )
    .join("");
const example = `SELECT market, ticker, ROUND(roe / NULLIF(pe, 0), 2) AS quality
FROM stocks
WHERE pe BETWEEN 1 AND 20 AND roe >= 12
ORDER BY quality DESC`;
const presets = [
  "Graham · 10 tests",
  "Value · 4 tests",
  "New screen",
  "SQL screen",
];
async function init() {
  const stocks = await archive<Stock[]>("screener");
  const sectors = [
    "All",
    ...Array.from(new Set(stocks.map((s) => s.sector))).sort(),
  ];
  const saved = new Map(storage<[string, Screen][]>("screens", []));
  let current = presets[0],
    screen = graham(),
    page = 0;
  el("stamp").textContent =
    "ASX · NYSE · Nasdaq / EODHD snapshots " +
    stocks
      .map((s) => s.day)
      .filter(Boolean)
      .sort()
      .filter((_, i, a) => !i || i === a.length - 1)
      .join(" – ");
  let universe = stocks,
    fields: string[] = [],
    running: Worker | undefined;
  const labels = (): Record<string, string> => ({
    ...metrics,
    ...Object.fromEntries(fields.map((n) => ["sql:" + n, n])),
  });
  const dirty = () => el("sql").value.trim() !== (screen.sql ?? "");
  function runSql() {
    const sql = el("sql").value.trim();
    const note = el("sqlStatus");
    running?.terminate();
    running = undefined;
    function accept(result: Stock[], names: string[]) {
      fields = names;
      universe = result;
      screen.sql = sql;
      note.textContent = sql
        ? fmt(result.length) +
          (result.length === 1
            ? " SQL row before visual filters · "
            : " SQL rows before visual filters · ") +
          (names.length
            ? "New fields " + names.join(", ")
            : "No calculated fields")
        : "Using all stocks";
      editor();
    }
    if (!sql) {
      accept(stocks, []);
      return;
    }
    const worker = new Worker(
      new URL("./screen-sql.worker.ts", import.meta.url),
      { type: "module" },
    );
    running = worker;
    note.textContent = "Running query…";
    el("save").disabled = el("export").disabled = true;
    const done = (message?: string) => {
      if (running !== worker) return;
      worker.terminate();
      running = undefined;
      if (message) {
        note.textContent = message;
        render();
      }
    };
    const timer = setTimeout(
      () => done("Query exceeded 12 seconds. Simplify it and run again."),
      12000,
    );
    worker.onerror = () => {
      clearTimeout(timer);
      done("SQL worker unavailable. Reload and try again.");
    };
    worker.onmessage = ({ data }) => {
      if (worker !== running) return;
      clearTimeout(timer);
      done(data.error);
      if (!data.error) accept(data.result, data.fields);
    };
    worker.postMessage({ stocks, sql });
  }
  const draw = () => {
    running?.terminate();
    running = undefined;
    fields = [];
    universe = screen.sql ? [] : stocks;
    el("settings").innerHTML = `<section class="card">
 <div class="filters"><label>Screen<select id="preset">${options([...presets, ...saved.keys()], current)}</select></label>
 <label>Save as<input id="name" maxlength="55" placeholder="My value screen" value="${saved.has(current) ? esc(current) : ""}"></label>
 <button class="apply" id="save">Save locally</button><button id="remove" ${saved.has(current) ? "" : "disabled"}>Delete</button><button id="reset">Reload screen</button><span id="note" role="status"></span></div>
 <div class="filters"><label>Exchange<select id="market">${options(["All", "ASX", "NASDAQ", "NYSE"], screen.market)}</select></label>
 <label>Sector<select id="sector">${options(sectors, screen.sector)}</select></label>
 <label>AAA yield % · example, editable<input id="aaa" type="number" min="0" step="any" value="${screen.aaa}"></label>
 <label>Minimum passes · 0 requires all<input id="minimum" type="number" min="0" value="${screen.minimum}"></label></div>
 <details class="sqlBox" ${screen.sql || current === presets[3] ? "open" : ""}><summary>Custom fields and SQL</summary>
 <p>Run one read-only SQLite query against <code>stocks</code> in this browser. Start with WHERE for a filter, or return market and ticker plus numeric expressions with unique AS names. Each stock may appear once. SQL runs before the rules below. Disable all rules for SQL alone.</p>
 <textarea id="sql" rows="5" aria-label="Screen SQL" spellcheck="false" placeholder="WHERE pe BETWEEN 1 AND 15 AND roe > 10">${esc(screen.sql ?? "")}</textarea>
 <div class="filters"><button id="runSql" class="apply">Run SQL</button><button id="example">Load example</button><button id="clearSql">Clear SQL</button><span role="status" id="sqlStatus"></span></div>
 <details><summary>Available fields and units</summary><p>market, ticker, name, sector, day (snapshot), balance (balance sheet), fy (annual EPS date), peak (highest five-year P/E)</p>
 <p>${Object.entries(metrics)
   .map(([k, v]) => "<code>" + k + "</code> " + esc(v))
   .join(
     " · ",
   )}</p><p>Percentages use 10 for 10%. Missing inputs are NULL. Use IS NOT NULL to require a value. Example filter <code>WHERE market IN ('ASX','NYSE') AND current >= 2</code></p></details></details>
 <div id="rules"></div>
 <div class="filters"><button id="add">+ Add rule</button><button id="toggle">Toggle all</button><span class="sub">Tick to include a rule. × AAA multiplies the yield above.</span></div>
 <details><summary>How the rules work and where data is missing</summary>
 <p>Graham starts with a 5% example AAA yield and a 40% ceiling on current P/E relative to the highest fiscal-year average P/E over five years. Earnings yield is 100 divided by positive trailing P/E. The dividend rule requires a positive yield and positive trailing diluted EPS.</p>
 <p>Price ratios use market cap and require matching reporting and trading currencies. Tangible book estimates shareholder equity less goodwill, intangibles and preferred equity. Undisclosed deductions are treated as zero. Net current asset value (NCAV) is current assets less total liabilities and preferred equity. Debt uses reported short- and long-term debt. Current ratio divides current assets by current liabilities.</p>
 <p>Growth divides annual EPS by positive EPS ten years earlier. Stability counts annual falls of at least 5% of the absolute prior EPS over ten consecutive changes. Five-year P/E uses average daily IBKR closes divided by positive annual EPS with at least 200 sessions per year. Both tests have limited coverage. Splits and restatements may affect comparisons.</p>
 <p>Sources include local EODHD fundamentals, SEC annual diluted EPS for US issuers and selected EODHD Australian EPS histories. Snapshot dates vary. This is a current screen, unsuitable for historical backtests. Dashes indicate missing inputs or nonpositive denominators and never earn a pass. Saved screens stay in this browser.</p></details></section>
 <div class="filters"><label>Search<input type="search" id="query" placeholder="Ticker or company"></label><label>Show<select id="view">${options(["Ranked universe", "Matches only", "Complete data", "Missing data"])}</select></label><button id="export">Download CSV</button></div>`;
    function load() {
      current = el("preset").value;
      screen = structuredClone(saved.get(current) ?? graham());
      if (current === presets[1])
        screen.rules = [
          rule("pe", "≤", 15),
          rule("roe", "≥", 10),
          rule("current", "≥", 1.5),
          rule("dtb", "≤", 1),
        ];
      if (current === presets[2]) screen.rules = [rule("pe", "≤", 15)];
      if (current === presets[3]) {
        screen.rules = [];
        screen.sql = example;
      }
      page = 0;
      draw();
    }
    el("sql").oninput = () => {
      running?.terminate();
      running = undefined;
      el("sqlStatus").textContent = dirty()
        ? "Draft only. Run SQL to update results."
        : "";
      render();
    };
    el("example").onclick = () => {
      el("sql").value = example;
      el("sql").dispatchEvent(new Event("input"));
    };
    el("clearSql").onclick = () => {
      el("sql").value = "";
      runSql();
    };
    el("runSql").onclick = runSql;
    el("preset").onchange = load;
    el("reset").onclick = load;
    el("save").onclick = () => {
      const name = el("name").value.trim();
      if (!name || presets.includes(name) || !valid()) {
        el("note").textContent = "Use a unique screen name and valid rules.";
        return;
      }
      if (saved.has(name) && !confirm("Replace " + name + "?")) return;
      saved.set(name, structuredClone(screen));
      store("screens", [...saved]);
      current = name;
      draw();
      el("note").textContent = "Saved in this browser.";
    };
    el("remove").onclick = () => {
      if (!saved.has(current) || !confirm("Delete " + current + "?")) return;
      saved.delete(current);
      store("screens", [...saved]);
      el("preset").value = presets[0];
      load();
    };
    el("toggle").onclick = () => {
      const on = !screen.rules.every((r) => r.on);
      screen.rules.forEach((r) => (r.on = on));
      editor();
    };
    el("add").onclick = () => {
      screen.rules.push(rule("roe", "≥", 10));
      editor();
    };
    for (const id of ["aaa", "minimum", "market", "sector", "query", "view"])
      el(id).oninput = () => {
        screen.aaa = el("aaa").valueAsNumber;
        screen.minimum = el("minimum").valueAsNumber;
        screen.market = el("market").value;
        screen.sector = el("sector").value;
        page = 0;
        render();
      };
    const pending = screen.sql;
    if (pending) screen.sql = "";
    editor();
    if (pending) runSql();
  };
  function editor() {
    el("rules").innerHTML = screen.rules
      .map(
        (
          r,
          i,
        ) => `<div class="rule"><label><input type="checkbox" aria-label="Enable rule ${i + 1}" ${r.on ? "checked" : ""}>${i + 1}</label>
 <select class="metric" aria-label="Metric ${i + 1}">${options([...new Set([...Object.keys(labels()), r.metric])], r.metric, { ...labels(), ...(!labels()[r.metric] ? { [r.metric]: "Missing · " + r.metric } : {}) })}</select>
 <select aria-label="Operator ${i + 1}">${options([...ops], r.op)}</select>
 <input type="number" aria-label="Threshold ${i + 1}" step="any" value="${r.limit}">
 ${["ey", "div"].includes(r.metric) ? `<label><input type="checkbox" ${r.bond ? "checked" : ""}>× AAA</label>` : ""}
 <button aria-label="Remove rule ${i + 1}">×</button></div>`,
      )
      .join("");
    el("rules")
      .querySelectorAll(".rule")
      .forEach((node, i) => {
        const r = screen.rules[i],
          [enabled, limit, bond] = node.querySelectorAll("input"),
          [metric, op] = node.querySelectorAll("select");
        metric.onchange = () => {
          r.metric = metric.value as Metric;
          r.bond = false;
          editor();
        };
        node.querySelector("button")!.onclick = () => {
          screen.rules.splice(i, 1);
          editor();
        };
        for (const field of [enabled, limit, bond, op])
          if (field)
            field.oninput = () => {
              r.on = enabled.checked;
              r.limit = limit.valueAsNumber;
              r.bond = !!bond?.checked;
              r.op = op.value as typeof r.op;
              page = 0;
              render();
            };
      });
    page = 0;
    render();
  }
  function valid() {
    const rules = screen.rules.filter((r) => r.on);
    return (
      (rules.length || screen.sql) &&
      rules.every((r) => labels()[r.metric] && Number.isFinite(r.limit)) &&
      screen.aaa >= 0 &&
      Number.isInteger(screen.minimum) &&
      screen.minimum >= 0 &&
      screen.minimum <= rules.length
    );
  }
  function render() {
    el("save").disabled = el("export").disabled =
      !valid() || dirty() || !!running;
    if (!valid()) {
      el("lab").textContent =
        "Run SQL or enable a rule. Check for missing fields, valid thresholds and a minimum within the enabled count.";
      return;
    }
    const rules = screen.rules.filter((r) => r.on),
      q = el("query").value.trim().toLowerCase(),
      view = el("view").value;
    const extra = fields.filter(
      (n) => !rules.some((r) => r.metric === "sql:" + n),
    );
    const all = universe
      .filter(
        (s) =>
          (screen.market === "All" || s.market === screen.market) &&
          (screen.sector === "All" || s.sector === screen.sector) &&
          (!q || [s.ticker, s.name].some((v) => v.toLowerCase().includes(q))),
      )
      .map((s) => {
        const row = evaluate(s, rules, screen.aaa, screen.minimum);
        if (!rules.length && screen.sql) row.match = true;
        return row;
      });
    const rows = all
      .filter((r) =>
        view === "Matches only"
          ? r.match
          : view === "Complete data"
            ? !r.missing
            : view === "Missing data"
              ? r.missing
              : true,
      )
      .sort(
        (a, b) =>
          b.passed - a.passed ||
          a.missing - b.missing ||
          (screen.sql ? 0 : a.stock.ticker.localeCompare(b.stock.ticker)),
      );
    const headers = rules.map(
      (r) =>
        labels()[r.metric] +
        " " +
        r.op +
        " " +
        fmt(r.limit * (r.bond ? screen.aaa : 1)),
    );
    const start = page * 40;
    el("lab").innerHTML =
      stats({
        Stocks: fmt(all.length),
        "Active rules": rules.length,
        Matches: fmt(all.filter((r) => r.match).length),
        "Complete data": fmt(all.filter((r) => !r.missing).length),
      }) +
      `<section class="card"><div class="filters"><button id="prev" ${page ? "" : "disabled"}>Previous</button>${rows.length ? start + 1 : 0}–${Math.min(start + 40, rows.length)} of ${fmt(rows.length)}<button id="next" ${start + 40 >= rows.length ? "disabled" : ""}>Next</button> <span class="sub">✓ Pass · × Fail · – Unavailable · Select a ticker for details</span></div><div id="detail"></div>` +
      grid(
        ["Stock", "Pass", "Fail", "Missing", ...headers, ...extra, "Company"],
        rows
          .slice(start, start + 40)
          .map(({ stock: s, passed, missing, checks, match }, i) => [
            `<button data-stock="${start + i}">${esc(s.market + ":" + s.ticker)}</button>`,
            rules.length
              ? (match ? "✓ " : "") + passed + "/" + rules.length
              : "✓ SQL",
            String(rules.length - passed - missing),
            String(missing),
            ...rules.map(
              (r, j) =>
                `<span class="${checks[j] == null ? "" : checks[j] ? "pass" : "fail"}">${checks[j] == null ? "–" : checks[j] ? "✓" : "×"} ${s[r.metric] != null ? fmt(s[r.metric]) : ""}</span>`,
            ),
            ...extra.map((n) => fmt(s[`sql:${n}`])),
            esc(s.name),
          ]),
      ) +
      "</section>";
    el("prev").onclick = () => {
      page--;
      render();
    };
    el("next").onclick = () => {
      page++;
      render();
    };
    el("lab")
      .querySelectorAll<HTMLButtonElement>("[data-stock]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const { stock: s, checks } = rows[Number(b.dataset.stock)];
            el("detail").innerHTML =
              `<button id="close">Close</button> <strong>${esc(s.name)}</strong> · ${esc(s.sector)}<p>Snapshot ${s.day || "–"} · Balance sheet ${s.balance || "–"} · Last annual EPS period ${s.fy || "–"} · Peak P/E ${fmt(s.peak)}</p>` +
              grid(
                ["Test", "Value", "Result"],
                [
                  ...headers.map((h, j) => [
                    esc(h),
                    fmt(s[rules[j].metric]),
                    checks[j] == null
                      ? "Unavailable"
                      : checks[j]
                        ? "Pass"
                        : "Fail",
                  ]),
                  ...extra.map((n) => [
                    esc(n),
                    fmt(s[`sql:${n}`]),
                    "SQL field",
                  ]),
                ],
              );
            el("close").onclick = () => el("detail").replaceChildren();
            el("detail").scrollIntoView({ block: "nearest" });
          }),
      );
    el("export").onclick = () => {
      const csv = [
        [
          "Exchange",
          "Ticker",
          "Company",
          "Snapshot",
          "Matches",
          "Passed",
          "Missing",
          ...headers,
          ...extra,
        ],
        ...rows.map((r) => [
          r.stock.market,
          r.stock.ticker,
          r.stock.name,
          r.stock.day,
          r.match,
          r.passed,
          r.missing,
          ...rules.map((k) => r.stock[k.metric]),
          ...extra.map((n) => r.stock[`sql:${n}`]),
        ]),
      ]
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
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = "fundamentals.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
  draw();
}
el("theme").onclick = () =>
  (document.documentElement.dataset.theme =
    getComputedStyle(document.documentElement).colorScheme === "dark"
      ? "light"
      : "dark");
init().catch((e) => {
  console.error(e);
  el("lab").textContent = "Screener archive unavailable. Reload to retry.";
});
