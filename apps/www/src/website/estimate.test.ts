import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate, parseCost } from "./estimate";

test("annual costs accept local thousands groups and reject fractions and ambiguous separators", () => {
  for (const [language, valid, foreign] of [
    ["it", "48.000", "48,000"],
    ["en", "48,000", "48.000"],
  ] as const) {
    for (const input of ["48000", valid, " 48000 "])
      assert.equal(parseCost(input, language), 48000);
    for (const input of ["", " ", "-2", "1.5", "3,2", foreign, "0.00.1", "1e5", "1000000000"]) {
      assert.equal(parseCost(input, language), undefined);
    }
    assert.equal(parseCost("999999999", language), 999999999);
    assert.equal(parseCost("0", language), 0);
  }
});

test("cost differences use the same annual baseline, with the largest cost filling its bar", () => {
  const lower = estimate(48_000, 12_000, "it");
  assert.equal(lower.value.replace(/\s/g, " "), "36.000 €");
  assert.equal(lower.direction, "less");
  assert.equal(lower.rate, "75%");
  assert.deepEqual(lower.scale, { current: 1, proposed: 0.25 });
  const higher = estimate(12_000, 48_000, "en");
  assert.equal(higher.value, "€36,000");
  assert.equal(higher.direction, "more");
  assert.equal(higher.rate, "300%");
  assert.deepEqual(higher.scale, { current: 0.25, proposed: 1 });
  assert.equal(estimate(1200, 1200, "it").direction, "same");
});

test("percentages never round partial savings to zero or one hundred percent", () => {
  assert.equal(estimate(90_000, 90_001, "it").rate, "<0,1%");
  assert.equal(estimate(90_000, 1, "en").rate, ">99.9%");
  assert.equal(estimate(90_000, 0, "en").rate, "100%");
  assert.equal(estimate(100, 100, "it").rate, "0%");
  assert.equal(estimate(3, 2, "en").rate, "33.3%");
});
