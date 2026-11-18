import { describe, expect, it } from "vitest";
import { persistUiLocale, resolveUiLocale, UI_LOCALE_STORAGE_KEY } from "./locale/ui-locale";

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
    persistUiLocale("en", storage);
    expect(values.get(UI_LOCALE_STORAGE_KEY)).toBe("en");
    expect(resolveUiLocale({ storage, envDefault: null, navigatorLanguage: "it-IT" })).toBe("en");
  });
});
