import assert from "node:assert/strict";
import { test } from "node:test";
import { requireNoRestrictedCredits } from "../secondfire/update/credit-guard.mjs";

test("return stops with spendable restricted credits and keeps working with the previous schema", () => {
  const read = (...results) => {
    let calls = 0;
    return (_database, sql) => {
      assert.match(sql, calls === 0 ? /information_schema.columns/ : /availableMicros.*> 0/);
      assert.ok(calls < results.length);
      return [results[calls++]];
    };
  };
  assert.throws(() => requireNoRestrictedCredits({}, read("t", "t")), /permitted services/);
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, read("t", "f")));
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, read("f")));
});
