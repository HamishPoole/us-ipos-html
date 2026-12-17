import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import snapshot from "../data/tracker.json" with { type: "json" };

test("dashboard navigation, cohorts and interactive charts", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(server.resolvedUrls.local[0]);
  const rows = page.locator("#tbl tbody tr");
  async function checkCount(n) {
    await page
      .getByText(n + " IPOs", { exact: true })
      .first()
      .waitFor({ timeout: 5000 });
    assert.equal(await rows.count(), n);
  }
  const eligible = snapshot.rows.filter((r) => r.u && r.r6 !== null);
  const winners = eligible.filter((r) => r.r6 > 0);
  await checkCount(snapshot.rows.length);
  await page.locator("#path svg").waitFor();
  await page
    .getByRole("link", { name: "Successful IPOs", exact: true })
    .click();
  await checkCount(winners.length);
  const prices = new Set(
    eligible.map((r) => r.of).filter((price) => price > 0),
  );
  assert.equal(
    await page.locator("#offerChart circle[fill-opacity]").count(),
    prices.size,
  );
  const peak = page.locator("#offerPeak");
  const medium = await peak.innerText();
  console.log(medium);
  assert.match(medium, /95% interval/);
  await page.selectOption("#smoothing", "0.10");
  assert.notEqual(await peak.innerText(), medium);
  await page.selectOption("#smoothing", "0.15");
  assert.equal(await peak.innerText(), medium);
  await page.getByRole("link", { name: "Unsuccessful IPOs" }).click();
  const unsuccessful = eligible.filter((r) => r.r6 <= 0);
  await checkCount(unsuccessful.length);
  const tickers = await rows.evaluateAll((nodes) =>
    nodes.map((n) => n.dataset.t),
  );
  assert.deepEqual([...tickers].sort(), unsuccessful.map((r) => r.t).sort());
  await rows.first().click();
  assert.equal(await page.locator("#pick").inputValue(), tickers[0]);
  await page.locator("#q").fill("no such ticker");
  assert.equal(await rows.count(), 0);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.locator("#theme").click();
  assert.equal(await page.locator("#path svg").count(), 1);
  await page.getByRole("link", { name: "Overview" }).click();
  await checkCount(snapshot.rows.length);
  assert.deepEqual(errors, []);
});
