import { i18n } from "@lingui/core";
import { expect, it } from "vitest";
import {
  activateUiLocale,
  dateLocaleForUi,
  getActiveUiLocale,
  getExplicitUiLocale,
  setUiLocale,
} from "./i18n/i18n";

await setUiLocale("it");

it("starts the file in English after application imports activate another locale", () => {
  expect(i18n.locale).toBe("en");
  expect(getActiveUiLocale()).toBe("en");
  expect(getExplicitUiLocale()).toBeNull();
  expect(dateLocaleForUi()).toBe("en-US");
});

it("lets a test explicitly select Italian", () => {
  activateUiLocale("it");
  expect(i18n.locale).toBe("it");
});
