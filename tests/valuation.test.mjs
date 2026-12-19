import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("jump buttons select the cheapest and dearest IPO against peers", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator("#path svg").waitFor();
  // The buttons lead the page and the headline figures close it.
  const top = (s) =>
    page.locator(s).evaluate((e) => e.getBoundingClientRect().top);
  assert.ok((await top("#jump")) < (await top("#recent")));
  assert.ok((await top("#kpis")) > (await top("#research")));

  const note = page.locator("#jumpNote");
  const picks = {};
  for (const session of ["120", "20"])
    for (const direction of ["under", "over"]) {
      await page.selectOption("#jumpSession", session);
      await page.locator(`.jump-btn.${direction}`).click();
      await note.filter({ hasText: "is the most" }).waitFor();
      const text = await note.innerText();
      const ticker = await page.locator("#pick").inputValue();
      assert.ok(text.startsWith(ticker + " is the most " + direction), text);
      assert.match(text, /price-to-sales|earnings yield|P\/E/);
      assert.match(text, /against a median of .* for \d+ /);
      assert.doesNotMatch(
        text,
        /(yield|sales|P\/E|of) -\d/,
        "minus signs use −",
      );
      picks[session + direction] = ticker;
    }
  assert.notEqual(picks["120under"], picks["120over"]);
  // Choosing another IPO clears the explanation.
  await page.locator("#recentList button").first().click();
  assert.equal(await note.isVisible(), false);
  assert.deepEqual(errors, []);
});
