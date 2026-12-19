export type Num = number | null;
export type Action = [
  date: string,
  listing: string,
  firm: string,
  from: string | null,
  to: string | null,
  code: string,
  prior: Num,
  target: Num,
  source: number,
];
export type Revision = [
  string,
  string,
  string,
  string,
  Num,
  Num,
  Num,
  Num,
  Num,
  Num,
  Num,
  Num,
];
export type Book = {
  health?: {
    built: string;
    eps: string;
    asx?: {
      checked: string;
      latest: string | null;
      skipped: number;
      failed: number;
      pending: number;
    };
    us?: {
      checked: string;
      attempted?: number;
      updated?: number;
      empty?: number;
      errors?: number;
      stopped: string | null;
    };
  } | null;
  events: Action[];
  sources: string[];
  checked: Record<string, string>;
  estimates: Revision[];
  names: Record<string, [string, string]>;
};
export const move = (a: Num, b: Num) =>
  a != null && a !== 0 && b != null ? (b - a) / Math.abs(a) : null;
export const label = (a: Action) => {
  const change = move(a[6], a[7]);
  switch (a[5]) {
    case "down":
      return "Downgrade";
    case "up":
      return "Upgrade";
    case "init":
      return "Initiated";
    case "resume":
      return "Resumed";
    case "drop":
      return "Dropped";
    default:
      return change != null && change < 0
        ? "Target cut"
        : change != null && change > 0
          ? "Target raised"
          : a[3] && a[4] && a[3] !== a[4]
            ? "Rating change"
            : "Reiterated";
  }
};
export const negative = (a: Action) =>
  a[5] === "down" || (move(a[6], a[7]) ?? 0) < 0;
export function clustered(events: Action[], days = 7) {
  const counts = new Map<Action, number>();
  const recent = new Map<string, { day: number; firm: string }[]>();
  for (const a of [...events].sort((x, y) => x[0].localeCompare(y[0]))) {
    if (!negative(a)) continue;
    const day = Date.parse(a[0]) / 86400000;
    const group = (recent.get(a[1]) ?? []).filter((x) => day - x.day < days);
    group.push({ day, firm: a[2].toLowerCase().replace(/[^a-z0-9]/g, "") });
    recent.set(a[1], group);
    counts.set(a, new Set(group.map((x) => x.firm)).size);
  }
  // All reports for the same calendar day share the closing count.
  const closing = new Map<string, number>();
  for (const [a, n] of counts) closing.set(a[0] + a[1], n);
  for (const a of counts.keys()) counts.set(a, closing.get(a[0] + a[1])!);
  return counts;
}
export function filterAction(
  a: Action,
  mode: string,
  threshold: number,
  count: number,
) {
  const d = move(a[6], a[7]);
  const cut = d != null && d < 0 && -d * 100 + 1e-9 >= threshold;
  switch (mode) {
    case "Risk watch":
      return a[5] === "down" || cut || count >= 2;
    case "Downgrades":
      return a[5] === "down";
    case "Target cuts":
      return cut;
    case "Multiple brokers":
      return count >= 2;
    case "Upgrades":
      return a[5] === "up";
    case "Target raises":
      return (d ?? 0) > 0;
    case "Initiations":
      return a[5] === "init";
    default:
      return true;
  }
}

export const columns = [
  "date",
  "listing",
  "broker",
  "prior_rating",
  "rating",
  "action",
  "prior_target",
  "target",
  "source",
];
export type Imported = { action: Action; url: string };
export function parseFeed(text: string, names: Book["names"]) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  function parse(line: string) {
    const fields: string[] = [];
    let value = "",
      quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          value += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        fields.push(value.trim());
        value = "";
      } else value += ch;
    }
    if (quoted) throw Error("Unclosed CSV quote.");
    return [...fields, value.trim()];
  }
  if (parse(lines[0]).join(",") !== columns.join(",") || lines.length < 2)
    throw Error("Use the template headers and include at least one report.");
  return lines.slice(1).map((line, i): Imported => {
    const row = parse(line);
    const [day, key, firm, old, rating, kind, prior, target, url] = row;
    if (
      row.length !== 9 ||
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day ||
      !Object.hasOwn(names, key) ||
      !firm ||
      !["down", "up", "main", "reit", "init", "drop", "resume"].includes(
        kind,
      ) ||
      ![prior, target].every(
        (s) => !s || (Number.isFinite(Number(s)) && Number(s) > 0),
      ) ||
      !/^https:\/\/[^/\s]+\//.test(url)
    )
      throw Error(
        "Check date, listing, broker, action, targets and HTTPS source on row " +
          (i + 2) +
          ".",
      );
    return {
      action: [
        day,
        key,
        firm,
        old || null,
        rating || null,
        kind,
        prior ? Number(prior) : null,
        target ? Number(target) : null,
        0,
      ],
      url: new URL(url).href,
    };
  });
}
export const identity = (a: Action) =>
  JSON.stringify([a[0], a[1], a[2].trim().toLowerCase(), a[5]]);

export function feedStatus(health: Book["health"], now = Date.now()) {
  if (!health) return "Refresh history unavailable";
  const { asx, us, eps } = health;
  const dated = (stamp?: string | null) =>
    !stamp
      ? "unavailable"
      : stamp.slice(0, 10) +
        (now - Date.parse(stamp) > 4 * 86400000 ? " (stale)" : "");
  const lines = ["ASX latest report " + dated(asx?.latest)];
  if (asx?.failed) lines.push("ASX refresh incomplete");
  if (asx?.pending) lines.push(asx.pending + " ASX reports pending");
  if (asx?.skipped) lines.push(asx.skipped + " ASX rows skipped");
  lines.push("US batch " + dated(us?.checked));
  if (us?.attempted != null)
    lines.push(
      `${us.updated}/${us.attempted} US feeds updated, ${us.empty} empty, ${us.errors} errors`,
    );
  if (us?.stopped) lines.push("US stopped — " + us.stopped);
  lines.push("EPS snapshot " + dated(eps));
  return lines.join(" · ");
}
