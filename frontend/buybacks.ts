import { archive, esc, fmt, grid, stats, section, value } from "./studies";
type Observation = {
  ticker: string;
  name: string;
  market: string;
  kind: string;
  start?: string;
  end: string;
  url: string;
  filed?: string;
  amount: number;
  count?: number;
  base?: number;
  baseDate?: string;
  balance?: number;
  prior?: number;
};
type Book = { asOf: string; events: Observation[]; watch: string[] };
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const money = (v?: number) =>
  v == null
    ? "–"
    : "$" +
      (v >= 1e9 ? fmt(v / 1e9) + "B" : v >= 1e6 ? fmt(v / 1e6) + "M" : fmt(v));
const multiple = (r: Observation) => (r.prior ? r.amount / r.prior : 0);
const fraction = (r: Observation) =>
  r.count && r.base ? (r.count / r.base) * 100 : 0;
const signal = (r: Observation) => multiple(r) >= 2 || fraction(r) >= 2;
const link = (r: Observation) =>
  `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">SEC ↗</a>`;
const options = (xs: string[]) =>
  xs.map((x) => `<option>${esc(x)}</option>`).join("");
async function init() {
  const { asOf, events, watch } = await archive<Book>("buybacks");
  el("stamp").textContent =
    "NYSE · Nasdaq  /  SEC scan " +
    asOf +
    (Date.now() - Date.parse(asOf) > 4 * 86400000 ? " · Stale" : "");
  el("settings").innerHTML =
    `<p class="sub">Track reported purchases separately from board decisions and changes in remaining capacity. Dates refer to the activity or period end. Disclosures can arrive weeks later.</p>
 <div class="filters"><label>Company or ticker<input id="query" type="search" placeholder="e.g. MU"></label>
 <label>Activity<select id="kind">${options(["All activity", "Large purchases", "All purchases", ...new Set(events.map((r) => r.kind))])}</select></label>
 <label>Exchange<select id="market">${options(["All", "NYSE", "Nasdaq"])}</select></label>
 <label>Minimum USD millions<input type="number" id="minimum" min="0" value="0"></label>
 <label>Since<input id="since" type="date"></label>
 <label>Order<select id="order">${options(["Latest", "Largest amount", "Highest vs prior 8 FY"])}</select></label>
 <button id="clear">Reset</button></div>
 <details class="sources"><summary>Detection rules and coverage</summary>
 <p>Large purchases reach 2% of reported shares outstanding or at least twice the positive combined cash spent over eight consecutive prior fiscal years. Missing history is excluded from that test. Average price uses reported dollars divided by reported shares and can be approximate.</p>
 <p>SEC quarterly data covers common stock repurchase payments where companies tag a standalone quarter. When cash is unavailable, retired stock value appears separately. Share percentages can be affected by splits and are withheld for quarterly share-count changes above 30%. A capacity increase is the net rise in remaining authorization between nearby reports. Balances above 100 times the previous nonzero amount are flagged for review. Program amounts can repeat. Authorizations do not guarantee purchases.</p>
 <p>Additional 10-Q and 10-K text scanning covers ${esc(watch.join(", "))}. Only recognized disclosure formats qualify. Periods can overlap. Do not sum rows. Dashes indicate missing data.</p></details>`;
  const query = el("query");
  query.value = value("ticker");
  let page = 0;
  function render() {
    const search = query.value.trim().toUpperCase().replace(/^\$/, "");
    const exact = events.some((e) => e.ticker === search);
    const mode = el("kind").value;
    const rows = events.filter(
      (r) =>
        (!search ||
          r.ticker === search ||
          (!exact && r.name.toUpperCase().includes(search))) &&
        (mode === "All activity" ||
          r.kind === mode ||
          (mode === "Large purchases" && signal(r)) ||
          (mode === "All purchases" && r.kind.endsWith("purchases"))) &&
        (el("market").value === "All" || el("market").value === r.market) &&
        r.amount >= Number(el("minimum").value) * 1e6 &&
        r.end >= el("since").value,
    );
    if (el("order").value === "Largest amount")
      rows.sort((a, b) => b.amount - a.amount);
    if (el("order").value === "Highest vs prior 8 FY")
      rows.sort((a, b) => multiple(b) - multiple(a));
    const highlights = rows
      .filter(signal)
      .sort((a, b) => b.end.localeCompare(a.end));
    const r = highlights[0];
    const summary = r
      ? section(
          r.ticker + " · Large purchase",
          `<p><strong>${money(r.amount)}</strong> from ${r.start} to ${r.end}${r.count ? " · " + fmt(r.count) + " shares at about $" + fmt(r.amount / r.count) + " each" : ""}${fraction(r) ? " · " + fmt(fraction(r)) + "% of shares outstanding on " + r.baseDate : ""}</p>
 <p>${r.prior ? fmt(multiple(r)) + "× the " + money(r.prior) + " spent in the prior eight fiscal years. " : ""}${r.balance ? "Remaining authorization of " + money(r.balance) + ". " : ""}${link(r)}</p>`,
        )
      : "";
    const start = page * 40;
    el("lab").innerHTML =
      stats({
        Companies: fmt(new Set(rows.map((e) => e.ticker)).size),
        "Purchase reports": fmt(
          rows.filter((e) => e.kind.endsWith("purchases")).length,
        ),
        "Large purchases": fmt(highlights.length),
        "Latest activity":
          rows.reduce((a, e) => (e.end > a ? e.end : a), "") || "–",
      }) +
      summary +
      section(
        "Reported activity",
        `<div class="filters"><button id="prev" ${page ? "" : "disabled"}>Previous</button>${rows.length ? fmt(start + 1) : 0}–${fmt(Math.min(rows.length, start + 40))} of ${fmt(rows.length)}<button id="next" ${start + 40 >= rows.length ? "disabled" : ""}>Next</button></div>` +
          grid(
            [
              "Period end",
              "Ticker",
              "Activity",
              "Amount",
              "Shares bought",
              "Avg. price",
              "% of shares",
              "Prior 8 FY",
              "Multiple",
              "Remaining",
              "Source",
              "Company",
            ],
            rows
              .slice(start, start + 40)
              .map((e) => [
                e.end,
                `<a href="?ticker=${encodeURIComponent(e.ticker)}">${esc(e.ticker)}</a>`,
                esc(e.kind),
                money(e.amount),
                e.count ? fmt(e.count) : "–",
                e.count ? "$" + fmt(e.amount / e.count) : "–",
                fraction(e) ? fmt(fraction(e)) + "%" : "–",
                money(e.prior),
                multiple(e) ? fmt(multiple(e)) + "×" : "–",
                money(e.balance),
                link(e),
                esc(e.name),
              ]),
          ),
      );
    el("prev").onclick = () => {
      page--;
      render();
    };
    el("next").onclick = () => {
      page++;
      render();
    };
  }
  el("settings").oninput = () => {
    page = 0;
    render();
  };
  el("clear").onclick = () => location.assign("buybacks.html");
  render();
}
el("theme").onclick = () =>
  (document.documentElement.dataset.theme =
    getComputedStyle(document.documentElement).colorScheme === "dark"
      ? "light"
      : "dark");
init().catch((e) => {
  console.error(e);
  el("lab").textContent = "Buyback archive unavailable. Reload to retry.";
});
