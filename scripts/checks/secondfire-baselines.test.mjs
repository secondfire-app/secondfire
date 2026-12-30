import assert from "node:assert/strict";
import { test } from "node:test";
import { adjustedLimits, adjustedList } from "../secondfire/checks/baselines.mjs";
import { count } from "./ratchets/max-file-lines.mjs";
import { slack, violations } from "./ratchets.mjs";

test("upstream additions survive and redundant local changes fail", () => {
  const found = new Set(["a", "b", "c"]);
  const changes = { add: ["b"], remove: ["d"] };
  assert.deepEqual(adjustedList("cycle", ["a", "c", "d"], found, changes), ["a", "b", "c"]);
  assert.throws(() => adjustedList("cycle", ["b", "d"], found, changes), /redundant addition/);
  assert.throws(() => adjustedList("cycle", ["c"], found, changes), /unused removal/);
  assert.throws(() => adjustedList("cycle", ["d"], new Set(), changes), /unused addition/);
  assert.throws(() => adjustedList("cycle", ["d"], new Set(["d"]), changes), /obsolete removal/);
});

test("an upstream limit change carries the same local offset", () => {
  const file = "infra/sandboxes/supervisor/src/routes.ts";
  const limit = (n) => adjustedLimits("max-file-lines", { [file]: n }, new Map())[file];
  assert.equal(limit(130), 168);
  assert.equal(limit(142), 180);
});

test("only shared files without a frozen upstream count tolerate three lines of drift", () => {
  const shared = "packages/adapters/src/messaging/messaging-outbound-queue.ts";
  const local = "packages/secondfire/src/web-alias-access.ts";
  function check(file, lines) {
    const found = new Map([[file, count("line\n".repeat(lines), file)]]);
    const limit = adjustedLimits("max-file-lines", {}, found)[file];
    return [...violations({ [file]: limit }, found), ...slack({ [file]: limit }, found)];
  }
  assert.deepEqual(check(shared, 1007), []);
  assert.deepEqual(check(shared, 1001), []);
  assert.equal(check(shared, 1008).length, 1);
  assert.equal(check(local, 1429).length, 1);
});
