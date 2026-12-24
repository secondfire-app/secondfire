import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

export type SuiteReport = {
  files: Array<{
    file: string;
    /** The file itself failed, in its setup or while loading. */
    broken: boolean;
    tests: Array<{ name: string; state: string }>;
  }>;
  unhandled: string[];
};
/** The tests the nightly run accepts as failing or skipped, each with the reason. */
export type KnownSuites = {
  failing: Array<{ file: string; test: string; reason: string }>;
  skipped: Array<{ file: string; reason: string }>;
};
type Verdict = { failures: string[]; known: string[]; skipped: string[] };

/**
 * What a run leaves to look at: `failures` make the nightly run red, the rest is only shown.
 * `suites` are all the files of the database run, whichever part of them this one took.
 */
export function judgeSuites(
  report: SuiteReport,
  known: KnownSuites,
  suites: readonly string[],
): Verdict {
  const verdict: Verdict = { failures: [], known: [], skipped: [] };
  for (const file of new Set([...known.failing, ...known.skipped].map((entry) => entry.file)))
    if (!suites.includes(file))
      verdict.failures.push(`${file} is on the known list but is not a database suite`);
  for (const { file, broken, tests } of report.files) {
    const expected = known.failing.filter((entry) => entry.file === file);
    if (broken) verdict.failures.push(`${file}: the file failed before or after its tests`);
    for (const { name } of tests.filter((test) => test.state === "failed")) {
      const entry = expected.find((candidate) => candidate.test === name);
      if (entry) verdict.known.push(`${file}: ${name} (${entry.reason})`);
      else verdict.failures.push(`${file}: ${name}`);
    }
    for (const { test } of expected) {
      if (!tests.some(({ name, state }) => name === test && state === "failed"))
        verdict.failures.push(`${file}: ${test} no longer fails, remove it from the known list`);
    }

    const skipped = tests.filter((test) => test.state === "skipped").length;
    const allowed = known.skipped.find((entry) => entry.file === file);
    if (skipped > 0) {
      const line = `${file}: ${skipped} of ${tests.length} tests skipped`;
      verdict.skipped.push(allowed ? `${line} (${allowed.reason})` : line);
      if (!allowed) verdict.failures.push(`${line}, and the known list does not say why`);
    } else if (allowed) {
      verdict.failures.push(`${file} is no longer skipped, remove it from the known list`);
    }
  }
  verdict.failures.push(...report.unhandled.map((message) => `Outside a test: ${message}`));
  return verdict;
}

const reportFile = (reportDir: string) => path.join(reportDir, "suites.json");

export function suiteReporterArgs(reportDir: string): string[] {
  process.env.SECONDFIRE_SUITE_REPORT = reportFile(reportDir);
  rmSync(reportFile(reportDir), { force: true });
  const reporter = path.resolve("packages/testkit/src/cli/secondfire-suite-reporter.ts");
  // Naming a reporter replaces the defaults, so they are named too. At night the annotations come
  // from the verdict: Vitest's own would show the known failures as errors.
  const annotations = process.env.GITHUB_ACTIONS && !nightly() ? ["--reporter=github-actions"] : [];
  return ["--reporter=default", ...annotations, `--reporter=${reporter}`];
}

function knownSuites(): KnownSuites {
  if (process.env.SECONDFIRE_KNOWN_SUITES === "none") return { failing: [], skipped: [] };
  const list = path.resolve("packages/testkit/src/cli/secondfire-known-suites.json");
  return JSON.parse(readFileSync(list, "utf8"));
}

/**
 * Shows the skipped suites of every run, which otherwise read as passed. With
 * `SECONDFIRE_KNOWN_SUITES=1` the known list decides whether the run passed; with `none` nothing is
 * known, so a skipped test is a failure.
 */
export async function reportSuites(
  reportDir: string,
  suites: readonly string[],
  run: Promise<void>,
  known = knownSuites(),
): Promise<void> {
  const error = await run.then(
    () => undefined,
    (reason: unknown) => reason ?? new Error("Vitest failed"),
  );
  if (!existsSync(reportFile(reportDir))) throw error ?? new Error("Vitest wrote no report");
  const report: SuiteReport = JSON.parse(readFileSync(reportFile(reportDir), "utf8"));
  const verdict = judgeSuites(report, known, suites);
  publish("Skipped, not passed", "warning", verdict.skipped);
  if (!nightly()) {
    if (error) throw error;
    return;
  }
  publish("Known failures", "warning", verdict.known);
  publish("New or changed", "error", verdict.failures);
  // The reporter took the failed tests out of Vitest's exit code, so what is left is something else.
  if (error) throw error;
  if (verdict.failures.length) throw new Error("The database suites need a look, see above");
}

/** The run is judged by its report, test by test, instead of by Vitest's exit code. */
export const nightly = () => ["1", "none"].includes(process.env.SECONDFIRE_KNOWN_SUITES ?? "");

function publish(title: string, level: "warning" | "error", lines: string[]) {
  if (!lines.length) return;
  console.log(`\n${title}:\n${lines.map((line) => `  ${line}`).join("\n")}`);
  if (process.env.GITHUB_ACTIONS)
    for (const line of lines)
      console.log(
        `::${level} title=${title}::${line.replaceAll("%", "%25").replaceAll("\n", "%0A")}`,
      );
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\n`,
    );
}
