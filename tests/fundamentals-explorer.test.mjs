import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { preview } from "vite";
import snapshot from "../data/tracker.json" with { type: "json" };

const archive = (name) =>
  JSON.parse(gunzipSync(readFileSync(`public/lab/${name}.gz`)).toString());
const financials = archive("financials");
const book = archive("path-earnings");

// An IPO with a close 60 sessions in and at least three years of SEC revenue.
const listing = snapshot.rows
  .filter(
    (r) =>
      r.p?.[60] != null &&
      book.stocks[r.t + "@" + r.d]?.closes?.[60] != null &&
      new Set(
        (financials[r.t] ?? [])
          .filter((f) => f.kind === "FY" && f.sales != null)
          .map((f) => f.end),
      ).size >= 3,
  )
  .sort((a, b) => a.t.localeCompare(b.t))[0];
// The explorer shows the latest-filed revenue for the latest fiscal year.
const annual = financials[listing.t].filter((f) => f.kind === "FY");
const lastEnd = annual
  .map((f) => f.end)
  .sort()
  .pop();
const revenue = annual
  .filter((f) => f.end === lastEnd && f.sales != null)
  .sort((a, b) => a.filed.localeCompare(b.filed))
  .pop().sales;
const shown = (v) =>
  (v < 0 ? "−" : "") +
  Math.abs(v).toLocaleString("en-US", {
    maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0,
  });

test("hover box click-through opens the fundamentals explorer", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const base = server.resolvedUrls.local[0];
  await page.goto(base + "index.html?ticker=" + listing.t);
  await page.locator("#path svg").waitFor();
  assert.equal(await page.locator("#pick").inputValue(), listing.t);

  // Hovering shows the earnings box with a hint; clicking pins it.
  const hit = page.locator("#path svg rect").last();
  const bounds = await hit.boundingBox();
  const at = { x: (bounds.width * 60) / 120, y: 120 };
  await hit.hover({ position: at });
  const tip = page.locator("#path .tip");
  await tip.locator(".tip-hint").waitFor();
  await hit.click({ position: at });
  const link = tip.locator("a.open-fundamentals");
  await link.waitFor();
  assert.match(await tip.getAttribute("class"), /pinned/);
  const href = await link.getAttribute("href");
  const session = Number(new URL(href, base).searchParams.get("s"));
  assert.ok(Math.abs(session - 60) <= 1, href);
  assert.match(href, new RegExp(`t=${listing.t}&d=${listing.d}&`));

  // Moving the mouse no longer moves a pinned box; Escape unpins it.
  await page.mouse.move(bounds.x + bounds.width * 0.9, bounds.y + 100);
  assert.equal(await link.getAttribute("href"), href);
  await page.keyboard.press("Escape");
  assert.doesNotMatch(await tip.getAttribute("class"), /pinned/);

  // Pin again and follow the link.
  await hit.hover({ position: at });
  await hit.click({ position: at });
  await link.waitFor();
  await link.click();
  await page.waitForURL(/fundamentals-explorer\.html/);
  await page.locator("h1", { hasText: listing.t }).waitFor();
  assert.match(
    await page.locator("#lede").innerText(),
    new RegExp(`session ${session} \\(\\d{1,2} [A-Z][a-z]{2} \\d{4}\\)`),
  );
  const tabs = page.getByRole("tab");
  assert.deepEqual(await tabs.allInnerTexts(), [
    "Discounted cash flows",
    "WACC",
    "Income statement",
    "Balance sheet",
    "Cash flow",
    "KPIs",
    "Catalyst calendar",
  ]);
  assert.equal(
    await page.getByRole("tab", { selected: true }).innerText(),
    "Income statement",
  );
  const revenueRow = page.locator("#sheet tr", { hasText: "Total revenue" });
  assert.equal(
    (await revenueRow.locator("td").last().innerText()).trim(),
    shown(revenue),
  );

  // Every sheet renders.
  for (const [name, text] of [
    ["Balance sheet", "Total assets"],
    ["Cash flow", "Net cash from operating activities"],
    ["KPIs", "EBITDA"],
    ["Discounted cash flows", "Peer comparison"],
    ["WACC", "Cost of equity"],
    ["Catalyst calendar", "Lock-up expiry"],
  ]) {
    await page.getByRole("tab", { name, exact: true }).click();
    await page.locator("#sheet", { hasText: text }).waitFor();
  }

  // Back returns to the chart with the same IPO selected.
  await page.locator("#back").click();
  await page.waitForURL(/index\.html\?ticker=/);
  await page.locator("#path svg").waitFor();
  assert.equal(await page.locator("#pick").inputValue(), listing.t);

  // The legend offers the same route without the mouse.
  assert.match(
    await page.locator("#pathLegend a.fx-link").getAttribute("href"),
    new RegExp(`fundamentals-explorer\\.html\\?t=${listing.t}&`),
  );
  assert.deepEqual(errors, []);
});
