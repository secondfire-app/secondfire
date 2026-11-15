import { afterEach, describe, expect, it } from "vitest";
import { localeScope } from "./koala-locale-scope";
import { persistUiLocale, resolveUiLocale } from "./ui-locale";

afterEach(() => localeScope.setUser(null));

describe("Italian by default", () => {
  it.each(["en-US", "de-DE", null])("ignores browser/device language %s", (language) => {
    expect(resolveUiLocale({ stored: null, envDefault: null, navigatorLanguage: language })).toBe(
      "it",
    );
  });

  it("keeps an explicit English choice across a new bootstrap", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    localeScope.setUser("test-user");
    persistUiLocale("en", storage);
    expect(values.get(localeScope.key()!)).toBe("en");
    expect(resolveUiLocale({ storage, envDefault: null, navigatorLanguage: "it-IT" })).toBe("en");
  });
});
