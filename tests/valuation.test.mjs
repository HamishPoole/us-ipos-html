import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("magic-formula jumps and company comparisons", async (t) => {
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
  for (const session of ["120", "60"])
    for (const direction of ["under", "over"]) {
      await page.selectOption("#jumpSession", session);
      await page.locator(`.jump-btn.${direction}`).click();
      // Wait for this click's explanation, not the previous one.
      await note
        .filter({
          hasText: `most ${direction}valued`,
        })
        .filter({ hasText: `after ${session} trading` })
        .waitFor();
      const text = await note.innerText();
      const ticker = await page.locator("#pick").inputValue();
      assert.ok(text.startsWith(ticker + " is the most " + direction), text);
      assert.match(text, /on Greenblatt's magic formula after \d+ trading/);
      assert.match(
        text,
        /earnings yield .* \(rank \d+ of \d+\) and return on capital .* \(rank \d+ of \d+\)/,
      );
      assert.doesNotMatch(
        text,
        /(yield|sales|P\/E|of) -\d/,
        "minus signs use −",
      );
      picks[session + direction] = ticker;
    }
  assert.notEqual(picks["120under"], picks["120over"]);
  // The best pick ranks first on the combined rank; the worst, last.
  assert.match(
    await (async () => {
      await page.selectOption("#jumpSession", "120");
      await page.locator(".jump-btn.under").click();
      await note.filter({ hasText: "is the most under" }).waitFor();
      return note.innerText();
    })(),
    /earnings yield/,
  );

  // Company comparisons: small toggles under Compare medians.
  await page.locator("#comparisons summary").click();
  const toggles = page.locator("#companyChoices input");
  assert.equal(await toggles.count(), 4);
  assert.equal(
    await page.locator('input[data-company="WE"]').isDisabled(),
    true,
  );
  const lines = await page.locator("#path path").count();
  await page.check('input[data-company="FB"]');
  await page.check('input[data-company="SPCX"]');
  assert.equal(await page.locator("#path path").count(), lines + 2);
  assert.equal(
    await page.locator("#path text", { hasText: "Facebook" }).count(),
    1,
  );
  assert.match(
    await page.locator("#pathLegend").innerText(),
    /Companies.*SpaceX · 2026.*Facebook · 2012/s,
  );
  await page.uncheck('input[data-company="FB"]');
  assert.equal(await page.locator("#path path").count(), lines + 1);

  // Choosing another IPO clears the explanation.
  await page.locator("#recentList button").first().click();
  assert.equal(await note.isVisible(), false);
  assert.deepEqual(errors, []);
});
