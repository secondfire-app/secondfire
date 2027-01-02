import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

describe("iPhone build for TestFlight", () => {
  const workflow = read(".github/workflows/secondfire-ios-testflight.yml");
  const action = read(".github/actions/secondfire-ios-build/action.yml");
  const files = workflow + action + read(".github/workflows/secondfire-ios-build-check.yml");
  const [build, sign] = workflow.split(/\n {2}sign:\n/);

  it("checks, signs and sends an invented app with invented keys", () => {
    const script = path.join(root, "apps/secondfire/ios-testflight.test.py");
    const result = spawnSync("python3", [script], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  });

  it("starts only by hand and builds without keys", () => {
    assert.match(workflow, /\non:\n {2}workflow_dispatch:\n {4}inputs:\n/);
    assert.match(workflow, /\n\npermissions:\n {2}contents: read\n\njobs:/);
    assert.doesNotMatch(workflow, /: write|\n {2}(push|pull_request|schedule|workflow_run)/);
    assert.doesNotMatch(build + action, /secrets[.[]|environment:/);
  });

  it("refuses a tag, another branch, another commit and a repeated run before anything else", () => {
    const [first] = /steps:\n([\s\S]*?)\n {6}- uses:/.exec(build).slice(1);
    assert.match(
      first,
      /if: github\.ref != 'refs\/heads\/secondfire\/linea-attiva' \|\| github\.run_attempt != 1 \|\| inputs\.commit != github\.sha\n/,
    );
    assert.match(first, /exit 1$/);
  });

  it("signs only when asked, in the environment that waits for an approval", () => {
    assert.match(sign, /\n {4}needs: build\n {4}if: inputs\.send\n/);
    assert.match(sign, /\n {4}environment: testflight\n/);
    const guard = sign.indexOf("ios-testflight.py guard");
    assert.ok(guard > 0 && guard < sign.indexOf("secrets."));
    assert.doesNotMatch(sign, /pnpm|npm |setup-node|secondfire-ios-build/);
    assert.match(sign, /\n {8}if: always\(\)\n[\s\S]*ios-testflight\.py clean"\n$/);
  });

  it("lets no other workflow or job ask for that environment or its keys", () => {
    // Every way to name it, and a name decided only when the workflow runs.
    const asks = (text) => {
      const code = text.replace(/(^|\s)#.*/g, "").replace(/secondfire-ios-testflight\.yml/g, "");
      const named = /^[^\n:]*\benvironment\b[^\n:]*:[^\n]*(?:\n\s+(?:name|url):[^\n]*)*/gim;
      return (code.match(named) ?? []).filter((found) => /testflight|\$\{\{/i.test(found)).length;
    };
    for (const [example, count] of [
      ["    environment: testflight", 1],
      ["    environment: { name: TestFlight }", 1],
      ["    environment:\n      url: https://example.com\n      name: 'testflight'", 1],
      [`    environment: \${{ inputs.place }}`, 1],
      ["    environment: desktop-release # not testflight", 0],
    ])
      assert.equal(asks(example), count, example);
    for (const file of readdirSync(path.join(root, ".github/workflows"))) {
      const own = file === "secondfire-ios-testflight.yml";
      const text = read(`.github/workflows/${file}`);
      assert.equal(asks(text), own ? 1 : 0, file);
      if (!own) assert.doesNotMatch(text, /secrets\.(IOS_|APP_STORE_CONNECT_)/, file);
    }
  });

  it("pins every action and the Xcode, and uses no cache", () => {
    for (const [, name] of files.matchAll(/uses: (\S+)/g))
      if (!name.startsWith("./")) assert.match(name, /@[0-9a-f]{40}$/);
    assert.doesNotMatch(files, /actions\/cache|setup-workspace|cache:|Xcode_\*|xcode-select/);
    for (const text of [sign, action]) assert.match(text, /ios-testflight\.py xcode/);
  });
});
