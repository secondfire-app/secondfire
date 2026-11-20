import { readdirSync, readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";
import { UI_LOCALES } from "./locale/ui-locale";

const compiledCatalogs = import.meta.glob<{ messages: Record<string, unknown> }>(
  "../../../../packages/i18n/locales/*/messages.po",
  { eager: true },
);
const compiled = (locale: string) =>
  compiledCatalogs[`../../../../packages/i18n/locales/${locale}/messages.po`]!.messages;

it("ships the two person-call messages with English sources and translations or English fallback in every catalog", async () => {
  const root = new URL("../../../../packages/i18n/locales/", import.meta.url);
  const locales = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect([...locales].sort()).toEqual([...UI_LOCALES].sort());
  const englishFile = new URL("en/messages.po", root);
  const english = await formatter().parse(readFileSync(englishFile, "utf8"), {
    locale: "en",
    sourceLocale: "en",
    filename: englishFile.pathname,
  });
  for (const locale of locales) {
    const filename = new URL(`${locale}/messages.po`, root);
    const raw = readFileSync(filename, "utf8");
    const catalog = await formatter().parse(raw, {
      locale,
      sourceLocale: "en",
      filename: filename.pathname,
    });
    // Natural source messages use Lingui-generated IDs; the person label has an explicit ID.
    const noticeEntry = Object.entries(catalog).find(
      ([, entry]) => entry.message === "You were mentioned",
    );
    expect(noticeEntry, locale).toBeDefined();
    const notice = noticeEntry![1];
    for (const [id, message] of [
      ["koala.person", "Person"],
      [noticeEntry![0], "You were mentioned"],
    ]) {
      const entry = catalog[id!];
      expect(entry, `${locale}: ${id}`).toBeDefined();
      expect(entry?.message ?? id, `${locale}: ${id}`).toBe(english[id!]?.message ?? id);
      if (locale === "it" || locale === "en" || entry?.translation) {
        expect(entry?.translation?.trim(), `${locale}: ${message}`).toBeTruthy();
      } else {
        expect(entry?.translation).toBe("");
        expect(compiled(locale)[id!]).toEqual(compiled("en")[id!]);
        expect(compiled(locale)[id!]).toBeDefined();
      }
    }
    for (const unused of ["Persone", "Ti hanno chiamato"]) {
      expect(raw.includes(`msgid "${unused}"\n`), `${locale}: ${unused}`).toBe(false);
    }
    if (locale === "en" || locale === "it") {
      expect(catalog["koala.person"]?.translation).toBe(locale === "en" ? "Person" : "Persona");
      expect(notice?.translation).toBe(
        locale === "en" ? "You were mentioned" : "Ti hanno chiamato",
      );
    }
  }
});
