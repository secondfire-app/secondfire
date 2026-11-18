// @vitest-environment jsdom
import { expect, it } from "vitest";
import { getActiveUiLocale, getExplicitUiLocale, setUiLocale } from "./locale/i18n";

await setUiLocale("it");

it("resets the web locale and explicit choice after file imports", () => {
  expect(getActiveUiLocale()).toBe("en");
  expect(getExplicitUiLocale()).toBeNull();
});
