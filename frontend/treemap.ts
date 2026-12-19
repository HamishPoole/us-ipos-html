import {included} from "./cohort";
import researchUrl from "../data/research.json?url";
import { enrich, outcome, numeric, type Dataset } from "./research-model";
let evidence: Dataset | undefined;
function observation(row: Row, metric: string) {
  if (metric === "concentration") return 1;
  if (row.t === "ACDC") return null;
  if (metric === "r6" && !row.u) return null;
  if (["r1", "r3", "r6", "r12", "r36", "si"].includes(metric))
    return row[metric as "r1" | "r3" | "r6" | "r12" | "r36" | "si"];
  const e = evidence?.rows[row.t + "@" + row.d];
  if (!e || !evidence) return null;
  const item = enrich(row, e, evidence.monthly);
  if (metric === "margin") return item.margin;
  if (metric === "revision") return item.revision;
  if (metric === "excess")
    return outcome(item, 2, "First close", "Market excess");
  return metric === "pop" ? e.pop : e.r60;
}
import { $, esc, median, pct } from "./charts";
import snapshotUrl from "../data/tracker.json?url";

const response = await fetch(snapshotUrl);
if (!response.ok) throw new Error(response.statusText);
const data: typeof import("../data/tracker.json") = await response.json();
type Row = (typeof data.rows)[number];
type Group = {
  name: string;
  code: string;
  rows: Row[];
  count: number;
  value: number | null;
  href: string;
};
const levels = ["sec", "group", "industry", "subIndustry", "t"] as const;
const headings = [
  "Sectors",
  "Industry groups",
  "Industries",
  "Sub-industries",
  "Companies",
];
const classified = data.rows.filter((r) => r.gics && included(r.t));
$("#asOf").textContent = "US equities · Prices through " + data.cutoff;
for (const year of [...new Set(classified.map((r) => r.y))].sort().reverse()) {
  $("#year").append(new Option(String(year), String(year)));
}
const shells = data.rows.filter((r) => r.classification === "Shell").length;
$("#coverage").textContent =
  `${classified.length} classified IPOs, including ${classified.filter((r) => r.classification === "Inferred").length} inferred. Excluded from the map · ${shells} shells and ${data.rows.length - classified.length - shells} pending classifications. Returns use available observations only.`;
function colour(value: number | null) {
  if (value === null) return "#767980";
  const end = value < 0 ? "#af3437" : "#007660";
  return `color-mix(in srgb, ${end} ${Math.min(100, Math.abs(value) * 200)}%, #394958)`;
}

function describe(group: Group) {
  return `${group.name} · ${group.rows.length} IPOs · ${group.count} with data · ${pct(group.value)}`;
}

// Partition at the nearest half-weight along the longer side of each rectangle.
function layout(
  groups: Group[],
  left: number,
  top: number,
  width: number,
  height: number,
) {
  if (!groups.length) return;
  if (groups.length === 1) {
    const group = groups[0];
    const tile = document.createElement("a");
    tile.className = "tile";
    tile.href = group.href;
    tile.title = describe(group);
    tile.setAttribute("aria-label", tile.title);
    Object.assign(tile.style, {
      left: left + "px",
      top: top + "px",
      width: width + "px",
      height: height + "px",
      background: colour(group.value),
      textDecoration: "none",
    });
    tile.innerHTML = `<span>${esc(group.name)}</span><strong>${pct(group.value)}</strong><small>${group.rows.length} IPOs</small>`;
    const show = () => ($("#detail").textContent = tile.title);
    tile.addEventListener("pointerenter", show);
    tile.addEventListener("focus", show);
    $("#map").append(tile);
    return;
  }
  const total = groups.reduce((sum, g) => sum + g.rows.length, 0);
  let split = 1,
    weight = groups[0].rows.length;
  while (
    split < groups.length - 1 &&
    Math.abs(weight + groups[split].rows.length - total / 2) <
      Math.abs(weight - total / 2)
  ) {
    weight += groups[split++].rows.length;
  }
  const horizontal = width >= height;
  const dx = horizontal ? (width * weight) / total : 0;
  const dy = horizontal ? 0 : (height * weight) / total;
  layout(groups.slice(0, split), left, top, dx || width, dy || height);
  layout(groups.slice(split), left + dx, top + dy, width - dx, height - dy);
}

let groups: Group[] = [];
function draw() {
  const map = $("#map");
  map.replaceChildren();
  layout(groups, 0, 0, map.clientWidth, map.clientHeight);
}
function showList() {
  const query = $("#search").value.trim().toLowerCase();
  const matches = groups.filter(
    (g) =>
      g.name.toLowerCase().includes(query) ||
      g.rows.some(
        (r) =>
          r.t.toLowerCase().includes(query) ||
          r.c.toLowerCase().includes(query),
      ),
  );
  $("#groups").innerHTML =
    matches
      .map(
        (g) =>
          `<tr><td><a href="${esc(g.href)}">${esc(g.name)}</a></td><td>${g.rows.length}</td><td>${g.count}</td><td>${pct(g.value)}</td></tr>`,
      )
      .join("") || '<tr><td colspan="4">No matching groups</td></tr>';
}
function render() {
  const prefix = location.hash.slice(1);
  const example = classified.find((r) => r.gics.startsWith(prefix));
  if (!example || !/^([0-9]{2}){0,4}$/.test(prefix)) {
    location.hash = "";
    return;
  }
  const depth = prefix.length / 2;
  const trail = ['<a href="#">All sectors</a>'];
  for (let i = 0; i < depth; i++) {
    trail.push(
      `<a href="#${prefix.slice(0, 2 * i + 2)}">${esc(example[levels[i]])}</a>`,
    );
  }
  $("#trail").innerHTML = trail.join(" › ");
  $("#heading").textContent = headings[depth];
  const year = $("#year").value;
  const period = $("#period").value;
  const isReturn = !["margin", "revision", "concentration"].includes(period);
  $("#withData").textContent = isReturn ? "With returns" : "With data";
  $("#measure").textContent =
    period === "concentration"
      ? "Share of listings"
      : isReturn
        ? "Median return"
        : "Median";

  const rows = classified.filter(
    (r) => r.gics.startsWith(prefix) && (!year || String(r.y) === year),
  );
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const code = depth === 4 ? row.t : row.gics.slice(0, prefix.length + 2);
    const bucket = buckets.get(code) ?? [];
    bucket.push(row);
    buckets.set(code, bucket);
  }
  const totalRows = rows.length;
  groups = Array.from(buckets, ([code, rows]) => {
    const first = rows[0];
    const values = rows.map((r) => observation(r, period)).filter(numeric);
    const name = depth === 4 ? first.t + " · " + first.c : first[levels[depth]];
    const href =
      depth === 4
        ? "index.html?ticker=" +
          encodeURIComponent(first.t) +
          (first.p ? "#pathLegend" : "#tableTitle")
        : "#" + code;
    return {
      code,
      name,
      rows,
      href,
      count: values.length,
      value:
        period === "concentration" ? rows.length / totalRows : median(values),
    };
  }).sort(
    (a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name),
  );
  $("#summary").textContent =
    `${rows.length} IPOs · ${groups.reduce((n, g) => n + g.count, 0)} with ${isReturn ? "returns" : "data"} · ${groups.length} ${headings[depth].toLowerCase()}`;
  $("#detail").textContent = rows.length
    ? "Use the list below to open smaller tiles."
    : "No IPOs in this year. Choose another year or return to all sectors.";
  $("#search").value = "";
  draw();
  showList();
}
$("#theme").onclick = () => {
  const root = document.documentElement;
  root.dataset.theme =
    getComputedStyle(root).colorScheme === "dark" ? "light" : "dark";
};
$("#year").onchange = render;
$("#period").onchange = async () => {
  if (
    !evidence &&
    ["r60", "pop", "revision", "margin", "excess"].includes($("#period").value)
  ) {
    const response = await fetch(researchUrl);
    if (!response.ok) {
      $("#detail").textContent = "Unable to load research data";
      return;
    }
    evidence = await response.json();
  }
  render();
};
$("#search").oninput = showList;
window.addEventListener("hashchange", render);
new ResizeObserver(draw).observe($("#map"));
render();
