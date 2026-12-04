import { readdirSync, readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";

const compiledCatalogs = import.meta.glob<{ messages: Record<string, unknown> }>(
  "../../../../packages/i18n/locales/*/messages.po",
  { eager: true },
);
const compiled = (locale: string) =>
  compiledCatalogs[`../../../../packages/i18n/locales/${locale}/messages.po`]!.messages;

it("ships the two person-call messages in all 18 catalogs, with English fallback for new Thai and Vietnamese entries", async () => {
  const root = new URL("../../../../packages/i18n/locales/", import.meta.url);
  const locales = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect(locales).toHaveLength(18);
  for (const locale of locales) {
    const filename = new URL(`${locale}/messages.po`, root);
    const raw = readFileSync(filename, "utf8");
    const catalog = await formatter().parse(raw, {
      locale,
      sourceLocale: "en",
      filename: filename.pathname,
    });
    // Natural source messages use Lingui-generated IDs; the person label has an explicit ID.
    const messages = Object.values(catalog);
    const notice = messages.find((entry) => entry.message === "You were mentioned");
    expect(catalog["koala.person"], locale).toBeDefined();
    expect(notice, locale).toBeDefined();
    for (const entry of [catalog["koala.person"]!, notice!]) {
      if ((locale === "th" || locale === "vi") && !entry.translation) {
        const id = Object.entries(catalog).find(([, value]) => value === entry)![0];
        expect(entry.translation).toBe("");
        expect(compiled(locale)[id], entry.message).toBeDefined();
        expect(compiled(locale)[id], entry.message).toEqual(compiled("en")[id]);
      } else expect(entry.translation?.trim(), `${locale}: ${entry.message}`).toBeTruthy();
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
