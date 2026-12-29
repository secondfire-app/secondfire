import { expect, it } from "vitest";
import { phoneLanguage } from "./secondfire-phone-language.js";

it.each([
  ["Italian", "en", "it"],
  ["italiano", null, "it"],
  ["Inglese", "it", "en"],
  ["Italian (Italy)", "en", "it"],
  ["it", "en", "it"],
  [null, "en-GB", "en"],
  [undefined, null, "it"],
  // Without a checked introduction there is no call, not one in another language.
  ["français", "it", undefined],
  ["Klingon", "it-IT", undefined],
  [null, "de", undefined],
])("reads the call's language from %s with the account in %s", (named, locale, code) => {
  expect(phoneLanguage(named, locale)).toBe(code);
});
