import { readFileSync } from "node:fs";
import { setupI18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { withBrandName } from "@rakazo/contracts/brand";
import { expect, it } from "vitest";
import exceptions from "../../../../packages/i18n/italian-exceptions.json";

it("translates the space rules editor and its truncation warning", async () => {
  const filename = new URL("../../../../packages/i18n/locales/it/messages.po", import.meta.url);
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: filename.pathname,
  });
  for (const [message, translation] of [
    ["Space rules", "Regole comuni"],
    [
      "These rules apply to every agent in this space. Only people can edit them.",
      "Queste regole valgono per ogni agente dello spazio. Solo le persone possono modificarle.",
    ],
    [
      "Space rules exceed 8 KB. Agents receive only the beginning; the rest is left out.",
      "Le regole comuni superano 8 KB. Gli agenti ricevono solo la parte iniziale; il resto viene escluso.",
    ],
  ]) {
    expect(Object.values(catalog).find((entry) => entry.message === message)?.translation).toBe(
      translation,
    );
  }
});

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
    // Explicit Lingui IDs keep the English source in msgstr, not in the opaque msgid.
    const original = entry.translation ?? entry.message ?? id;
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
            ["peer", "name", "names"].includes(match[1]!) ? "Prova" : count,
          ]),
        );
        const rendered = local._({ id, values });
        expect(rendered, original).not.toMatch(/[{}]/);
        // A plural may select grammar while displaying names, without displaying a number.
        if (translated.includes("#") || /\{(?:count|0)\}/.test(translated))
          expect(rendered, original).toContain(new Intl.NumberFormat("it").format(count));
        if ("names" in values) expect(rendered).toContain("Prova");
      }
    }
    expect(withBrandName(translated), original).not.toContain("Rakazo");
  }
});

it("translates the installation-wide tool restriction", async () => {
  const filename = new URL("../../../../packages/i18n/locales/it/messages.po", import.meta.url);
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: filename.pathname,
  });
  expect(
    Object.values(catalog).find(
      (entry) => entry.message === "Disabled for this entire installation.",
    )?.translation,
  ).toBe("Disattivato per tutta l’installazione.");
});
