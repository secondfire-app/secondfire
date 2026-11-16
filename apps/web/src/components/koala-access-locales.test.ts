import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../../../../packages/i18n/locales/", import.meta.url);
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
  (locale) => {
    expect(source.length).toBeGreaterThan(100);
    const translated = entries(locale);
    expect(translated.map((entry) => entry.key).sort()).toEqual(
      source.map((entry) => entry.key).sort(),
    );
    expect(translated.filter((entry) => !entry.translation)).toEqual([]);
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
