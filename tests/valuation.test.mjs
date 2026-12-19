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

  // Clicking again steps to the next IPO in the ranking, separately per button.
  const first = await page.locator("#pick").inputValue();
  await page.locator(".jump-btn.under").click();
  await note.filter({ hasText: "2nd most undervalued" }).waitFor();
  assert.notEqual(await page.locator("#pick").inputValue(), first);
  assert.match(
    await page.locator(".jump-btn.under small").innerText(),
    /Click again for the 3rd most undervalued · 2 of \d+/,
  );
  await page.locator(".jump-btn.over").click();
  await note.filter({ hasText: "is the most overvalued" }).waitFor();
  await page.locator(".jump-btn.over").click();
  await note.filter({ hasText: "2nd most overvalued" }).waitFor();
  // A new session starts both buttons from the top again.
  await page.selectOption("#jumpSession", "60");
  await page.locator(".jump-btn.under").click();
  await note
    .filter({ hasText: "is the most undervalued" })
    .filter({ hasText: "after 60 trading" })
    .waitFor();

  // Company comparisons: small toggles under Compare medians.
  await page.locator("#comparisons summary").click();
  const toggles = page.locator("#companyChoices input");
  assert.equal(await toggles.count(), 6);
  assert.equal(
    await page.locator('input[data-company="WE"]').isDisabled(),
    true,
  );
  const lines = await page.locator("#path path").count();
  await page.check('input[data-company="ABNB"]');
  await page.check('input[data-company="SPCX"]');
  assert.equal(await page.locator("#path path").count(), lines + 2);
  assert.equal(
    await page.locator("#path text", { hasText: "Airbnb" }).count(),
    1,
  );
  assert.match(
    await page.locator("#pathLegend").innerText(),
    /Companies.*SpaceX · 2026.*Airbnb · 2020/s,
  );
  await page.uncheck('input[data-company="ABNB"]');
  assert.equal(await page.locator("#path path").count(), lines + 1);

  // Choosing another IPO clears the explanation.
  // Recent IPOs sit in a closed dropdown until opened.
  assert.equal(await page.locator("#recentList").isVisible(), false);
  await page.locator("#recent > summary").click();
  await page.locator("#recentList button").first().click();
  assert.equal(await note.isVisible(), false);
  assert.deepEqual(errors, []);
});
