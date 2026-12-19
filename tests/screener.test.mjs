import { test } from "node:test";
import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium } from "playwright-core";
import { graham, evaluate } from "../frontend/screen-model.ts";
test("Graham rules respect boundaries, AAA yields, absent data and positive earnings", () => {
  const { rules } = graham();
  const s = {
    ey: 10,
    relative: 0.4,
    div: 4,
    eps: 1,
    ptb: 2 / 3,
    pnc: 2 / 3,
    dtb: 0.99,
    current: 2,
    dnc: 1,
    growth: 2,
    drops: 2,
  };
  assert.equal(evaluate(s, rules, 5, 0).match, true);
  assert.equal(evaluate(s, rules, 7, 0).passed, 8);
  assert.equal(evaluate({ ...s, eps: 0, dtb: 1 }, rules, 5, 0).passed, 8);
  const incomplete = evaluate({ ...s, relative: undefined }, rules, 5, 0);
  assert.equal(incomplete.match, false);
  assert.equal(incomplete.missing, 1);
  assert.equal(evaluate(s, [], 5, 0).match, false);
});
test("Build, save, reopen and export a custom screen", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(server.resolvedUrls.local[0]);
  // The overview lists pages beyond the tracker under "More pages".
  await page.locator(".nav-more summary").click();
  await page.getByRole("link", { name: "Screeners" }).click();
  await page.locator("#rules").waitFor();
  assert.equal(await page.locator(".rule").count(), 10);
  await page.selectOption("#preset", "New screen");
  await page.selectOption("#market", "NASDAQ");
  await page.fill('[aria-label="Threshold 1"]', "30");
  await page.click("#add");
  await page.fill("#name", "Two rules");
  await page.click("#save");
  await page.reload();
  await page.selectOption("#preset", "Two rules");
  assert.equal(await page.inputValue("#market"), "NASDAQ");
  assert.equal(await page.inputValue('[aria-label="Threshold 1"]'), "30");
  assert.equal(await page.locator(".rule").count(), 2);
  await page.selectOption("#view", "Matches only");
  await page.locator("[data-stock]").first().click();
  assert.match(await page.locator("#detail").innerText(), /Snapshot/);
  const download = page.waitForEvent("download");
  await page.click("#export");
  assert.equal((await download).suggestedFilename(), "fundamentals.csv");
  await page.click("#toggle");
  assert.equal(await page.isDisabled("#export"), true);

  await page.selectOption("#preset", "SQL screen");
  async function finished() {
    await page.waitForFunction(
      () =>
        document.querySelector("#sqlStatus").textContent !== "Running query…",
    );
    return await page.innerText("#sqlStatus");
  }
  assert.match(await finished(), /SQL rows.*quality/);
  await page.fill(
    "#sql",
    "SELECT market, ticker, roe / pe AS quality FROM stocks WHERE ticker = 'MU' AND market='NASDAQ'",
  );
  await page.click("#runSql");
  assert.match(await finished(), /^1 SQL row/);
  assert.match(await page.innerText("#lab"), /NASDAQ:MU/);
  await page.click("#add");
  await page.selectOption(".metric", "sql:quality");
  await page.fill("#name", "Quality");
  await page.click("#save");
  await page.reload();
  await page.selectOption("#preset", "Quality");
  assert.match(await finished(), /^1 SQL row/);
  assert.equal(await page.inputValue(".metric"), "sql:quality");
  await page.fill("#sql", "DELETE FROM stocks");
  await page.click("#runSql");
  assert.match(await finished(), /Start with SELECT/);
  assert.equal(await page.isDisabled("#export"), true);
  await page.fill("#sql", "WHERE market = 'ASX' LIMIT 3");
  await page.click("#runSql");
  assert.match(await finished(), /^3 SQL rows/);
  assert.equal(await page.isDisabled("#save"), true);
});
