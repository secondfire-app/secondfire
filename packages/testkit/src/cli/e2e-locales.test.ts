import { expect, it } from "vitest";
import { e2eLocaleRuns } from "./e2e-locales.js";

it("keeps English for an ordinary selected spec", () => {
  expect(e2eLocaleRuns("sign-in.spec.ts")).toEqual([
    { spec: "sign-in.spec.ts", defaultLocale: "en" },
  ]);
});
it("tests Italian against the product default through the project launcher", () => {
  expect(e2eLocaleRuns("italian-locale.spec.ts")).toEqual([
    { spec: "italian-locale.spec.ts", defaultLocale: "" },
  ]);
});
it("runs both locale configurations in the full suite", () => {
  expect(e2eLocaleRuns()).toEqual([
    { spec: undefined, defaultLocale: "en" },
    { spec: "italian-locale.spec.ts", defaultLocale: "" },
  ]);
});

it("does not append unrelated Italian tests to an English grep or shard", () => {
  expect(e2eLocaleRuns(undefined, true)).toEqual([{ spec: undefined, defaultLocale: "en" }]);
});
