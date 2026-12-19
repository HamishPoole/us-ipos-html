// Ranks IPOs with Joel Greenblatt's magic formula for the "Jump to most
// undervalued / overvalued" buttons, at the same trading age for every IPO.
//
//   Earnings yield    = EBIT ÷ enterprise value
//   Return on capital = EBIT ÷ (net working capital + net fixed assets)
//
// Each IPO is ranked on both (1 = highest) and the two ranks are added: the
// lowest sum is the most undervalued, the highest the most overvalued.
//
// Market value follows at() in path-earnings.ts (shares × the session close),
// so it matches the price chart's hover box. EBIT is operating income: the
// chart's dated figures first, then the latest SEC annual report filed by that
// session. Balance-sheet items come from the latest SEC balance sheet filed by
// then. The filings carry no net fixed assets, so capital is approximated as
// total assets − cash − current liabilities, which also counts intangibles.
import { json } from "./archive";

type Fact = { operating?: number; label?: string };
type Input = {
  start: number;
  shares: number | null;
  shareUpdates?: [string, number, string][];
  known: string;
  closes: (number | null)[];
  changes: [number, Fact | null][];
};
type Book = { dates: string[]; stocks: Record<string, Input> };
type Filing = {
  kind: string;
  end: string;
  filed: string;
  form: string;
  operating?: number;
  assets?: number;
  cash?: number;
  currentLiabilities?: number;
  debt?: number;
  longDebt?: number;
};
export type Listing = {
  t: string;
  d: string;
  sec: string;
  p?: (number | null)[] | null;
};

/** Greenblatt leaves out financial firms, utilities and the smallest companies. */
export const EXCLUDED_SECTORS = ["Financials", "Utilities"];
export const MIN_CAP = 50; // US$ millions

let archives: Promise<[Book, Record<string, Filing[]>]> | undefined;
const load = () =>
  (archives ??= Promise.all([
    json<Book>("./lab/path-earnings.gz", true),
    json<Record<string, Filing[]>>("./lab/financials.gz", true),
  ]).catch((e) => {
    archives = undefined;
    throw e;
  }));

const latest = (filings: Filing[], ok: (f: Filing) => boolean) =>
  filings
    .filter(ok)
    .sort(
      (a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed),
    )
    .pop();

type Inputs = {
  ebit: number;
  ev: number;
  capital: number;
  ebitBasis: string;
  balanceBasis: string;
};
/** The formula's inputs at session i, in US$ millions, or null if any is missing. */
function inputs(
  book: Book,
  filings: Filing[],
  row: Listing,
  i: number,
): Inputs | null {
  const path = book.stocks[row.t + "@" + row.d];
  const day = path && book.dates[path.start + i];
  const close = path?.closes[i];
  if (!day || !close || row.p?.[i] == null) return null;
  let fact: Fact | null = null;
  for (const [session, f] of path.changes) {
    if (session > i) break;
    fact = f;
  }
  let shares = day >= path.known ? path.shares : null;
  for (const [filed, count] of path.shareUpdates ?? []) {
    if (filed > day) break;
    shares = count;
  }
  const cap = shares ? shares * close : null;
  if (!cap || cap < MIN_CAP) return null;
  const annual = latest(
    filings,
    (f) => f.kind === "FY" && f.filed <= day && f.operating != null,
  );
  const ebit = fact?.operating ?? annual?.operating;
  const balance = latest(
    filings,
    (f) =>
      f.kind === "Balance" &&
      f.filed <= day &&
      f.assets != null &&
      f.currentLiabilities != null,
  );
  if (ebit == null || !balance) return null;
  const cash = balance.cash ?? 0;
  const ev = cap + (balance.debt ?? 0) + (balance.longDebt ?? 0) - cash;
  const capital = balance.assets! - cash - balance.currentLiabilities!;
  if (ev <= 0 || capital <= 0) return null;
  return {
    ebit,
    ev,
    capital,
    ebitBasis:
      fact?.operating != null
        ? (fact.label ?? "")
        : `${annual!.form} for ${annual!.end}`,
    balanceBasis: `${balance.form} balance sheet at ${balance.end}, filed ${balance.filed}`,
  };
}

export type Ranked = Inputs & {
  row: Listing;
  earningsYield: number;
  returnOnCapital: number;
  yieldRank: number;
  capitalRank: number;
  combined: number;
};

/** Candidates with every input at `session`, from most undervalued to most overvalued. */
export async function rankValuations(
  candidates: Listing[],
  session: number,
): Promise<Ranked[]> {
  const [book, financials] = await load();
  const scored: Ranked[] = [];
  for (const row of candidates) {
    if (EXCLUDED_SECTORS.includes(row.sec)) continue;
    const data = inputs(book, financials[row.t] ?? [], row, session);
    if (data)
      scored.push({
        ...data,
        row,
        earningsYield: data.ebit / data.ev,
        returnOnCapital: data.ebit / data.capital,
        yieldRank: 0,
        capitalRank: 0,
        combined: 0,
      });
  }
  const rank = (key: "earningsYield" | "returnOnCapital") =>
    new Map(
      [...scored].sort((a, b) => b[key] - a[key]).map((x, i) => [x, i + 1]),
    );
  const byYield = rank("earningsYield"),
    byCapital = rank("returnOnCapital");
  for (const x of scored) {
    x.yieldRank = byYield.get(x)!;
    x.capitalRank = byCapital.get(x)!;
    x.combined = x.yieldRank + x.capitalRank;
  }
  // Ties on the combined rank go to the higher earnings yield.
  return scored.sort(
    (a, b) => a.combined - b.combined || b.earningsYield - a.earningsYield,
  );
}
