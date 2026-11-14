import { expect, it } from "vitest";
import { e2eLocaleRuns } from "./e2e-locales.js";

it("keeps English pinned and preserves the file filter in both groups", () => {
  expect(e2eLocaleRuns("sign-in.spec.ts")).toEqual([
    { spec: "sign-in.spec.ts", defaultLocale: "en" },
    { spec: "sign-in.spec.ts", defaultLocale: "" },
  ]);
});
it("tests Italian against the product default through the project launcher", () => {
  expect(e2eLocaleRuns("italian-locale.spec.ts")).toContainEqual({
    spec: "italian-locale.spec.ts",
    defaultLocale: "",
  });
});
it("runs both locale configurations in the full suite", () => {
  expect(e2eLocaleRuns()).toEqual([
    { spec: undefined, defaultLocale: "en" },
    { spec: "italian-locale.spec.ts", defaultLocale: "" },
  ]);
});

it.each([{ grep: "Italian" }, { shard: "1/2" }, { grep: "Italian", shard: "2/2" }])(
  "keeps Italian eligible with the same Playwright filters %j",
  (filters) => {
    expect(e2eLocaleRuns(undefined, filters)).toEqual([
      { spec: undefined, defaultLocale: "en", ...filters },
      { spec: "italian-locale.spec.ts", defaultLocale: "", ...filters },
    ]);
  },
);
