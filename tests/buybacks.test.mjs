import { test } from "node:test";
import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium } from "playwright-core";

test("Buybacks separates board actions and completed purchases", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]);
  // The overview lists pages beyond the tracker under "More pages".
  await page.locator(".nav-more summary").click();
  await page.getByRole("link", { name: "Buybacks" }).click();
  await page.fill("#query", "$MU");
  await page.selectOption("#kind", "Large purchases");
  const body = await page.locator("#lab").innerText();
  assert.match(body, /19\.12B/);
  assert.match(body, /2\.42×/);
  assert.match(body, /764\.8/);
  assert.doesNotMatch(body, /Board increase/);
  await page.selectOption("#kind", "Board increase");
  assert.match(await page.locator("#lab").innerText(), /36B.*52\.04B/s);
  await page.selectOption("#market", "NYSE");
  assert.match(await page.locator("#lab").innerText(), /No observations/);
});
