import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const vitest = path.join(
  path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs",
);
const reporter = fileURLToPath(new URL("secondfire-suite-reporter.ts", import.meta.url));
const failing = 'it("breaks", () => { throw new Error("known"); });';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "suite-reporter-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Vitest's own exit code for a run of one file, with the report judged test by test. */
function run(tests: string, teardown = "") {
  const report = path.join(folder, "report.json");
  writeFileSync(path.join(folder, "one.test.js"), tests);
  writeFileSync(path.join(folder, "setup.js"), `export const teardown = () => { ${teardown} };`);
  writeFileSync(
    path.join(folder, "vitest.config.js"),
    'export default { test: { globals: true, globalSetup: "./setup.js" } };',
  );
  const { status } = spawnSync(
    process.execPath,
    [vitest, "run", "--root", folder, `--reporter=${reporter}`],
    {
      cwd: folder,
      env: { ...process.env, SECONDFIRE_KNOWN_SUITES: "1", SECONDFIRE_SUITE_REPORT: report },
    },
  );
  const { files } = JSON.parse(readFileSync(report, "utf8"));
  return { status, failed: files[0].tests.map((test: { state: string }) => test.state) };
}

it("leaves failed tests to the report", () => {
  expect(run(failing)).toEqual({ status: 0, failed: ["failed"] });
});

it.each([
  ["while the run closes", failing, 'throw new Error("teardown")'],
  ["outside a test", `${failing} Promise.reject(new Error("loose"));`, ""],
  ["in a hook of the file", `${failing} afterAll(() => { throw new Error("hook"); });`, ""],
])("keeps an error %s in the exit code, next to a failed test", (_when, tests, teardown) => {
  expect(run(tests, teardown)).toEqual({ status: 1, failed: ["failed"] });
});
