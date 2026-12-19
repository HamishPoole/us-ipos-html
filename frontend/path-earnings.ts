import { json } from "./archive";
import { esc, median } from "./charts";
import "../assets/path-earnings.css";
type Fact = {
  label: string;
  accessions?: string[];
  filed: string;
  income?: number;
  operating?: number;
  sales?: number;
};
type Input = {
  start: number;
  releases?: [string, string, string][];
  shares: number | null;
  shareSource?: string;
  shareUpdates?: [string, number, string][];
  known: string;
  closes: (number | null)[];
  changes: [number, Fact | null][];
};
type Book = { dates: string[]; stocks: Record<string, Input> };
type Listing = { t: string; d: string; p?: (number | null)[] | null };
let archive: Promise<Book> | undefined;
const format = (n: number | null, ratio = true) =>
  n == null
    ? "–"
    : n.toLocaleString("en-US", { maximumFractionDigits: 2 }) +
      (ratio ? "×" : "%");
function at(book: Book, row: Listing, i: number) {
  const path = book.stocks[row.t + "@" + row.d];
  const day = path && book.dates[path.start + i];
  const close = path?.closes[i];
  let fact: Fact | null = null;
  if (day && close && row.p?.[i] != null) {
    for (const [session, f] of path.changes) {
      if (session > i) break;
      fact = f;
    }
  }
  let shares = day && day >= path.known ? path.shares : null;
  let shareSource = path?.shareSource;
  for (const [filed, count, acc] of path?.shareUpdates ?? []) {
    if (!day || filed > day) break;
    shares = count;
    shareSource = "SEC shares · " + filed + " · " + acc;
  }
  const cap = shares && close ? shares * close : null;
  const income = fact?.income,
    sales = fact?.sales;
  return {
    day,
    fact,
    cap,
    shares,
    shareSource: shares ? shareSource : null,
    loss: income != null && income <= 0,
    values: [
      cap && income != null && income > 0 ? cap / income : null,
      cap && income != null ? (100 * income) / cap : null,
      cap && sales && sales > 0 ? cap / sales : null,
      sales && sales > 0 && income != null ? (100 * income) / sales : null,
    ],
  };
}
function load() {
  return (archive ??= json<Book>("./lab/path-earnings.gz", true).catch((e) => {
    archive = undefined;
    throw e;
  }));
}
export async function betterPeers(
  row: Listing,
  pool: Listing[],
  choice: string,
) {
  const book = await load();
  const keys = choice === "all" ? [0, 1, 2, 3] : [Number(choice)];
  return (row.p ?? []).map((_, i) => {
    const own = at(book, row, i).values;
    if (keys.some((k) => own[k] == null)) return null;
    return new Set(
      pool.filter((p) => {
        const other = at(book, p, i).values;
        return keys.every(
          (k) =>
            other[k] != null &&
            (k % 2 ? other[k]! > own[k]! : other[k]! < own[k]!),
        );
      }),
    );
  });
}
export async function earningsBox(
  row: Listing,
  session: number,
  groups: { title: string; name: string; peers: Listing[] }[],
) {
  const book = await load();
  const own = at(book, row, session);
  const path = book.stocks[row.t + "@" + row.d];
  const observed =
    own.day && row.p?.[session] != null && path.closes[session] != null;
  const release = path?.releases?.filter(([date]) => date <= own.day).pop();
  const million = (n?: number | null) =>
    n == null
      ? "–"
      : (n < 0 ? "−" : "") +
        "$" +
        Math.abs(n).toLocaleString("en-US", {
          maximumFractionDigits: Math.abs(n) < 1 ? 4 : 2,
        }) +
        "m";
  const vendor = own.fact?.label.startsWith("EODHD");
  const summary = observed
    ? `<div class="path-amounts"><span>Revenue <strong>${million(own.fact?.sales)}</strong></span><span>Net income <strong>${million(own.fact?.income)}</strong></span><span>Est. market cap <strong>${million(own.cap)}</strong></span></div>`
    : "";
  const rows = groups.map((g) => {
    const data = g.peers.map((p) => at(book, p, session));
    const cols = own.values.map((_, j) =>
      data.map((x) => x.values[j]).filter((x) => x != null),
    );
    return { ...g, cols };
  });
  function cells(v: (number | null)[], counts?: number[]) {
    return v
      .map(
        (n, j) =>
          `<td>${j === 0 && !counts && own.loss ? "N/M" : format(n, j === 0 || j === 2)}${counts && counts[j] ? ` <small>(${counts[j]})</small>` : ""}</td>`,
      )
      .join("");
  }
  const basis = !observed
    ? "No close for this session. Peer figures only."
    : own.fact
      ? `${esc(own.fact.label)} · Filed ${esc(own.fact.filed)}`
      : "No dated earnings available by this session";
  return `<div class="earnings"><b>Earnings ratios relative to peers</b>
 <div>${session === 0 ? "Listing-day close" : session + " session" + (session === 1 ? "" : "s") + " since IPO"}${observed ? " · " + own.day : ""}</div>
 ${summary}
 <table><thead><tr><th>IPO / peers</th><th>P/E</th><th>Yield</th><th>P/S</th><th>Net margin</th></tr></thead>
 <tbody><tr><th>${esc(row.t)}</th>${cells(own.values)}</tr>
 ${rows
   .map(
     (g) =>
       `<tr><th>${esc(g.title.replace("GICS ", ""))}</th>${cells(
         g.cols.map(median),
         g.cols.map((c) => c.length),
       )}</tr>`,
   )
   .join("")}
 </tbody></table>
 <div>${basis}</div>
 ${
   observed
     ? `<small>${vendor ? "Vendor history may include revisions" : own.fact?.accessions?.length ? "SEC " + esc(own.fact.accessions.join(", ")) : ""}
 <div>${own.shareSource && own.shares ? own.shares.toLocaleString("en-US", { maximumFractionDigits: 3 }) + "m shares · " + esc(own.shareSource) : "Share count unavailable · valuation ratios omitted"}</div></small>`
     : ""
 }
 ${release && (!own.fact || release[0] > own.fact.filed) ? `<div>Results filing · ${esc(release[1])} · ${esc(release[0])} · Figures pending verification</div>` : ""}
 ${own.loss ? "<div>N/M · No positive earnings</div>" : ""}
 <small>Peer medians (count) · Yield = earnings yield · – unavailable</small></div>`;
}
