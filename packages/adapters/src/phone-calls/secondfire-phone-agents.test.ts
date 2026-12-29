import { expect, it } from "vitest";
import { phoneLanguage } from "./secondfire-phone-agents.js";

it.each([
  ["Italian", "en", "it"],
  ["italiano", null, "it"],
  ["Inglese", "it", "en"],
  ["français", "it", "fr"],
  ["it", "en", "it"],
  [null, "en-GB", "en"],
  ["Klingon", "it-IT", "it"],
  [undefined, null, "it"],
])("reads the call's language from %s with the account in %s", (named, locale, code) => {
  expect(phoneLanguage(named, locale)).toBe(code);
});
