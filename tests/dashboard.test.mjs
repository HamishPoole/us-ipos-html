import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import snapshot from "../data/tracker.json" with { type: "json" };

import gics from "../data/gics.json" with { type: "json" };
import successful from "../data/winners.json" with { type: "json" };

test("classification hierarchy matches every issuer and IPO date", () => {
  for (const row of [...snapshot.rows, ...successful.table]) {
    const listing = gics.listings[row.t + "@" + row.d];
    if (!listing) {
      assert.equal(row.classification, "Pending");
      assert.equal(row.gics, "");
      continue;
    }
    assert.equal(row.c, listing.issuer);
    assert.equal(row.classification, listing.source);
    if (listing.source === "Shell") {
      assert.equal(row.gics, "");
      continue;
    }
    assert.match(row.gics, /^\d{8}$/);
    assert.equal(row.gics, listing.code);
    for (const [i, field] of [
      "sec",
      "group",
      "industry",
      "subIndustry",
    ].entries()) {
      assert.ok(row[field]);
      assert.equal(row[field], gics.labels[row.gics.slice(0, 2 * (i + 1))]);
    }
  }
});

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
  async function checkHierarchy() {
    const details = rows.locator("details").first();
    await details.locator("summary").click();
    const codes = await details.locator("code").allTextContents();
    assert.deepEqual(
      codes.map((code) => code.length),
      [2, 4, 6, 8],
    );
    assert.deepEqual(
      await details.locator("dd").allTextContents(),
      codes.map((code) => gics.labels[code]),
    );
    await details.locator("summary").press("Enter");
    assert.equal(await details.locator("dl").isVisible(), false);
  }
  const eligible = snapshot.rows.filter((r) => r.u && r.r6 !== null);
  const winners = eligible.filter((r) => r.r6 > 0);
  await checkCount(snapshot.rows.length);
  await page.locator("#path svg").waitFor();
  await checkHierarchy();
  await page
    .getByLabel("GICS sector", { exact: true })
    .selectOption("Health Care");
  assert.equal(
    await rows.count(),
    snapshot.rows.filter((r) => r.sec === "Health Care").length,
  );
  await page.locator("#q").fill("35201010");
  assert.equal(
    await rows.count(),
    snapshot.rows.filter((r) => r.gics === "35201010").length,
  );
  await page
    .getByRole("link", { name: "Successful IPOs", exact: true })
    .click();
  await checkCount(winners.length);
  await checkHierarchy();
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
  await checkHierarchy();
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
  const latest = snapshot.rows
    .filter((r) => r.p)
    .sort((a, b) => b.d.localeCompare(a.d))[0];
  assert.ok(latest.d > snapshot.rows.find((r) => r.t === "SPCX").d);
  assert.equal(
    await page.locator("#recentList button").first().getAttribute("data-t"),
    latest.t,
  );
  await page.locator("#recentList button").nth(1).click();
  assert.ok(await page.locator("#pick").inputValue());
  await page.getByRole("link", { name: "GICS Treemap" }).click();
  await page.locator(".tile").first().waitFor();
  assert.equal(
    await page.locator(".tile").count(),
    new Set(snapshot.rows.filter((r) => r.gics).map((r) => r.sec)).size,
  );
  await page.selectOption("#period", "r6");
  assert.match(
    await page.locator("#summary").innerText(),
    new RegExp(eligible.filter((r) => r.gics).length + " with returns"),
  );
  const issuer = snapshot.rows.find((r) => r.t === "SPCX");
  await page.selectOption("#year", String(issuer.y));
  for (const n of [2, 4, 6, 8]) {
    await page
      .locator('#groups a[href="#' + issuer.gics.slice(0, n) + '"]')
      .click();
  }
  await page.getByRole("heading", { name: "Companies", exact: true }).waitFor();
  await page.locator("#search").fill(issuer.t);
  assert.equal(await page.locator("#groups a").count(), 1);
  await page.locator("#groups a").first().click();
  await page.locator("#path svg").waitFor();
  assert.equal(await page.locator("#pick").inputValue(), issuer.t);
  assert.deepEqual(errors, []);
});
