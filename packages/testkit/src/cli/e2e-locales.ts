type Filters = { grep?: string; shard?: string };

/** Playwright applies the same file, grep and shard filters to both locale groups. */
export function e2eLocaleRuns(spec?: string, filters: Filters = {}) {
  return [
    { spec, defaultLocale: "en", ...filters },
    { spec: spec ?? "italian-locale.spec.ts", defaultLocale: "", ...filters },
  ];
}

type ListedSuite = { specs?: unknown[]; suites?: ListedSuite[] };

/** --list uses the real Playwright selection, without launching a browser or web server. */
export function hasListedE2eTests(report: ListedSuite): boolean {
  return Boolean(report.specs?.length || report.suites?.some(hasListedE2eTests));
}
