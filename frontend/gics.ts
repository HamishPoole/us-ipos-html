import {included} from "./cohort";
import { esc } from "./charts";

const levels = [
  ["sec", "GICS sector"],
  ["group", "Industry group"],
  ["industry", "Industry"],
  ["subIndustry", "Sub-industry"],
] as const;
const classificationColumns = [
  ...levels,
  ["gics", "GICS code"],
  ["classification", "Source"],
] as const;
type Key = (typeof classificationColumns)[number][0];
type Listing = Record<Key, string> & { t: string; c: string };

export function listingFilter(rows: Listing[], render: () => void) {
  const filters = document.querySelector(".filters")!;
  const controls = new Map<Key, HTMLSelectElement>();
  function update() {
    let candidates = rows;
    for (const [key, select] of controls) {
      const selected = select.value;
      const choices = [
        ...new Set(candidates.map((row) => row[key]).filter(Boolean)),
      ].sort();
      select.options.length = 1;
      for (const choice of choices) select.add(new Option(choice, choice));
      if (choices.includes(selected)) {
        select.value = selected;
        candidates = candidates.filter((row) => row[key] === selected);
      }
    }
  }
  for (const [key, label] of classificationColumns) {
    if (key === "gics") continue;
    const control = document.createElement("select");
    control.setAttribute("aria-label", label);
    control.add(new Option(label + " · All", ""));
    controls.set(key, control);
    control.addEventListener("change", () => {
      update();
      render();
    });
    // A page with a "More filters" panel keeps only the sector in the main row.
    const more = filters.querySelector(".more-filters");
    if (more && key !== "sec") more.appendChild(control);
    else filters.insertBefore(control, more?.closest("details") ?? null);
  }
  update();
  return (row: Listing, q: string) => {
    if(!included(row.t))return false;
    for (const [key, select] of controls) {
      if (select.value && row[key] !== select.value) return false;
    }
    return (
      !q ||
      [row.t, row.c, ...classificationColumns.map(([key]) => row[key])].some(
        (value) => value.toLowerCase().includes(q),
      )
    );
  };
}

export function sectorCell(row: Listing) {
  if (!row.gics) return `<td class="l na">${esc(row.sec)}</td>`;
  const hierarchy = levels
    .map(([key, label], index) => {
      const code = row.gics.slice(0, 2 * (index + 1));
      return `<dt>${label} <code>${esc(code)}</code></dt><dd>${esc(row[key])}</dd>`;
    })
    .join("");
  return `<td class="l gics"><details><summary>${esc(row.sec)}${row.classification === "Inferred" ? ' <span class="chip" title="No vendor classification: sector inferred from the business description">Inferred</span>' : ""}</summary>
    <dl>${hierarchy}</dl><small>Source · ${esc(row.classification)}</small></details></td>`;
}
