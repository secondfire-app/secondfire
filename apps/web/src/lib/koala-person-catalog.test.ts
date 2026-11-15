import { readdirSync, readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";

it("ships the two person-call messages with English sources and translations in all 16 catalogs", async () => {
  const root = new URL("../../../../packages/i18n/locales/", import.meta.url);
  const locales = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect(locales).toHaveLength(16);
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
    expect(catalog["koala.person"]?.translation?.trim(), `${locale}: Person`).toBeTruthy();
    expect(notice?.translation?.trim(), `${locale}: You were mentioned`).toBeTruthy();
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
