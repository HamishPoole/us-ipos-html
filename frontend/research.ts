import {included} from "./cohort";
import { esc, pct, median } from "./charts";
import {
  average,
  enrich,
  factors,
  horizons,
  numeric,
  outcome,
  performance,
  type Dataset,
  type Listing,
  type Value,
} from "./research-model";
import { curve, grid, statistic } from "./research-charts";
import researchUrl from "../data/research.json?url";
import trackerUrl from "../data/tracker.json?url";

const container = document.querySelector<HTMLElement>("#research")!;
const options = (a: string[]) =>
  a.map((x) => `<option>${esc(x)}</option>`).join("");
const select = (name: string, label: string, values: string[]) =>
  `<label>${label}<select name="${name}">${options(values)}</select></label>`;
const money = (v: Value) =>
  numeric(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "–";
const percent = (v: Value) => pct(v ?? null);
const med = (v: Value[]) => median(v.filter(numeric));
const rate = (v: number[]) =>
  v.length ? percent(v.filter((n) => n > 0).length / v.length) : "–";
const sum = (v: number[]) => (v.length ? v.reduce((s, n) => s + n, 0) : null);
function voting(r: Listing) {
  return r.e.unequal ? "Unequal" : r.e.dual === 0 ? "Single class" : "Unknown";
}
function groups(rows: Listing[], key: (r: Listing) => string) {
  const map = new Map<string, Listing[]>();
  for (const row of rows) {
    const label = key(row);
    if (!map.has(label)) map.set(label, []);
    map.get(label)!.push(row);
  }
  return Array.from(map);
}
const views = [
  "Factor Explorer",
  "First day",
  "Price revisions",
  "Company fundamentals",
  "Ownership & age",
  "Underwriters",
  "Market cycles",
  "Long-run returns",
  "Deal data",
];
const overview = location.pathname.endsWith("successful.html")
  ? "Winners"
  : new URLSearchParams(location.search).get("view") === "unsuccessful"
    ? "Unsuccessful"
    : "All listings";
async function initialize() {
  const [data, tracker]: [Dataset, typeof import("../data/tracker.json")] =
    (await Promise.all(
      [researchUrl, trackerUrl].map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Data unavailable");
        return response.json();
      }),
    )) as [Dataset, typeof import("../data/tracker.json")];
  const byKey = data.rows;
  if (
    data.cutoff !== new Date(tracker.cutoff + " UTC").toISOString().slice(0, 10)
  ) {
    container.querySelector(".research-body")!.textContent =
      "Research and price dates differ. Run make refresh to rebuild the paired data.";
    return;
  }
  const all = tracker.rows.filter(row=>included(row.t)).map((row) =>
    enrich(
      row,
      byKey[row.t + "@" + row.d] ?? { method: "Unknown" },
      data.monthly,
    ),
  );
  const sectorNames = [...new Set(all.map((r) => r.row.sec))].sort();
  const target = container.querySelector<HTMLElement>(".research-body")!;
  target.innerHTML = `<form>
 <div class="research-controls">
 ${select("view", "Analysis", views)}
 ${select("universe", "Universe", ["All listings", "Ritter screen", "Operating companies"])}
 ${select("cohort", "Six-month cohort", ["All listings", "Winners", "Unsuccessful"])}
 ${select("basis", "Entry", ["First close", "Open", "Offer"])}
 ${select("horizon", "Horizon", horizons)}
 <button type="reset">Reset</button>
 </div>
 <details class="screen"><summary>Filter issuers and offerings</summary>
 <div class="research-controls">
 <label>Minimum offer <output id="floor">$0</output><input type="range" name="floorPrice" min="0" max="100" value="0" step="0.5"></label>
 <label>Minimum real cap ($m)<input type="number" min="0" step="10" name="cap" value="0"></label>
 ${select("origin", "Issuer", ["All", "US", "Foreign", "ADR", "Unknown"])}
 ${select("method", "Listing method", ["All", "Traditional", "Direct", "Auction", "SPAC / shell", "De-SPAC", "Unknown"])}
 ${select("sector", "GICS sector", ["All", ...sectorNames])}
 ${select("backing", "Backing", ["All", "Venture capital", "Growth capital", "Buyout", "Other / non-VC", "Unknown"])}
 ${select("dual", "Share classes", ["All", "Multiple classes", "Single class"])}
 ${select("votes", "Votes per share", ["All", "Unequal", "Single class", "Unknown"])}
 ${select("sales", "Real sales", ["All", "Pre-revenue", "Below $100m", "$100m or more", "$1bn or more"])}
 ${select("period", "Statement", ["All", "LTM", "FY", "Pre-revenue"])}
 ${select("profit", "Net income", ["All", "Profitable", "Zero or negative"])}
 ${select("year", "Listing year", ["All", ...[...new Set(all.map((r) => String(r.row.y)))].sort().reverse()])}
 ${select("sample", "Validation", ["All years", "Through 2024", "2025 onward"])}
 </div>
 <div class="exclusions">${["Banks", "Insurance", "REITs", "Financials", "Shell companies", "Funds", "Units"].map((v, i) => `<label><input type="checkbox" name="exclude${i}">Exclude ${v}</label>`).join("")}</div>
 </details>
 <div class="research-controls" id="factor-controls">
 ${select("factor", "Factor", Object.keys(factors))}
 ${select("metric", "Outcome", ["Win rate", "Median return", "Mean return", "Max drawdown", "Annualised volatility", "Market excess", "Gain retained"])}
 ${select("smooth", "Smoothing", ["Medium", "Narrow", "Wide"])}
 ${select("confidence", "Confidence", ["95%", "90%", "99%"])}
 </div>
 <div class="research-controls" id="deal-controls"><label>Ticker or issuer<input type="search" name="query"></label></div>
 </form>
 <p id="attrition" class="sub"></p>
 <section id="analysis" aria-live="polite"></section>
 <section class="methods" aria-labelledby="factor-guide">
 <h3 id="factor-guide">How the Ritter Factor Explorer works</h3>
 <p>Choose a factor, such as offer price, company age or how far the final offer price moved from the initial range midpoint. Then select an outcome, such as six-month win rate or median return. The universe and filters control which IPOs are included. Entry and horizon set the start and end of the return window. Each comparison uses IPOs with both the factor and outcome available.</p>
 <p>The horizontal axis shows the factor. Each point on the line estimates the outcome using IPOs with nearby factor values. Narrow smoothing uses fewer nearby IPOs and shows more local variation. Wider smoothing uses more IPOs. The shaded band shows the uncertainty around each point, and orange marks the highest estimate in the selected sample. Check the IPO count and compare the earlier and later periods before drawing conclusions from a peak.</p>
 </section>
 <details class="methods"><summary>Definitions, sources and coverage</summary>
 <h3>Win rate</h3>
 <p>What percentage of IPOs made money? Divide the number with a return above zero by the number with a known return, then multiply by 100. The starting price comes from Entry and the end date from Horizon. Flat returns count in the total but do not count as wins. IPOs missing either price are excluded.</p>
 <p>For example, if 6 of 10 IPOs rose, 3 fell and 1 finished flat, the win rate is <strong>60%</strong>. This measures how often a gain occurred. A few large losses could still leave the average return negative. The Factor Explorer curve estimates the win rate among IPOs near each factor value.</p>
 <h3>Opening gap (%)</h3>
 <p>How far did the first trading price move from the final IPO offer price? Calculate <strong>(opening price ÷ offer price − 1) × 100</strong>. A positive gap means trading began above the offer. A negative gap means it began below. Changing Entry or Horizon changes the return being studied, while the opening gap stays fixed.</p>
 <p>For example, an IPO offered at $20 that opens at $25 has a <strong>+25% opening gap</strong>. If it closes at $22, the offer-to-close return is +10% and the open-to-close return is −12%. An investor buying at the open paid $25 and missed the initial jump.</p>
 <h3>Coverage and methodology</h3>
 <p>Controls apply to this explorer. Six-month cohorts use the original first-close outcome. Use all listings for predictive comparisons. Returns exclude dividends and the broken ACDC series. Missing observations are omitted per calculation. Volatility uses the standard deviation of at least ten daily close-to-close log returns, annualised over 252 sessions. Max drawdown measures peak-to-trough declines from the first close using available sessions.</p>
 <p>The Ritter screen approximates the operating-company sample with a matched CRSP identifier, $5 minimum and known exclusions for ADRs, units, shells, direct listings, funds, banks, REITs, limited partnerships and best-efforts offerings. Historical coverage varies. Age uses the listing year less the founding year. Multiple classes can have equal voting rights. Unequal votes require explicit one-vote and higher-vote terms on the prospectus cover. Other multiple-class cases remain unknown.</p>
 <p>Prospectus values are automated estimates from available SEC covers and summary statements. The first observed range may be a revision. Lead is the first recognised syndicate name. Buyout coverage is partial. Sales use trailing twelve months where available or the latest identified fiscal year. Real amounts use December 2024 dollars at listing. Capitalisation uses Ritter post-issue shares or the SEC prospectus total for single-class issues, before optional overallotments. Uncertain split histories and extreme close-to-offer ratios are omitted from offer comparisons.</p>
 <p>S&amp;P 500 price returns begin at the listing-day close. Market heat uses three prior months weighted by IPO counts. Financial data and sponsorship classifications can include later revisions. The 2025 onward sample is a descriptive holdout.</p>
 <p>Sources · <a href="https://site.warrington.ufl.edu/ritter/ipo-data/">Field–Ritter founding dates, IPO Initiative, monthly statistics and ranks</a> · <a href="https://www.sec.gov/edgar/search/">SEC EDGAR</a> · IBKR · <a href="https://fred.stlouisfed.org/series/SP500">S&amp;P 500</a> · <a href="https://fred.stlouisfed.org/series/CPIAUCNS">CPI-U</a></p></details>`;
  const form = target.querySelector("form")!;
  const field = (name: string) =>
    form.elements.namedItem(name) as HTMLInputElement;
  const value = (name: string) => field(name).value;
  field("cohort").value = overview;
  field("horizon").value = "6M";
  const panel = target.querySelector<HTMLElement>("#analysis")!;
  function render() {
    const view = value("view"),
      basis = value("basis"),
      i = horizons.indexOf(value("horizon")),
      metric = value("metric");
    const floor = Number(value("floorPrice")),
      cap = Number(value("cap"));
    target.querySelector("#floor")!.textContent = "$" + floor;
    target.querySelector<HTMLElement>("#factor-controls")!.hidden =
      view !== views[0];
    target.querySelector<HTMLElement>("#deal-controls")!.hidden =
      view !== "Deal data";
    let rows = all;
    const trail = [all.length + " tracked"];
    function filter(name: string, predicate: (r: Listing) => unknown) {
      const n = rows.length;
      rows = rows.filter(predicate);
      if (n !== rows.length) trail.push("−" + (n - rows.length) + " " + name);
    }
    if (value("universe") === "Ritter screen")
      filter("Ritter screen", (r) => r.eligible);
    if (value("universe") === "Operating companies")
      filter("non-operating", (r) => r.operating);
    if (value("cohort") !== "All listings")
      filter(
        "cohort",
        (r) =>
          r.row.u &&
          numeric(r.row.r6) &&
          r.row.r6 > 0 === (value("cohort") === "Winners"),
      );
    if (floor) filter("offer", (r) => r.price != null && r.price >= floor);
    if (cap) filter("cap", (r) => r.realCap != null && r.realCap >= cap);
    for (const [name, getter] of Object.entries({
      origin: (r: Listing) => r.e.origin ?? "Unknown",
      method: (r: Listing) => r.method,
      sector: (r: Listing) => r.row.sec,
      backing: (r: Listing) => r.backing,
      votes: voting,
      dual: (r: Listing) =>
        r.e.dual === 1
          ? "Multiple classes"
          : r.e.dual === 0
            ? "Single class"
            : "Unknown",
      profit: (r: Listing) =>
        numeric(r.e.income)
          ? r.e.income > 0
            ? "Profitable"
            : "Zero or negative"
          : "Unknown",
      year: (r: Listing) => String(r.row.y),
      period: (r: Listing) => r.e.period,
    }))
      if (value(name) !== "All") filter(name, (r) => getter(r) === value(name));
    if (value("sales") !== "All")
      filter(
        "sales",
        (r) =>
          numeric(r.sales) &&
          [true, r.sales === 0, r.sales < 100, r.sales >= 100, r.sales >= 1000][
            [
              "All",
              "Pre-revenue",
              "Below $100m",
              "$100m or more",
              "$1bn or more",
            ].indexOf(value("sales"))
          ],
      );
    if (value("sample") !== "All years")
      filter(
        "vintage",
        (r) => r.row.y >= 2025 === (value("sample") === "2025 onward"),
      );
    const exclusions = [
      "banks",
      "insurers",
      "REITs",
      "financials",
      "shells",
      "funds",
      "units",
    ];
    exclusions.forEach((label, k) => {
      if (field("exclude" + k).checked)
        filter(
          label,
          (r) =>
            ![
              r.bank,
              r.insurance,
              r.reit,
              r.row.sec === "Financials",
              r.row.classification === "Shell",
              r.e.fund,
              r.e.unit,
            ][k],
        );
    });
    const result = (r: Listing) => performance(r, i, basis);
    const observed = rows.map(result).filter(numeric);
    target.querySelector("#attrition")!.textContent =
      trail.join(" · ") +
      ` → ${rows.length} listings · ${observed.length} with ${value("horizon")} returns · Median ${percent(med(observed))} · Win rate ${rate(observed)}`;
    const compare = (
      title: string,
      key: (r: Listing) => string,
      sample = rows,
    ) => {
      const entries = groups(sample, key).map(([label, items]) => {
        const v = items.map(result).filter(numeric);
        return [
          label,
          String(items.length),
          String(v.length),
          percent(med(items.map((r) => r.e.pop))),
          percent(med(v)),
          rate(v),
        ];
      });
      return (
        `<h3>${title}</h3>` +
        grid(
          ["Group", "IPOs", "Returns", "First day", "Median", "Win rate"],
          entries
            .sort((a, b) => Number(b[2]) - Number(a[2]))
            .map(([label, ...cells]) => [esc(label), ...cells]),
        )
      );
    };
    if (!rows.length) {
      panel.innerHTML = "<p>No matching IPOs. Adjust the filters or reset.</p>";
      return;
    }
    let html = "";
    switch (view) {
      case "Factor Explorer": {
        const factor = value("factor");
        html = curve(
          rows,
          factors[factor],
          (r) => outcome(r, i, basis, metric),
          metric,
          ({ Narrow: 0.1, Medium: 0.2, Wide: 0.35 } as Record<string, number>)[
            value("smooth")
          ],
          parseFloat(value("confidence")) / 100,
          factor.includes("%"),
        );
        html += grid(
          ["Validation period", "Pairs", metric],
          ["Through 2024", "2025 onward"].map((label, j) => {
            const values = rows
              .filter(
                (r) =>
                  r.row.y >= 2025 === (j === 1) && numeric(factors[factor](r)),
              )
              .map((r) => outcome(r, i, basis, metric))
              .filter(numeric);
            return [
              label,
              String(values.length),
              percent(statistic(values, metric)),
            ];
          }),
        );
        break;
      }
      case "First day": {
        const priced = rows.filter((r) => numeric(r.e.pop));
        const pops = priced.map((r) => r.e.pop!);
        const amounts = priced.map((r) => r.money).filter(numeric);
        html += `<h3>First-day pricing</h3><p class="sub">${priced.length} deals with comparable prices · Mean ${percent(average(pops))} · Median ${percent(med(pops))}. Net money left on the table ($m) · ${money(sum(amounts))} across ${amounts.length} offerings.</p>`;
        html += grid(
          ["Offer to first close", "IPOs", "Share"],
          [
            ["Negative", -1],
            ["Flat", 0],
            ["≥50%", 0.5],
            ["≥100%", 1],
            ["≥200%", 2],
          ].map(([label, n]) => {
            const count = pops.filter((v) =>
              n === -1 ? v < 0 : n === 0 ? v === 0 : v >= Number(n),
            ).length;
            return [
              String(label),
              String(count),
              percent(pops.length ? count / pops.length : null),
            ];
          }),
        );
        const intraday = priced.filter(
          (r) => numeric(r.gap) && numeric(r.row.d1),
        );
        html += grid(
          [
            "Matched IPOs",
            "Median offer to open",
            "Median open to close",
            "Median offer to close",
          ],
          [
            [
              String(intraday.length),
              percent(med(intraday.map((r) => r.gap))),
              percent(med(intraday.map((r) => r.row.d1))),
              percent(med(intraday.map((r) => r.e.pop))),
            ],
          ],
        );
        const underwater = priced.filter((r) => r.e.pop! < 0);
        const recoveries = underwater.map((r) => r.e.recovery).filter(numeric);
        html += `<p class="take">${recoveries.length} of ${underwater.length} first-day decliners regained their offer price. Median observed recovery · ${money(med(recoveries))} sessions.</p>`;
        html += grid(
          [
            "Window",
            "Positive pops",
            "Median gain retained",
            "Median aftermarket",
          ],
          horizons.map((h, j) => {
            const valid = priced.filter(
              (r) => r.e.pop! > 0 && numeric(r.returns[j]),
            );
            return [
              h,
              String(valid.length),
              percent(
                med(valid.map((r) => outcome(r, j, "Offer", "Gain retained"))),
              ),
              percent(med(valid.map((r) => r.returns[j]))),
            ];
          }),
        );
        html += compare(
          "Offer to opening trade",
          (r) =>
            r.gap! < 0
              ? "Below offer"
              : r.gap! >= 0.2
                ? "Gap ≥20%"
                : "Gap 0–20%",
          priced.filter((r) => numeric(r.gap)),
        );
        html += compare(
          "Open to close",
          (r) => (r.row.d1! < 0 ? "Declined" : "Flat or higher"),
          rows.filter((r) => numeric(r.row.d1)),
        );
        break;
      }
      case "Price revisions": {
        html += compare(
          "Offer relative to the filing range",
          (r) => r.position,
        );
        html += grid(
          [
            "Revision",
            "Pairs",
            "Median revision",
            "Median first day",
            "Median share change",
          ],
          groups(
            rows.filter((r) => numeric(r.revision) && numeric(r.e.pop)),
            (r) =>
              r.revision! > 0
                ? "Raised"
                : r.revision! < 0
                  ? "Cut"
                  : "Unchanged",
          ).map(([label, a]) => [
            label,
            String(a.length),
            percent(med(a.map((r) => r.revision))),
            percent(med(a.map((r) => r.e.pop))),
            percent(med(a.map((r) => r.size))),
          ]),
        );
        html +=
          "<h3>Range width and subsequent risk</h3>" +
          grid(
            [
              "Width / midpoint",
              "Pairs",
              "Median annualised volatility",
              "Median return",
            ],
            groups(
              rows.filter(
                (r) =>
                  numeric(r.range) &&
                  numeric(r.e.vol?.[i]) &&
                  numeric(result(r)),
              ),
              (r) =>
                r.range! < 0.1
                  ? "Below 10%"
                  : r.range! < 0.2
                    ? "10–20%"
                    : "20%+",
            ).map(([label, a]) => [
              label,
              String(a.length),
              percent(med(a.map((r) => r.e.vol?.[i]))),
              percent(med(a.map(result))),
            ]),
          );
        break;
      }
      case "Company fundamentals": {
        const band = (r: Listing) =>
          r.sales === 0
            ? "Pre-revenue"
            : r.sales! < 100
              ? "Under $100m"
              : r.sales! < 1000
                ? "$100m–$1bn"
                : "$1bn+";
        html += compare(
          "Real sales at listing",
          band,
          rows.filter((r) => numeric(r.sales)),
        );
        html += compare(
          "Pre-IPO profitability",
          (r) => (r.e.income! > 0 ? "Profitable" : "Zero or negative"),
          rows.filter((r) => numeric(r.e.income)),
        );
        const known = rows.filter(
          (r) => numeric(r.sales) && numeric(r.e.income) && numeric(r.multiple),
        );
        html +=
          "<h3>Median return by real sales, earnings and price / sales</h3>" +
          grid(
            ["Sales / earnings", "Below 5×", "5–10×", "10×+"],
            groups(
              known,
              (r) =>
                band(r) + (r.e.income! > 0 ? " · profit" : " · loss or flat"),
            ).map(([name, a]) => [
              name,
              ...[0, 1, 2].map((n) => {
                const vals = a
                  .filter(
                    (r) =>
                      (r.multiple! < 5 ? 0 : r.multiple! < 10 ? 1 : 2) === n,
                  )
                  .map(result)
                  .filter(numeric);
                const m = med(vals);
                return m === null
                  ? "–"
                  : `<span class="matrix ${m < 0 ? "loss" : "gain"}">${percent(m)} · n ${vals.length}</span>`;
              }),
            ]),
          );
        break;
      }
      case "Ownership & age": {
        const peerGroups = groups(
          rows.filter(
            (r) => numeric(r.age) && r.row.gics && numeric(result(r)),
          ),
          (r) => r.row.industry,
        );
        const peers = peerGroups
          .flatMap(([, members]) =>
            members.flatMap((r) => {
              const similar = members.filter(
                (other) => other !== r && Math.abs(other.age! - r.age!) <= 3,
              );
              const reference = med(similar.map(result));
              return similar.length >= 3 && numeric(reference)
                ? [
                    {
                      r,
                      reference,
                      count: similar.length,
                      spread: result(r)! - reference,
                    },
                  ]
                : [];
            }),
          )
          .sort((a, b) => b.spread - a.spread);
        html +=
          '<h3>Industry peers within three years of issuer age</h3><p class="sub">Each company is compared with at least three other issuers using the selected return horizon.</p>';
        html += grid(
          [
            "Ticker",
            "Industry",
            "Age",
            "Peers",
            "Return",
            "Peer median",
            "Difference",
          ],
          peers.map(({ r, reference, count, spread }) => [
            esc(r.row.t),
            esc(r.row.industry),
            money(r.age),
            String(count),
            percent(result(r)),
            percent(reference),
            percent(spread),
          ]),
        );

        html +=
          compare("Sponsorship", (r) => r.backing) +
          compare("Share classes", (r) =>
            r.e.dual === 1 ? "Multiple" : r.e.dual === 0 ? "Single" : "Unknown",
          );
        html += compare("Voting rights", voting);
        html += compare(
          "Founding decade",
          (r) => Math.floor(r.e.founded! / 10) * 10 + "s",
          rows.filter((r) => r.e.founded),
        );
        html += compare(
          "Industry peers by company age",
          (r) =>
            r.row.industry +
            " · " +
            (r.age! < 5
              ? "0–4 years"
              : r.age! < 15
                ? "5–14 years"
                : "15+ years"),
          rows.filter((r) => numeric(r.age) && r.row.gics),
        );
        html +=
          "<h3>Age and offer valuation</h3>" +
          grid(
            [
              "Age",
              "Returns",
              "Median real cap ($m)",
              "Median P/S",
              "Median return",
            ],
            groups(
              rows.filter(
                (r) => numeric(r.age) && r.realCap && numeric(result(r)),
              ),
              (r) => (r.age! < 5 ? "0–4" : r.age! < 15 ? "5–14" : "15+"),
            ).map(([label, a]) => [
              label,
              String(a.length),
              money(med(a.map((r) => r.realCap))),
              money(med(a.map((r) => r.multiple))),
              percent(med(a.map(result))),
            ]),
          );
        break;
      }
      case "Underwriters": {
        const deals = rows.filter((r) => r.e.lead);
        const leaderboard = groups(deals, (r) => r.e.lead!)
          .map(([bank, a]) => {
            const v = a.map(result).filter(numeric);
            return { bank, a, v, m: med(v) };
          })
          .sort((a, b) => (b.m ?? -Infinity) - (a.m ?? -Infinity));
        html = grid(
          [
            "First recognised bank",
            "Deals",
            "Returns",
            "Median rank",
            "Spread",
            "Median",
            "Win rate",
          ],
          leaderboard.map(({ bank, a, v, m }) => [
            esc(bank),
            String(a.length),
            String(v.length),
            money(med(a.map((r) => r.e.rank))),
            percent(med(a.map((r) => r.e.fee))),
            percent(m),
            rate(v),
          ]),
        );
        html +=
          "<h3>Gross underwriting fees by deal size</h3>" +
          grid(
            ["Proceeds", "Deals", "Median spread", "Median return"],
            groups(
              rows.filter((r) => r.proceeds && r.e.fee),
              (r) =>
                r.proceeds! < 30
                  ? "Under $30m"
                  : r.proceeds! < 160
                    ? "$30–160m"
                    : "$160m+",
            ).map(([label, a]) => [
              label,
              String(a.length),
              percent(med(a.map((r) => r.e.fee))),
              percent(med(a.map(result))),
            ]),
          );
        break;
      }
      case "Market cycles": {
        html = compare("Market heat before listing", (r) => r.group);
        html += compare(
          "IPO count in the three prior months",
          (r) =>
            r.volume! < 15 ? "Under 15" : r.volume! < 30 ? "15–29" : "30+",
          rows.filter((r) => numeric(r.volume)),
        );
        html += compare(
          "Average first-day return in the three prior months",
          (r) =>
            r.underpricing! < 0.1
              ? "Under 10%"
              : r.underpricing! < 0.25
                ? "10–25%"
                : "25%+",
          rows.filter((r) => numeric(r.underpricing)),
        );
        const monthly = Object.entries(data.monthly).sort(([a], [b]) =>
          a.localeCompare(b),
        );
        const maximum = Math.max(...monthly.map(([, v]) => v[0]));
        const avg = monthly.map(([date], j) =>
          j < 11
            ? null
            : average(monthly.slice(j - 11, j + 1).map(([, v]) => v[0])),
        );
        html +=
          '<h3>Ritter monthly issuance · 1980 onward</h3><p class="sub">All US deals in the Ritter net series. Orange shows the trailing 12-month average.</p>' +
          `<svg class="curve" viewBox="0 0 1000 175">${monthly.map(([month, [n]], j) => `<path stroke="var(--s1)" d="M${(j * 980) / monthly.length} 145v-${(n * 135) / maximum}"><title>${month} · ${n} IPOs</title></path>${j % 120 === 0 ? `<text y="168" x="${(j * 980) / monthly.length}">${month.slice(0, 4)}</text>` : ""}`).join("")}<polyline fill="none" stroke="var(--s2)" stroke-width="3" points="${avg.map((v, j) => (v == null ? "" : (j * 980) / monthly.length + "," + (145 - (v * 135) / maximum))).join(" ")}"/></svg>`;
        html +=
          "<h3>Issuance concentration in the selection</h3>" +
          grid(
            [
              "Month",
              "IPOs",
              "Largest industry",
              "Share",
              "Prior heat",
              "Money left ($m)",
            ],
            groups(rows, (r) => r.month)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([month, a]) => {
                const top = groups(
                  a.filter((r) => r.row.gics),
                  (r) => r.row.industry,
                ).sort((a, b) => b[1].length - a[1].length)[0];
                return [
                  month,
                  String(a.length),
                  esc(top?.[0] ?? "–"),
                  percent(top ? top[1].length / a.length : null),
                  percent(a[0].heat),
                  money(sum(a.map((r) => r.money).filter(numeric))),
                ];
              }),
          );
        break;
      }
      case "Long-run returns": {
        html = grid(
          [
            "Horizon",
            "Matched",
            "With offer",
            "First day",
            "Aftermarket",
            "Offer return",
            "Entry return",
            "S&P 500",
            "Excess",
            "Wealth relative",
          ],
          horizons.map((h, j) => {
            const pairs = rows.filter(
              (r) =>
                numeric(performance(r, j, basis)) && numeric(r.e.bench?.[j]),
            );
            const offered = pairs.filter((r) => numeric(r.e.pop));
            const entry = average(pairs.map((r) => performance(r, j, basis)!)),
              market = average(pairs.map((r) => r.e.bench![j]!));
            return [
              h,
              String(pairs.length),
              String(offered.length),
              percent(med(offered.map((r) => r.e.pop))),
              percent(med(offered.map((r) => r.returns[j]))),
              percent(med(offered.map((r) => performance(r, j, "Offer")))),
              percent(entry),
              percent(market),
              percent(
                entry !== null && market !== null ? entry - market : null,
              ),
              money(
                entry !== null && market !== null
                  ? (1 + entry) / (1 + market)
                  : null,
              ),
            ];
          }),
        );
        html +=
          '<p class="sub">First three return columns show medians for the subset with offer data. Entry and benchmark returns are equal-weighted means for matched IPOs. Wealth relative divides terminal portfolio wealth by benchmark wealth. The S&P 500 starts at the listing-day close. Select First close for identical holding periods.</p>';
        html +=
          compare("Listing mechanism", (r) => r.method) +
          compare("Issuer origin", (r) => r.e.origin ?? "Unknown");
        break;
      }
      case "Deal data": {
        const q = value("query").toLowerCase();
        html = grid(
          [
            "Ticker",
            "IPO date",
            "Offer",
            "Open¹",
            "Close¹",
            "Gap",
            "First day",
            "Retention",
            "Recovery",
            "Low",
            "High",
            "Revision",
            "Initial shares",
            "Final shares",
            "Share change",
            "Money left ($m)",
            "Founded",
            "Age",
            "Cap ($m)",
            "Cap source",
            "Sales ($m)",
            "Period",
            "Real sales ($m)",
            "P/S",
            "Net income ($m)",
            "Operating margin",
            "Backing",
            "Classes",
            "Votes",
            "Syndicate",
            "Rank",
            "Fee",
            "Return",
            "Excess",
            "Preliminary",
            "Final",
            "Statement",
          ],
          rows
            .filter((r) => (r.row.t + " " + r.row.c).toLowerCase().includes(q))
            .map((r) => {
              const e = r.e;
              return [
                esc(r.row.t),
                r.row.d,
                money(r.price),
                money(e.open),
                money(e.close),
                percent(r.gap),
                percent(e.pop),
                percent(outcome(r, i, basis, "Gain retained")),
                money(e.recovery),
                money(e.low),
                money(e.high),
                percent(r.revision),
                money(e.proposed),
                money(e.sold),
                percent(r.size),
                money(r.money),
                String(e.founded ?? "–"),
                money(r.age),
                money(e.cap),
                e.secCap ? "SEC" : e.cap ? "Ritter" : "–",
                money(e.sales),
                e.period ?? "–",
                money(r.sales),
                money(r.multiple),
                money(e.income),
                percent(r.margin),
                esc(e.buyout ?? r.backing),
                e.dual === 1 ? "Multiple" : e.dual === 0 ? "Single" : "–",
                voting(r),
                esc(e.lead ?? "–"),
                money(e.rank),
                percent(e.fee),
                percent(result(r)),
                percent(outcome(r, i, basis, "Market excess")),
                esc(e.pre ?? "–"),
                esc(e.final ?? "–"),
                esc(e.statement ?? "–"),
              ];
            }),
        );
        html +=
          '<p class="sub">¹ Historical open and close can reflect later splits. Unavailable measures appear as dashes. The last three columns give SEC accession numbers.</p>';
        break;
      }
    }
    panel.innerHTML = html;
  }
  form.oninput = render;
  form.onsubmit = (e) => e.preventDefault();
  form.onreset = () =>
    setTimeout(() => {
      field("horizon").value = "6M";
      field("cohort").value = overview;
      render();
    });
  render();
}
initialize().catch((error) => {
  container.querySelector(".research-body")!.textContent =
    "Research data could not be loaded.";
  console.error(error);
});
