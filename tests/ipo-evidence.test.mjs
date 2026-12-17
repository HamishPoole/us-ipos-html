import { test } from "node:test";
import assert from "node:assert/strict";
import tracker from "../data/tracker.json" with { type: "json" };
import research from "../data/research.json" with { type: "json" };
import {
  enrich,
  performance,
  outcome,
  horizons,
} from "../frontend/research-model.ts";

test("published inputs are consistent with listing dates, prices and horizons", () => {
  assert.equal(
    new Date(tracker.cutoff + " UTC").toISOString().slice(0, 10),
    research.cutoff,
  );
  assert.equal(Object.keys(research.rows).length, tracker.rows.length);
  for (const row of tracker.rows) {
    const key = row.t + "@" + row.d;
    const e = research.rows[key];
    assert.ok(e, key);
    for (const k of ["proposed", "sold", "open", "close"])
      if (e[k] != null) assert.ok(e[k] > 0, key + " " + k);
    if (e.low != null) assert.ok(e.low > 0 && e.low <= e.high, key);
    if (e.pop != null) {
      assert.ok(Math.abs(e.close / row.of - 1 - e.pop) < 0.00001, key);
      assert.ok(!["De-SPAC", "Direct"].includes(e.method), key);
    }
    if (!e.vol) continue;
    for (const k of ["bench", "vol", "dd"])
      assert.equal(e[k].length, horizons.length, key);
    e.vol.forEach((v, i) => {
      if (v != null) assert.ok(v >= 0 && e.dd[i] != null, key);
      if (e.dd[i] != null) assert.ok(e.dd[i] <= 0 && e.dd[i] >= -1, key);
    });
  }
});

test("entry, issuer and prior-market statistics use only the relevant inputs", () => {
  const row = {
    ...tracker.rows[0],
    t: "TEST",
    d: "2025-01-02",
    y: 2025,
    of: 10,
    r1: -0.1,
  };
  const e = {
    method: "Traditional",
    founded: 1920,
    open: 11,
    close: 12,
    pop: 0.2,
    sold: 2e6,
    proposed: 1e6,
    low: 7,
    high: 9,
    bench: [0.08],
    vol: [0.31],
  };
  const item = enrich(row, e, {
    "2024-10": [2, 100, 10],
    "2024-11": [0, null, null],
    "2024-12": [6, 0, 20],
    "2025-01": [100, 100, 100],
  });
  assert.equal(item.age, 105);
  assert.equal(item.heat, 0.25);
  assert.equal(item.underpricing, 0.175);
  assert.equal(item.volume, 8);
  assert.equal(item.revision, 0.25);
  assert.equal(item.size, 1);
  assert.equal(item.money, 4);
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-10);
  near(performance(item, 0, "Offer"), 0.08);
  near(performance(item, 0, "Open"), 10.8 / 11 - 1);
  near(outcome(item, 0, "First close", "Gain retained"), 0.4);
  near(outcome(item, 0, "First close", "Market excess"), -0.18);
  near(outcome(item, 0, "First close", "Annualised volatility"), 0.31);
  const missing = enrich(row, { method: "Unknown" }, {});
  assert.equal(missing.heat, null);
  assert.equal(missing.underpricing, null);
  assert.equal(performance(missing, 0, "Offer"), null);
  assert.equal(outcome(missing, 0, "First close", "Market excess"), null);
});
