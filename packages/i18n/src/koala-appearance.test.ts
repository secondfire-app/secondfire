import { readFileSync } from "node:fs";
import { i18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";
import { koalaAppearanceLabels } from "./koala-appearance.js";

it("keeps shape translations in Koala contexts instead of changing generic words", async () => {
  const filename = new URL("../locales/it/messages.po", import.meta.url);
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: filename.pathname,
  });
  const inContext = (context: string) =>
    Object.values(catalog).filter((entry) => entry.context === context);
  expect(inContext("Koala nose")).toHaveLength(5);
  expect(inContext("Koala ears")).toHaveLength(4);
  expect(inContext("Koala fur")).toHaveLength(2);
  for (const entry of [
    ...inContext("Koala nose"),
    ...inContext("Koala ears"),
    ...inContext("Koala fur"),
  ])
    expect(entry.translation).toBeTruthy();
  i18n.load(
    "it",
    Object.fromEntries(Object.entries(catalog).map(([id, entry]) => [id, entry.translation ?? ""])),
  );
  const previousLocale = i18n.locale || "en";
  try {
    i18n.activate("it");
    expect(koalaAppearanceLabels().noses.lungo).toBe("Lungo");
    expect(koalaAppearanceLabels().ears).toEqual({
      classiche: "Tonde",
      piegate: "Piegate",
      ciuffo: "Con la frangia",
      alte: "Piccole e alte",
    });
    expect(koalaAppearanceLabels().furs).toEqual({ chiaro: "Chiaro", medio: "Medio" });
    expect(i18n._("Light")).toBe("Light");
    expect(i18n._("Long")).toBe("Long");
  } finally {
    i18n.activate(previousLocale);
  }
});
