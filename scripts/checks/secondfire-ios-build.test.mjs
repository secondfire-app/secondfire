import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

describe("unsigned iPhone build", () => {
  const workflow = read(".github/workflows/secondfire-ios-testflight.yml");
  const files = workflow + read(".github/actions/secondfire-ios-build/action.yml");

  it("checks the app and its notice", () => {
    const script = path.join(root, "apps/secondfire/ios-testflight.test.py");
    const result = spawnSync("python3", [script], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  });

  it("starts only by hand and can reach no key", () => {
    assert.match(workflow, /\non:\n {2}workflow_dispatch:\n\npermissions:\n {2}contents: read\n/);
    assert.doesNotMatch(files, /secrets[.[]|environment:|: write|security |codesign|altool/);
  });

  it("refuses a tag, another branch and a repeated run before anything else", () => {
    const [first] = /steps:\n([\s\S]*?)\n {6}- uses:/.exec(workflow).slice(1);
    assert.match(
      first,
      /if: github\.ref != 'refs\/heads\/secondfire\/linea-attiva' \|\| github\.run_attempt != 1\n/,
    );
    assert.match(first, /exit 1$/);
  });

  it("pins every action and the Xcode, and uses no cache", () => {
    for (const [, name] of files.matchAll(/uses: (\S+)/g))
      if (!name.startsWith("./")) assert.match(name, /@[0-9a-f]{40}$/);
    assert.doesNotMatch(files, /actions\/cache|setup-workspace|cache:|Xcode_\*|xcode-select/);
    assert.match(files, /ios-testflight\.py xcode/);
  });
});
