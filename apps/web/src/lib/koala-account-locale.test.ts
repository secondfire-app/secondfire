// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import * as locale from "./i18n";
import { UI_LOCALES } from "./ui-locale";

beforeEach(() => {
  localStorage.clear();
  locale.setCatalogLoadersForTests(
    Object.fromEntries(UI_LOCALES.map((code) => [code, async () => ({ messages: {} })])) as never,
  );
});

it("isolates two accounts without requiring an explicit sign-out", async () => {
  await locale.setUiLocaleUser("alice");
  await locale.setUiLocale("es");
  await locale.setUiLocaleUser("bob");
  expect(locale.getExplicitUiLocale()).toBeNull();
  expect(locale.getActiveUiLocale()).toBe("it");
  await locale.setUiLocale("de");
  await locale.setUiLocaleUser("alice");
  expect(locale.getActiveUiLocale()).toBe("es");
});

it("shows Italian at sign-in and ignores the unowned legacy preference", async () => {
  localStorage.setItem("rakazo.uiLocale", "es");
  await locale.bootstrapI18n();
  expect(locale.getActiveUiLocale()).toBe("it");
  await locale.setUiLocaleUser("alice");
  await locale.setUiLocale("de");
  await locale.setUiLocaleUser(null);
  expect(locale.getActiveUiLocale()).toBe("it");
  expect(locale.getExplicitUiLocale()).toBeNull();
});

it("keeps a delayed choice from restoring a departed account's language", async () => {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  locale.setCatalogLoadersForTests(
    Object.fromEntries(
      UI_LOCALES.map((code) => [
        code,
        async () => {
          if (code === "es") await wait;
          return { messages: {} };
        },
      ]),
    ) as never,
  );
  await locale.setUiLocaleUser("alice");
  const pending = locale.setUiLocale("es");
  await locale.setUiLocaleUser("bob");
  release();
  await pending;
  expect(locale.getActiveUiLocale()).toBe("it");
  expect(locale.getExplicitUiLocale()).toBeNull();
});

it("adopts the server language without reporting the device's older choice", async () => {
  await locale.setUiLocaleUser("alice");
  await locale.setUiLocale("es");
  await locale.setUiLocaleUser(null);
  await locale.setUiLocaleUser("alice");
  await locale.adoptAccountUiLocale("de");
  expect(locale.getActiveUiLocale()).toBe("de");
  expect(locale.getExplicitUiLocale()).toBeNull();
  await locale.setUiLocale("fr");
  expect(locale.getExplicitUiLocale()).toBe("fr");
});
