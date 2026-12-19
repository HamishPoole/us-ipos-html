export type Fact = {
  cik: number;
  form: string;
  assets?: number;
  liabilities?: number;
  currentAssets?: number;
  currentLiabilities?: number;
  inventory?: number;
  receivables?: number;
  longDebt?: number;
  equity?: number;
  operating?: number;
  research?: number;
  admin?: number;
  interest?: number;
  capex?: number;
  investing?: number;
  financing?: number;
  depreciation?: number;
  eps?: number;
  filed: string;
  end: string;
  acc: string;
  kind: string;
  shares?: number;
  sales?: number;
  income?: number;
  gross?: number;
  cash?: number;
  flow?: number;
  sbc?: number;
  expenses?: number;
  debt?: number;
  year2?: number;
  year3?: number;
  year4?: number;
  year5?: number;
};
// Comparative disclosures can revise one field while omitting the rest of the period.
export function datedFacts(records: Fact[], date: string) {
  const latest = new Map<string, Fact>();
  for (const a of records
    .filter(
      (a) => a.filed <= date && a.end <= date && !/^(DEF|PRE)/.test(a.form),
    )
    .sort((a, b) => a.filed.localeCompare(b.filed)))
    latest.set(a.kind + a.end, { ...latest.get(a.kind + a.end), ...a });
  return [...latest.values()].sort((a, b) => a.end.localeCompare(b.end));
}
