import { expect, it } from "vitest";
import type { KnownSuites, SuiteReport } from "./secondfire-suite-report.js";
import { judgeSuites } from "./secondfire-suite-report.js";

const known: KnownSuites = {
  failing: [{ file: "a.test.ts", test: "group > breaks", reason: "fixed elsewhere" }],
  skipped: [{ file: "b.test.ts", reason: "needs a server" }],
};
const run = (files: SuiteReport["files"], unhandled: string[] = []) =>
  judgeSuites({ files, unhandled }, known);
const file = (name: string, states: Record<string, string>, broken = false) => ({
  file: name,
  broken,
  tests: Object.entries(states).map(([test, state]) => ({ name: test, state })),
});

it("accepts the known failures and skips, and still shows them", () => {
  expect(
    run([
      file("a.test.ts", { "group > breaks": "failed", "group > works": "passed" }),
      file("b.test.ts", { sync: "skipped" }),
    ]),
  ).toEqual({
    failures: [],
    known: ["a.test.ts: group > breaks (fixed elsewhere)"],
    skipped: ["b.test.ts: 1 of 1 tests skipped (needs a server)"],
  });
});

it.each([
  [
    "a new failure beside a known one",
    [file("a.test.ts", { "group > breaks": "failed", "group > works": "failed" })],
  ],
  ["a known failure that passes again", [file("a.test.ts", { "group > breaks": "passed" })]],
  ["a known skip that runs again", [file("b.test.ts", { sync: "passed" })]],
  ["a new skipped file", [file("c.test.ts", { one: "skipped" })]],
  ["a file that fails outside its tests", [file("c.test.ts", { one: "passed" }, true)]],
])("reports %s", (_name, files) => {
  expect(run(files).failures).toHaveLength(1);
});

it("reports an error raised outside any test", () => {
  expect(run([file("c.test.ts", { one: "passed" })], ["boom"]).failures).toEqual([
    "Outside a test: boom",
  ]);
});
