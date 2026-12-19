import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { preview } from "vite";
import tracker from "../data/tracker.json" with { type: "json" };

const load = (name) =>
  JSON.parse(gunzipSync(readFileSync("public/ownership/" + name + ".gz")));
test("13F observations follow the IPO and disclosure window", () => {
  const history = load("history");
  const latest = load("latest");
  assert.deepEqual(history.periods.at(-1), latest.periods[0]);
  const windows = load("windows");
  for (const [, quarter, filed, start, end, ret] of windows) {
    assert.ok(quarter < filed && filed < start && start < end);
    if (end > history.cutoff) assert.equal(ret, null);
  }
  const listings = new Map(tracker.rows.map((r) => [r.t, r.d]));
  for (const p of history.periods) {
    assert.ok(p.date < p.asof && p.asof < p.start && p.start < p.end);
    const detail = load(p.date);
    for (const r of p.rows) {
      assert.ok(listings.get(r.t) <= p.date);
      if (p.end > history.cutoff) assert.equal(r.ret, null);
      const active = detail[r.t].filter((a) => a[2] > 0);
      assert.equal(r.n, active.length);
      if (r.own != null)
        assert.ok(
          r.outstanding > 0 &&
            Math.abs(r.shares / r.outstanding - r.own) < 0.00000051,
        );
      else assert.equal(r.outstanding, null);
      assert.equal(
        r.shares,
        active.reduce((sum, a) => sum + a[2], 0),
      );
      assert.ok(active.every((a) => a[6] <= p.asof && a[6] > p.date));
      assert.ok(
        Math.abs(
          r.top - active.slice(0, 5).reduce((n, a) => n + a[2], 0) / r.shares,
        ) < 1e-6,
      );
    }
  }
});
test("ownership navigation, deferred archives, manager and issuer drilldowns", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().endsWith(".gz")) requests.push(r.url().split("/").pop());
  });
  page.setDefaultTimeout(12000);
  await page.goto(server.resolvedUrls.local[0]);
  // The overview lists pages beyond the tracker under "More pages".
  await page.locator(".nav-more summary").click();
  await page.getByRole("link", { name: "Ownership", exact: true }).click();
  await page.locator("#institutionRows table").waitFor();
  const current = load("latest").periods[0];
  const issuer = current.rows.find((r) => r.t === "RIVN");
  const records = load(current.date).RIVN;
  assert.equal(await page.inputValue("#issuer"), "RIVN");
  assert.equal(await page.isVisible("#search"), false);
  assert.equal(await page.isVisible("#sector"), false);
  assert.equal(await page.isVisible("#issuerQuery"), true);
  assert.deepEqual(requests, [
    "latest.gz",
    "history.gz",
    "managers.gz",
    current.date + ".gz",
  ]);
  assert.equal(
    await page.locator("#results .kpi .v").first().innerText(),
    ((100 * issuer.shares) / issuer.outstanding).toFixed(2) + "%",
  );
  const cells = async () =>
    page
      .locator("#institutionRows tbody tr")
      .first()
      .locator("td")
      .allTextContents();
  assert.equal(
    (await cells())[1],
    ((100 * records[0][2]) / issuer.outstanding).toFixed(2) + "%",
  );
  assert.equal(await page.locator("#institutionRows tbody tr").count(), 21);
  for (const m of ["Buying", "Selling", "Concentrated", "Major"]) {
    await page.click('[data-mode="' + m + '"]');
    const first = await cells();
    if (m === "Buying") assert.match(first[4], /^\+/);
    if (m === "Selling") assert.match(first[4], /^-/);
    if (m === "Concentrated")
      assert.equal(
        first[2],
        (100 * Math.max(...records.map((x) => x[5] ?? 0))).toFixed(2) + "%",
      );
  }
  await page.click('[data-change="Exited"]');
  assert.equal((await cells())[3], "0");
  await page.click('[data-mode="Major"]');
  await page.click("#loadTrend");
  await page.locator(".mini-bars").first().waitFor();
  assert.equal(
    await page.locator(".mini-bars").first().locator("i").count(),
    8,
  );
  await page.selectOption("#issuer", "ARM");
  await page.locator("#institutionRows table").waitFor();
  assert.equal((await cells())[1], "–");
  await page.click("#overview");
  await page.locator("#results button[data-t]").first().waitFor();
  await page.locator("#results button[data-t]").first().click();
  await page.locator("#holder").waitFor();
  const choose = async (view, selector) => {
    await page.selectOption("#view", view);
    await page.locator(selector).first().waitFor();
    assert.doesNotMatch(
      await page.locator("#content").innerText(),
      /NaN|Infinity|undefined/,
    );
  };
  await choose("Overlap", "#content table");
  await choose("Managers", "button[data-cik]");
  await page.selectOption("#timing", "Common cutoff");
  await page.selectOption("#timing", "Manager filing");
  await page.locator("button[data-cik]").first().click();
  await page.locator("#back").click();
  await choose("Factor Explorer", "#content svg circle");
  await page.selectOption("#factor", "Ownership (%)");
  await page.selectOption("#era", "2025 onward");
  await choose("Fundamentals", "#content table");
  await choose("Transitions", "#heat");
  await choose("Lock-ups", "#content table");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#reset").click();
  await page.locator("#institutionRows table").waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
});
