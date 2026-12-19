import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { readFileSync } from "node:fs";
import { datedFacts } from "../frontend/fundamentals.ts";

test("Dated financials retain unmodified fields and exclude future filings and proxy data", () => {
  const original = {
    kind: "FY",
    end: "2024-12-31",
    filed: "2025-02-01",
    form: "10-K",
    sales: 5,
    income: 1,
  };
  const records = [
    { ...original, form: "DEF 14A", filed: "2025-02-15", income: 4 },
    original,
    {
      kind: "FY",
      end: original.end,
      filed: "2025-03-10",
      form: "10-K/A",
      income: 0,
    },
  ];
  assert.deepEqual(datedFacts(records, "2025-01-31"), []);
  assert.deepEqual(datedFacts(records, "2025-03-01"), [original]);
  const revised = datedFacts(records, "2025-03-11")[0];
  assert.equal(revised.income, 0);
  assert.equal(revised.sales, 5);
});

test("Data navigation, filters, sources, CSV and replay", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [],
    resources = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => resources.push(r.url()));
  const base = server.resolvedUrls.local[0];
  await page.goto(base);
  // The overview lists pages beyond the tracker under "More pages".
  await page.locator(".nav-more summary").click();
  await page.click('.nav [href="data.html"]');
  const first = page.locator("#table tbody tr").first();
  await first.waitFor();
  assert.ok(!resources.some((x) => x.endsWith("prices.gz")));
  const download = async () => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#download"),
    ]);
    return readFileSync(await file.path(), "utf8");
  };
  assert.ok((await download()).split("\r\n").length > 800);
  await page.fill("#q", "RIVN");
  const cell = async (label) => {
    const k = (
      await page.locator("#table th button").allTextContents()
    ).findIndex((x) => x.startsWith(label));
    assert.ok(k >= 0, label);
    return first.locator("td").nth(k).innerText();
  };
  assert.equal(await cell("Revenue"), "5,387");
  assert.equal(await cell("Diluted EPS"), "-3.07");
  await page.locator("details summary").click();
  await page.selectOption("#metric", "Revenue");
  await page.fill("#min", "5400");
  assert.match(await first.innerText(), /No matching/);
  await page.fill("#min", "5387");
  assert.match(await download(), /"5387"/);
  await first.getByText("2025-12-31").click();
  await page.locator('#table a[href*="sec.gov"]').first().waitFor();
  assert.match(
    await page.locator("#table tbody").innerText(),
    /0001874178-26-000008/,
  );
  async function visit(query) {
    await page.goto(base + "data.html?q=RIVN&" + query);
    await first.waitFor();
    assert.doesNotMatch(await first.innerText(), /NaN|undefined|Infinity/);
  }
  await visit("view=SEC+records&timing=Before+each+IPO");
  for (const row of await page.locator("#table tbody tr").all()) {
    const date = await row.locator("td").nth(3).innerText();
    assert.ok(date === "–" || date < "2021-11-10");
  }
  await visit("view=Cash+flow");
  assert.equal(await cell("Free cash flow"), "-2,489");
  await visit("view=Balance+sheet");
  assert.equal(await cell("Working capital"), "4,396");
  await visit("period=Quarterly&asof=2026-10-28");
  assert.equal(await cell("Period end"), "2026-06-30");
  await visit("period=Quarterly&asof=2026-10-29");
  assert.equal(await cell("Period end"), "2026-09-30");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const view of [
    "Fundamentals",
    "IPO terms",
    "Ritter factors",
    "Ownership",
    "Balance sheet",
    "Cash flow",
    "SEC records",
  ]) {
    await visit("view=" + encodeURIComponent(view));
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      view,
    );
  }
  await visit("view=Fundamentals&range=All+periods");
  assert.ok((await page.locator("#table tbody tr").count()) > 1);
  await page.click("#strategy");
  await page.locator("#lab h2").first().waitFor();
  assert.match(await page.locator("#stamp").innerText(), /\b1 listing\b/i);
  assert.deepEqual(errors, []);
});
