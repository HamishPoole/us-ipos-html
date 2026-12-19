import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { readdirSync, statSync } from "node:fs";

test("Lab archives are separate and all research views work", async (t) => {
  const sizes = readdirSync("dist/lab").map(
    (name) => statSync("dist/lab/" + name).size,
  );
  console.log(
    "Additional lab data bytes",
    sizes.reduce((a, b) => a + b, 0),
  );
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [],
    archives = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error" && !e.location().url.endsWith("/favicon.ico"))
      errors.push(e.text().slice(0, 250));
  });
  page.on("request", (r) => {
    if (r.url().includes("/lab/")) archives.push(r.url());
  });
  const base = server.resolvedUrls.local[0];
  await page.goto(base);
  assert.equal(archives.length, 0);
  async function check(path) {
    await page.goto(base + path);
    await page.waitForFunction(() => {
      const l = document.querySelector("#lab");
      return (
        l && (l.querySelector("h2") || l.innerText.includes("unavailable"))
      );
    });
    const body = await page.locator("#lab").innerText();
    assert.doesNotMatch(
      body,
      /Research data unavailable|NaN|undefined|Infinity/,
      path + " " + body.slice(0, 190) + " " + errors.join(),
    );
    assert.deepEqual(errors, []);
    return body;
  }
  for (const name of ["strategy", "company", "backtesting"]) {
    const path = name + ".html";
    await check(path);
    if (name === "strategy") {
      assert.ok(archives.every((x) => x.endsWith("prices.gz")));
      await page.locator("[data-basket]").first().click();
      assert.ok(await page.locator("#selection a").count());
    }
    const views = await page
      .locator("select[name=view] option")
      .allTextContents();
    for (const v of views.slice(1))
      await check(path + "?view=" + encodeURIComponent(v));
  }
  await check("strategy.html?view=Distribution");
  const bounds = await page.locator("#brush").boundingBox();
  await page.mouse.move(bounds.x + 220, bounds.y + 175);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 220, bounds.y + 335);
  await page.mouse.up();
  assert.ok((await page.locator("#selection a").count()) > 1);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["company", "strategy", "backtesting"]) {
    await check(name + ".html");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    );
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const single =
    "backtesting.html?members=RIVN&hold=1&capital=10000&size=100&limit=100&commission=0&spread=0&slip=0";
  await check(single + "&view=Positions");
  const price = await page
    .locator("#lab tbody tr")
    .first()
    .locator("td")
    .allTextContents();
  assert.equal(price[0], "RIVN");
  assert.equal(price[2], "99");
  assert.equal(price.at(-1), "2,203.74");
  await check(single + "&view=Positions&asof=2021-11-10");
  await page.locator("#ticker").selectOption("RIVN");
  await page.fill("#date", "2021-11-11");
  await page.fill("#payout", "0");
  await page.selectOption("#reason", "Bankruptcy");
  await Promise.all([page.waitForNavigation(), page.click("#settle")]);
  assert.match(await check(single + "&view=Positions"), /Bankruptcy/);
  assert.equal(
    await page
      .locator("#lab tbody tr")
      .first()
      .locator("td")
      .last()
      .textContent(),
    "-9,972.27",
  );
  await check("company.html?view=Prospectus&t=RIVN");
  await page.fill('[name="founder"]', "100");
  await page.fill('[name="retained"]', "75");
  await Promise.all([
    page.waitForNavigation(),
    page.locator(".apply").first().click(),
  ]);
  await page
    .getByText(/Founder retention .*75/)
    .first()
    .waitFor();
  await check("company.html?view=Ownership%20audit&t=RIVN");
  assert.ok((await page.locator("[name=manager] option").count()) > 0);
  await check("strategy.html?asof=2020-01-01&view=Distribution");
  assert.match(
    await check("backtesting.html?capacity=Enforce&entry=0"),
    /Trades\s+0/,
  );
  await check("backtesting.html?entry=25&asof=2024-01-02&view=Positions");
  assert.doesNotMatch(
    await page.locator("#lab tbody").first().innerText(),
    /202[56]-/,
  );
});
