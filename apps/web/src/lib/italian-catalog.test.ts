import { readFileSync } from "node:fs";
import { setupI18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { withBrandName } from "@rakazo/contracts/brand";
import { expect, it } from "vitest";
import exceptions from "../../../../packages/i18n/italian-exceptions.json";

it("ships a complete Italian catalog with matching placeholders and plural forms", async () => {
  const read = (locale: string) => {
    const filename = new URL(
      `../../../../packages/i18n/locales/${locale}/messages.po`,
      import.meta.url,
    );
    return formatter().parse(readFileSync(filename, "utf8"), {
      locale,
      sourceLocale: "en",
      filename: filename.pathname,
    });
  };
  const source = await read("en");
  const italian = await read("it");
  // Italian adds CLDR's many branch; it must repeat other, including every marker.
  const pluralBodies = (message: string, category: string) => {
    const parts: Array<{ start: number; end: number; body: string }> = [];
    for (const match of message.matchAll(new RegExp(`\\b${category} \\{`, "g"))) {
      let depth = 1;
      const start = match.index!;
      const bodyStart = start + match[0].length;
      let end = bodyStart;
      for (; end < message.length && depth; end++) {
        if (message[end] === "{") depth++;
        if (message[end] === "}") depth--;
      }
      parts.push({ start, end, body: message.slice(bodyStart, end - 1) });
    }
    return parts;
  };
  const markers = (message: string) =>
    (message.match(/\{\w+(?=\s*[,}])|<\/?\d+\s*\/?>/g) ?? []).sort();

  expect(Object.keys(italian).sort()).toEqual(Object.keys(source).sort());
  const local = setupI18n({
    locale: "it",
    messages: {
      it: withBrandName(
        Object.fromEntries(
          Object.entries(italian).map(([id, entry]) => [id, entry.translation ?? ""]),
        ),
      ),
    },
  });
  for (const [id, entry] of Object.entries(source)) {
    const original = entry.message ?? id;
    const translated = italian[id]?.translation ?? "";
    expect(translated.trim(), original).not.toBe("");
    const many = pluralBodies(translated, "many");
    let comparable = translated;
    for (const part of [...many].reverse())
      comparable = comparable.slice(0, part.start) + comparable.slice(part.end);
    expect(markers(comparable), original).toEqual(markers(original));
    if (many.length)
      expect(
        many.map((part) => part.body),
        original,
      ).toEqual(pluralBodies(translated, "other").map((part) => part.body));
    if (translated === original) expect(exceptions, original).toHaveProperty([original]);
    if (original.includes(", plural,")) {
      for (const category of ["one", "many", "other"])
        expect(translated, original).toContain(`${category} {`);
      for (const count of [0, 1, 2, 21, 1.5, 1_000_000]) {
        const values = Object.fromEntries(
          [...original.matchAll(/\{(\w+)(?=\s*[,}])/g)].map((match) => [
            match[1],
            ["peer", "name"].includes(match[1]!) ? "Prova" : count,
          ]),
        );
        const rendered = local._({ id, values });
        expect(rendered, original).not.toMatch(/[{}]/);
        expect(rendered, original).toContain(new Intl.NumberFormat("it").format(count));
      }
    }
    expect(withBrandName(translated), original).not.toContain("Rakazo");
  }
});
