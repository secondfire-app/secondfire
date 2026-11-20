import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";
import { UI_LOCALES } from "../../lib/locale/ui-locale";

const compiledCatalogs = import.meta.glob<{ messages: Record<string, unknown> }>(
  "../../../../../packages/i18n/locales/*/messages.po",
  { eager: true },
);
const compiled = (locale: string) =>
  compiledCatalogs[`../../../../../packages/i18n/locales/${locale}/messages.po`]!.messages;

it("provides every memory message in all supported catalogs, including Italian plural forms", async () => {
  const catalogs = await Promise.all(
    UI_LOCALES.map(async (locale) => {
      const filename = fileURLToPath(
        new URL(`../../../../../packages/i18n/locales/${locale}/messages.po`, import.meta.url),
      );
      return {
        locale,
        catalog: await formatter().parse(readFileSync(filename, "utf8"), {
          locale,
          sourceLocale: "en",
          filename,
        }),
      };
    }),
  );
  const english = catalogs.find(({ locale }) => locale === "en")!.catalog;
  const messages = Object.entries(english).filter(([, entry]) =>
    entry.origin?.some(([file]) => file.includes("pages/memory/")),
  );
  expect(messages.length).toBeGreaterThanOrEqual(34);
  for (const { locale, catalog } of catalogs)
    for (const [id, message] of messages) {
      const entry = catalog[id];
      expect(entry?.message, `${locale}: ${id}`).toBe(message.message);
      if (locale === "it" || entry?.translation) {
        expect(entry?.translation, `${locale}: ${message.message}`).toBeTruthy();
      } else {
        expect(entry?.translation, `${locale}: ${message.message}`).toBe("");
        expect(compiled(locale)[id]).toEqual(compiled("en")[id]);
        expect(compiled(locale)[id]).toBeDefined();
      }
    }
  const italian = catalogs.find(({ locale }) => locale === "it")!.catalog;
  const count = Object.values(italian).find(
    (entry) => entry.message === "{count, plural, one {# sheet} other {# sheets}}",
  );
  expect(count?.translation).toBe("{count, plural, one {# foglio} many {# fogli} other {# fogli}}");
});

it("gives memory its own folder label and translates the path example", async () => {
  const file = fileURLToPath(
    new URL("../../../../../packages/i18n/locales/it/messages.po", import.meta.url),
  );
  const catalog = await formatter().parse(readFileSync(file, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: file,
  });
  const entries = Object.values(catalog);
  expect(entries.find((entry) => entry.message === "Search in the map")?.translation).toBe(
    "Cerca nella mappa",
  );
  expect(entries.find((entry) => entry.message === "Unfiled")?.translation).toBe("Senza cartella");
  expect(entries.find((entry) => entry.message === "agent/new-sheet.md")?.translation).toBe(
    "legale/nuovo-foglio.md",
  );
});

it("translates neural map search and first-link guidance in every catalog", async () => {
  for (const locale of UI_LOCALES) {
    const filename = fileURLToPath(
      new URL(`../../../../../packages/i18n/locales/${locale}/messages.po`, import.meta.url),
    );
    const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
      locale,
      sourceLocale: "en",
      filename,
    });
    for (const message of [
      "Clear search",
      "No sheets",
      "No sheets with this name.",
      "Connections will appear here with your next sheet.",
    ]) {
      const found = Object.entries(catalog).find(([, entry]) => entry.message === message);
      expect(found, `${locale}: ${message}`).toBeDefined();
      const [id, entry] = found!;
      const translated = entry.translation;
      if (locale === "it" || translated) {
        expect(translated, `${locale}: ${message}`).toBeTruthy();
        if (locale !== "en") expect(translated).not.toBe(message);
      } else {
        expect(translated).toBe("");
        expect(compiled(locale)[id]).toEqual(compiled("en")[id]);
        expect(compiled(locale)[id]).toBeDefined();
      }
    }
  }
});
