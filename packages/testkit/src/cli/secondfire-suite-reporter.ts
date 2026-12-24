import { writeFileSync } from "node:fs";
import path from "node:path";
import type { Reporter, SerializedError, TestModule } from "vitest/node";
import type { SuiteReport } from "./secondfire-suite-report.js";

/**
 * Vitest's own JSON report leaves out errors raised outside a test, and those must never pass for
 * a known failure.
 */
export default class SuiteReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[], unhandled: readonly SerializedError[]) {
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
  }
}
