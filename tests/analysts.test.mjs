import { test } from "node:test";
import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium } from "playwright-core";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import {
  feedStatus,
  clustered,
  filterAction,
  move,
  parseFeed,
  columns,
} from "../frontend/analyst-model.ts";
test("Broker changes distinguish downgrades, target cuts, exchange and prior-only clusters", () => {
  const a = ["2026-09-01", "ASX:CSL", "A", "Buy", "Hold", "down", 150, 165, 0];
  const b = ["2026-09-03", "ASX:CSL", "A", "Hold", "Hold", "main", 150, 145, 0];
  const c = ["2026-09-07", "ASX:CSL", "B", "Hold", "Hold", "main", 100, 90, 0];
  const d = ["2026-09-14", "ASX:CSL", "C", "Hold", "Hold", "main", 100, 90, 0];
  const e = ["2026-09-07", "NYSE:CSL", "B", "Hold", "Hold", "main", 100, 90, 0];
  const groups = clustered([e, d, c, b, a]);
  assert.deepEqual(
    [a, b, c, d, e].map((x) => groups.get(x)),
    [1, 1, 2, 1, 1],
  );
  assert.equal(filterAction(a, "Downgrades", 10, 1), true);
  assert.equal(filterAction(a, "Target cuts", 10, 1), false);
  assert.equal(filterAction(c, "Target cuts", 10, 1), true);
  assert.equal(filterAction(b, "Risk watch", 10, 1), false);
  assert.equal(move(0, 1), null);
  assert.equal(move(-2, -3), -0.5);
});
test("Broker archive has attributed actions for all three markets", () => {
  const data = JSON.parse(gunzipSync(readFileSync("public/lab/analysts.gz")));
  assert.deepEqual(
    new Set(data.events.map((x) => x[1].split(":")[0])),
    new Set(["ASX", "NYSE", "NASDAQ"]),
  );
  for (const a of data.events) {
    assert.ok(data.names[a[1]]);
    assert.match(data.sources[a[8]], /^https:\/\//);
    assert.ok(a[6] === null || a[6] > 0);
    assert.ok(a[7] === null || a[7] > 0);
  }
  for (const t of ["REH", "CSL"])
    assert.ok(data.events.some((a) => a[1] === "ASX:" + t && a[5] === "down"));
});
test("Analyst changes browser and local-only email draft", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  const errors = [],
    requests = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => requests.push(r.url()));
  await p.goto(server.resolvedUrls.local[0]);
  // The overview lists pages beyond the tracker under "More pages".
  await p.locator(".nav-more summary").click();
  await p.getByRole("link", { name: "Analyst changes" }).click();
  await p.locator("#rows tbody tr").first().waitFor();
  assert.match(
    await p.locator("#feedStatus").innerText(),
    /ASX latest report.*US batch.*EPS snapshot/,
  );
  assert.equal(new URL(p.url()).searchParams.has("through"), false);
  await p.fill("#from", "2026-10-01");
  await p.fill("#through", "2026-12-17");
  await p.click("#watchOnly");
  await p.click('[data-mode="Downgrades"]');
  const body = await p.locator("#rows").innerText();
  assert.match(body, /ASX:REH/);
  assert.match(body, /ASX:CSL/);
  assert.doesNotMatch(body, /NYSE:CSL/);
  await p.click("#watchOnly");
  for (const market of ["ASX", "NYSE", "NASDAQ"]) {
    await p.selectOption("#market", market);
    assert.ok(
      (await p.locator("#rows .ticker").allTextContents()).every((k) =>
        k.startsWith(market + ":"),
      ),
    );
  }
  await p.selectOption("#market", "All exchanges");
  for (const b of await p.locator("[data-mode]").all()) {
    await b.click();
    assert.doesNotMatch(
      await p.locator("#rows").innerText(),
      /undefined|NaN|Infinity/,
    );
  }
  await p.fill("#addKey", "NASDAQ:AAPL");
  await p.click("#add");
  const before = requests.length;
  await p.click("#draft");
  await p.fill("#email", "test@example.org");
  await p.click("#save");
  assert.equal(requests.length, before);
  assert.doesNotMatch(p.url(), /example/);
  await p.reload();
  await p.click("#draft");
  assert.equal(await p.inputValue("#email"), "test@example.org");
  assert.match(await p.locator("#chips").innerText(), /AAPL/);
  await p.click("#clear");
  assert.equal(await p.inputValue("#email"), "");
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(errors, []);
});

test("CSV importer requires exchange-qualified symbols, valid dates and HTTPS attribution", () => {
  const names = { "ASX:CSL": ["CSL", "Health"] };
  const csv =
    columns.join(",") +
    '\n2026-12-01,ASX:CSL,"Example, Inc",Buy,Sell,down,200,100,https://example.org/1';
  assert.equal(parseFeed(csv, names)[0].action[2], "Example, Inc");
  for (const invalid of [
    csv.replace("ASX:CSL", "CSL"),
    csv.replace("https://", "javascript:"),
    csv.replace("12-01", "02-31"),
  ])
    assert.throws(() => parseFeed(invalid, names));
});

test("Old reports and failed batches are visible", () => {
  const status = feedStatus(
    {
      asx: { latest: "2026-12-01", failed: 1 },
      us: { checked: "2026-12-10", stopped: "rate limited" },
      eps: "2026-12-10",
    },
    Date.parse("2026-12-11"),
  );
  assert.match(status, /2026-12-01 \(stale\).*incomplete.*rate limited/);
});
