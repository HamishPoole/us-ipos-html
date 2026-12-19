import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { gzipSync } from "node:zlib";
import { readFileSync, readdirSync, statSync } from "node:fs";
import tracker from "../data/tracker.json" with { type: "json" };
import research from "../data/research.json" with { type: "json" };
import {
  enrich,
  temperature,
  performance,
  outcome,
} from "../frontend/research-model.ts";

test("research coverage, entry prices and market comparisons", () => {
  assert.equal(Object.keys(research.rows).length, tracker.rows.length);
  for (const row of tracker.rows) {
    const e = research.rows[row.t + "@" + row.d];
    assert.ok(e);
    if (e.low != null) assert.ok(e.low > 0 && e.high >= e.low);
    if (e.pop != null)
      assert.ok(Math.abs(e.pop + 1 - e.close / row.of) < 0.00001);
    if (e.method === "Direct") assert.equal(e.pop, undefined);
    if (e.dd) assert.ok(e.dd.every((x) => x === null || (x >= -1 && x <= 0)));
  }
  const r = tracker.rows.find((r) => r.t === "BROS");
  const item = enrich(r, research.rows[r.t + "@" + r.d], research.monthly);
  assert.equal(item.age, 29);
  assert.ok(
    Math.abs(performance(item, 2, "Offer") - (((1 + r.r6) * 36.68) / 23 - 1)) <
      0.00001,
  );
  assert.ok(
    Math.abs(performance(item, 2, "Open") - (((1 + r.r6) * 36.68) / 32.5 - 1)) <
      0.00001,
  );
  assert.equal(
    outcome(item, 2, "First close", "Market excess"),
    r.r6 - item.e.bench[2],
  );
  assert.equal(
    temperature(
      {
        "2022-12": [10, 100],
        "2022-11": [5, 0],
        "2022-10": [5, 0],
        "2023-01": [100, 0],
      },
      "2023-01",
    ),
    0.5,
  );
  assert.equal(temperature({}, "2023-01"), null);
});

test("dashboard including latest ownership stays under 500 KB gzip", () => {
  const bytes = readdirSync("dist", { recursive: true })
    .map((p) => "dist/" + p)
    .filter((p) => statSync(p).isFile())
    .filter((p) => !p.startsWith("dist/lab/"))
    .filter((p) => !p.startsWith("dist/ownership/") || p.endsWith("/latest.gz"))
    .reduce((sum, p) => sum + gzipSync(readFileSync(p)).length, 0);
  console.log("Dashboard gzip bytes", bytes);
  const archive = readdirSync("dist/ownership")
    .filter((name) => name !== "latest.gz")
    .map((name) => statSync("dist/ownership/" + name).size);
  console.log(
    "On-demand history and holdings bytes",
    archive.reduce((a, b) => a + b, 0),
  );
  assert.ok(Math.max(...archive) < 1_500_000);
  assert.ok(bytes < 500000);
});

test("research opens on demand and all analysis views render", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const base = server.resolvedUrls.local[0];
  await page.goto(base);
  assert.equal(await page.locator("#research form").count(), 0);
  await page.locator("#research > summary").click();
  await page.locator("#analysis svg").waitFor();
  const definitions = page.locator("#research details.methods");
  await definitions.locator("summary").click();
  assert.match(await definitions.innerText(), /60%/);
  assert.match(await definitions.innerText(), /25% opening gap/);
  await definitions.locator("summary").click();
  const choose = (name, text) =>
    page
      .locator('#research [name="' + name + '"]')
      .selectOption({ label: text });
  const view = page.locator('#research [name="view"]');
  const views = await view.locator("option").allTextContents();
  for (const label of views) {
    await choose("view", label);
    assert.ok((await page.locator("#analysis tbody tr").count()) > 0, label);
    assert.doesNotMatch(
      await page.locator("#analysis").innerText(),
      /NaN|Infinity|undefined/,
    );
  }
  await page.locator('#research [name="query"]').fill("RIVN");
  assert.equal(await page.locator("#analysis tbody tr").count(), 1);
  await choose("view", "First day");
  await choose("universe", "Ritter screen");
  assert.match(await page.locator("#attrition").innerText(), /Ritter screen/);
  await page.locator("#research .screen > summary").click();
  await choose("method", "De-SPAC");
  await page.locator("#research button[type=reset]").click();
  await page.locator("#analysis svg").waitFor();
  await choose("factor", "Company age (years)");
  await choose("metric", "Market excess");
  await choose("basis", "Offer");
  await choose("confidence", "90%");
  assert.match(await page.locator("#analysis").innerText(), /90%/);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    "successful.html",
    "index.html?view=unsuccessful",
    "treemap.html",
  ]) {
    await page.goto(base + path);
    await page.locator("#research > summary").click();
    await page.locator("#analysis").waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      path +
        (await page.evaluate(() =>
          Array.from(document.querySelectorAll("main *"))
            .filter(
              (e) =>
                e.getBoundingClientRect().right > innerWidth &&
                !e.closest(".scroll, #recentList"),
            )
            .slice(0, 4)
            .map((e) => e.tagName + "." + e.className),
        )),
    );
  }
  await page.selectOption("#period", "margin");
  await page.waitForFunction(() =>
    document.querySelector("#summary").textContent.includes("with data"),
  );
  assert.deepEqual(errors, []);
});
