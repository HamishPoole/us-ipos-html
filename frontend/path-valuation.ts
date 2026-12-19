// Ranks IPOs by how expensive they were against their GICS peers at the same
// trading age, for the "Jump to most undervalued / overvalued" buttons.
//
// The ratios come from the price chart's earnings archive and follow at() in
// path-earnings.ts, so a pick matches the chart's hover box at that session.
import { json } from "./archive";

type Fact = { income?: number; sales?: number; label?: string };
type Input = {
  start: number;
  shares: number | null;
  shareUpdates?: [string, number, string][];
  known: string;
  closes: (number | null)[];
  changes: [number, Fact | null][];
};
type Book = { dates: string[]; stocks: Record<string, Input> };
export type Listing = {
  t: string;
  d: string;
  p?: (number | null)[] | null;
  gics: string;
  sec: string;
  group: string;
  industry: string;
  subIndustry: string;
};
type Ratios = {
  pe: number | null;
  ey: number | null;
  ps: number | null;
  basis: string;
};

let archive: Promise<Book> | undefined;
const load = () =>
  (archive ??= json<Book>("./lab/path-earnings.gz", true).catch((e) => {
    archive = undefined;
    throw e;
  }));

/** P/E, earnings yield (%) and P/S at session i, as in at() in path-earnings.ts. */
function ratios(book: Book, row: Listing, i: number): Ratios | null {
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
  const cap = shares ? shares * close : null,
    income = fact?.income,
    sales = fact?.sales;
  // Values this far out are almost always unit or extraction errors.
  const within = (v: number | null, limit: number) =>
    v != null && Math.abs(v) <= limit ? v : null;
  const ps = cap && sales && sales > 0 ? cap / sales : null;
  return {
    pe: within(cap && income != null && income > 0 ? cap / income : null, 1000),
    ey: within(cap && income != null ? (100 * income) / cap : null, 200),
    ps: ps != null && ps >= 0.01 ? within(ps, 1000) : null,
    basis: fact?.label ?? "",
  };
}

/**
 * Each ratio scored so that higher means more expensive. Multiples compare on
 * a log scale; earnings yield (which covers loss-makers) by its negative. The
 * floor stops a tightly clustered peer group from inflating every difference.
 */
export const METRICS = {
  ps: { name: "price-to-sales", unit: "×", score: Math.log, floor: 0.25 },
  ey: {
    name: "earnings yield",
    unit: "%",
    score: (v: number) => -v,
    floor: 2.5,
  },
  pe: { name: "P/E", unit: "×", score: Math.log, floor: 0.25 },
} as const;
type Metric = keyof typeof METRICS;
const LEVELS = [
  [8, "subIndustry", "GICS sub-industry"],
  [6, "industry", "GICS industry"],
  [4, "group", "GICS industry group"],
  [2, "sec", "GICS sector"],
] as const;
/** Fewest peers with the ratio at that session for a comparison to count. */
export const MIN_PEERS = 5;

export type Ranked = {
  row: Listing;
  score: number;
  metric: Metric;
  value: number;
  median: number;
  peers: number;
  level: string;
  bucket: string;
  basis: string;
};
const middle = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b),
    h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

/**
 * Scores every candidate with a close at `session` against peers at the same
 * session. The peer bucket is the narrowest GICS level where some ratio has at
 * least MIN_PEERS peers; within it, the ratio with the most peer data is used.
 * Returned from cheapest (most undervalued) to most expensive.
 */
export async function rankValuations(
  candidates: Listing[],
  pool: Listing[],
  session: number,
) {
  const book = await load();
  const at = new Map<Listing, Ratios | null>();
  for (const row of new Set([...candidates, ...pool]))
    at.set(row, ratios(book, row, session));
  const out: Ranked[] = [];
  for (const row of candidates) {
    const own = at.get(row);
    if (!own || !row.gics) continue;
    for (const [digits, field, level] of LEVELS) {
      const code = row.gics.slice(0, digits);
      const peers = pool.filter(
        (p) => p.t !== row.t && p.gics.startsWith(code) && at.get(p),
      );
      const values = (m: Metric) =>
        peers.map((p) => at.get(p)![m]).filter((v): v is number => v != null);
      // Most peer data first; ties go to the order of METRICS.
      const choice = (Object.keys(METRICS) as Metric[])
        .filter((m) => own[m] != null && values(m).length >= MIN_PEERS)
        .sort((a, b) => values(b).length - values(a).length)[0];
      if (!choice) continue;
      const { score, floor } = METRICS[choice];
      const raw = values(choice),
        scored = raw.map(score),
        centre = middle(scored),
        spread = 1.4826 * middle(scored.map((v) => Math.abs(v - centre)));
      out.push({
        row,
        score: (score(own[choice]!) - centre) / Math.max(spread, floor),
        metric: choice,
        value: own[choice]!,
        median: middle(raw),
        peers: raw.length,
        level,
        bucket: row[field],
        basis: own.basis,
      });
      break;
    }
  }
  return out.sort((a, b) => a.score - b.score);
}
