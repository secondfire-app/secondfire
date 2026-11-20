import { readdirSync, readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";

const directory = new URL("../../../../packages/i18n/locales/", import.meta.url);
const compiledCatalogs = import.meta.glob<{ messages: Record<string, unknown> }>(
  "../../../../packages/i18n/locales/*/messages.po",
  { eager: true },
);
const compiled = (locale: string) =>
  compiledCatalogs[`../../../../packages/i18n/locales/${locale}/messages.po`]!.messages;
function entries(locale: string) {
  return readFileSync(new URL(`${locale}/messages.po`, directory), "utf8")
    .split("\n\n")
    .filter((entry) => entry.includes("koala-access"))
    .map((entry) => {
      const values: Record<string, string> = {};
      let field = "";
      for (const line of entry.split("\n")) {
        const start = /^(msgid|msgstr|msgctxt) (".*")$/.exec(line);
        if (start) {
          field = start[1]!;
          values[field] = JSON.parse(start[2]!);
        } else if (line.startsWith('"') && field) values[field] += JSON.parse(line);
      }
      return {
        key: `${values.msgctxt ?? ""}\n${values.msgid}`,
        source: values.msgid!,
        translation: values.msgstr ?? "",
      };
    });
}
const source = entries("en");
it.each(readdirSync(directory).filter((locale) => !locale.startsWith(".")))(
  "includes every access-screen message in the %s catalog",
  async (locale) => {
    expect(source.length).toBeGreaterThan(100);
    const translated = entries(locale);
    expect(translated.map((entry) => entry.key).sort()).toEqual(
      source.map((entry) => entry.key).sort(),
    );
    if (locale === "it" || locale === "en") {
      expect(translated.filter((entry) => !entry.translation)).toEqual([]);
    } else {
      const filename = new URL(`${locale}/messages.po`, directory);
      const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
        locale,
        sourceLocale: "en",
        filename: filename.pathname,
      });
      for (const [id, entry] of Object.entries(catalog)) {
        if (entry.translation || !entry.origin?.some(([file]) => file.includes("koala-access")))
          continue;
        expect(entry.translation).toBe("");
        expect(compiled(locale)[id], entry.message).toEqual(compiled("en")[id]);
        expect(compiled(locale)[id], entry.message).toBeDefined();
      }
    }
  },
);
it("uses the approved Italian names and explanation", () => {
  const italian = entries("it");
  const value = (source: string, context = "") =>
    italian.find((entry) => entry.key === `${context}\n${source}`)?.translation;
  expect(value("Who can use it")).toBe("Chi può usarlo");
  expect(value("Company administrator")).toBe("Amministratore");
  expect(value("Team leader", "Koala company role pill")).toBe("Responsabile");
  expect(value("Through the computer it can also send email and modify files.")).toBe(
    "Dal computer può anche mandare email e modificare file.",
  );
});
