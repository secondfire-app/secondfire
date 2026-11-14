import { i18n } from "@lingui/core";
import { expect, it } from "vitest";
import "./i18n";

it("starts the file in English after application imports activate another locale", () => {
  expect(i18n.locale).toBe("en");
});

it("lets a test explicitly select Italian", () => {
  i18n.activate("it");
  expect(i18n.locale).toBe("it");
});
