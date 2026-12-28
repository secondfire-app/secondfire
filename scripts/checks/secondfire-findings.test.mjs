import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkCompatibility, checkFindings } from "../secondfire/checks/findings.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "findings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "source.ts");
  const entry = `${file} c5d53f4bd0fbcd24`; // Fingerprint of existing().
  const rule = { name: "fixture", message: "Use the shared function." };
  function check(lines, expected = [entry]) {
    writeFileSync(file, lines.join("\n"));
    const hits = lines.flatMap((text, i) => (text ? [{ line: i + 1 }] : []));
    return checkFindings(rule, hits.length ? [{ file, hits }] : [], expected);
  }
  return { file, entry, check };
}

test("moving an existing finding keeps its allowance", (t) => {
  const { check } = fixture(t);
  assert.equal(check(["existing()"]), true);
  assert.equal(check(["", "", "existing()"]), true);
});

test("replacing a finding at the same location reports the new code and its remedy", (t) => {
  const { check } = fixture(t);
  assert.throws(() => check(["different()"]), /source\.ts:1.*Use the shared function/);
});

test("each identical occurrence consumes one allowance", (t) => {
  const { check, entry } = fixture(t);
  const twice = ["existing()", "existing()"];
  assert.equal(check(twice, [entry, entry]), true);
  assert.throws(() => check(twice), /source\.ts:2.*Use the shared function/);
});

test("a removed finding requires pruning its allowance even if another remains", (t) => {
  const { check, entry } = fixture(t);
  assert.throws(() => check(["existing()"], [entry, entry]), /Remove.*findings\.json.*source\.ts/);
  assert.throws(() => check([]), /Remove.*findings\.json.*source\.ts/);
});

test("compatibility reports follow the source line and reject additional or invalid shims", (t) => {
  const { file, entry } = fixture(t);
  writeFileSync(file, "\nexisting()\nexisting()");
  const due = (n) =>
    `${file}:${n} keeps upgrades from v0.1.0 working, but v0.3.0 has shipped since: remove the shim`;
  checkCompatibility([due(2)], [entry]);
  assert.throws(() => checkCompatibility([due(2), due(3)], [entry]), /source\.ts:3.*shim/);
  assert.throws(() => checkCompatibility([], [entry]), /Remove.*compatibility\.json/);
  assert.throws(
    () =>
      checkCompatibility(
        [`${file}:2 names v0.1.0, which is not a release in CHANGELOG.md`],
        [entry],
      ),
    /not a release/,
  );
});
