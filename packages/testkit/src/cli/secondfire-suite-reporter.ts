import { writeFileSync } from "node:fs";
import path from "node:path";
import type { Reporter, SerializedError, TestModule, TestRunEndReason } from "vitest/node";
import type { SuiteReport } from "./secondfire-suite-report.js";
import { nightly } from "./secondfire-suite-report.js";

/**
 * Vitest's own JSON report leaves out errors raised outside a test, and those must never pass for
 * a known failure.
 */
export default class SuiteReporter implements Reporter {
  onTestRunEnd(
    modules: readonly TestModule[],
    unhandled: readonly SerializedError[],
    reason: TestRunEndReason,
  ) {
    const report: SuiteReport = {
      files: modules.map((module) => ({
        file: path.relative(process.cwd(), module.moduleId),
        // A crashed worker leaves its file pending, with no error of its own.
        broken:
          !["passed", "failed", "skipped"].includes(module.state()) ||
          [module, ...module.children.allSuites()].some((suite) => suite.errors().length > 0),
        tests: [...module.children.allTests()].map((test) => ({
          name: test.fullName,
          state: test.result().state,
        })),
      })),
      unhandled: unhandled.map((error) => String(error.message)),
    };
    writeFileSync(process.env.SECONDFIRE_SUITE_REPORT!, JSON.stringify(report));
    // Vitest has already set its exit code. When failed tests are the only cause, the report says
    // more than the code does: cleared, the code tells only what goes wrong from here on. Not 0:
    // Vitest leaves a code that is already set as it is when it stops on an error.
    const onlyFailedTests =
      reason === "failed" &&
      report.files.length > 0 &&
      !report.unhandled.length &&
      modules.every(
        (module, index) =>
          !report.files[index]!.broken &&
          (module.ok() || report.files[index]!.tests.some(({ state }) => state === "failed")),
      );
    if (nightly() && onlyFailedTests) process.exitCode = undefined;
  }
}
