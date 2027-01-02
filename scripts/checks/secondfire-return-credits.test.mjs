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
  assert.throws(
    () => requireNoRestrictedCredits({}, {}, { read: read("t", "t") }),
    /permitted services/,
  );
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, {}, { read: read("t", "f") }));
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, {}, { read: read("f") }));
});

test("spendable credits require the migration in the target image even if the database has it", () => {
  const kinds = "20270402000000_credit_kinds";
  const deps = {
    read: () => ["t"],
    migrations: (image) => {
      assert.match(image, /^(new|old)$/);
      return new Map([[image === "new" ? kinds : `${kinds}_note`, "checksum"]]);
    },
  };
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, { from: "new" }, deps));
  assert.throws(() => requireNoRestrictedCredits({}, { from: "old" }, deps), /permitted services/);
});

test("a backup restore sets the current database aside without checking credits", () => {
  const read = () => {
    assert.fail("the current database must not be queried");
  };
  assert.doesNotThrow(() => requireNoRestrictedCredits({}, { fromBackup: true }, { read }));
});
