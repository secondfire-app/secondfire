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

test("a version that knows credit kinds, or a backup restore, does not stop for restricted credits", () => {
  const kinds = "20270402000000_credit_kinds";
  const spendable = () => {
    throw new Error("the credit query must not run");
  };
  assert.doesNotThrow(() =>
    requireNoRestrictedCredits({}, spendable, { applied: ["earlier", kinds] }),
  );
  assert.doesNotThrow(() =>
    requireNoRestrictedCredits({}, spendable, { applied: ["earlier"], fromBackup: true }),
  );
  assert.doesNotThrow(() =>
    requireNoRestrictedCredits({}, { applied: [kinds], fromBackup: false }),
  );
  const answers = (...results) => {
    let calls = 0;
    return () => [results[calls++]];
  };
  assert.throws(
    () => requireNoRestrictedCredits({}, answers("t", "t"), { applied: ["earlier"] }),
    /permitted services/,
  );
  assert.throws(
    () =>
      requireNoRestrictedCredits({}, answers("t", "t"), {
        applied: ["20270402000000_credit_kinds_note"],
      }),
    /permitted services/,
  );
});
