import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import listed from "./secondfire-known-suites.json" with { type: "json" };
import type { KnownSuites, SuiteReport } from "./secondfire-suite-report.js";
import { judgeSuites, reportSuites } from "./secondfire-suite-report.js";

const known: KnownSuites = {
  failing: [{ file: "a.test.ts", test: "group > breaks", reason: "fixed elsewhere" }],
  skipped: [{ file: "b.test.ts", reason: "needs a server" }],
};
const suites = ["a.test.ts", "b.test.ts", "c.test.ts"];
const run = (files: SuiteReport["files"], unhandled: string[] = []) =>
  judgeSuites({ files, unhandled }, known, suites);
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

it("reports a known entry whose file is gone", () => {
  expect(judgeSuites({ files: [], unhandled: [] }, known, ["a.test.ts"]).failures).toEqual([
    "b.test.ts is on the known list but is not a database suite",
  ]);
});

const reported = async (
  mode: string,
  files: SuiteReport["files"],
  vitest: Promise<void>,
  list?: KnownSuites,
) => {
  vi.stubEnv("SECONDFIRE_KNOWN_SUITES", mode);
  vi.stubEnv("GITHUB_ACTIONS", undefined);
  vi.stubEnv("GITHUB_STEP_SUMMARY", undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const folder = mkdtempSync(path.join(tmpdir(), "suite-report-"));
  try {
    writeFileSync(path.join(folder, "suites.json"), JSON.stringify({ files, unhandled: [] }));
    await reportSuites(
      folder,
      [...suites, ...listed.skipped.map((entry) => entry.file)],
      vitest,
      list,
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

it("never hides an error of the run behind a known failure", async () => {
  const files = [file("a.test.ts", { "group > breaks": "failed" })];
  await reported("1", files, Promise.resolve(), known);
  await expect(
    reported("1", files, Promise.reject(new Error("vitest exited with 1")), known),
  ).rejects.toThrow("vitest exited with 1");
});

it("accepts no skipped test where nothing is known", async () => {
  const files = [file(listed.skipped[0]!.file, { one: "skipped" })];
  await reported("1", files, Promise.resolve(), listed);
  await expect(reported("none", files, Promise.resolve())).rejects.toThrow("need a look");
});
