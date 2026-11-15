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
  expect(Object.values(catalog).filter((entry) => entry.context === "Koala nose")).toHaveLength(8);
  expect(Object.values(catalog).filter((entry) => entry.context === "Koala ears")).toHaveLength(5);
  i18n.load(
    "it",
    Object.fromEntries(Object.entries(catalog).map(([id, entry]) => [id, entry.translation ?? ""])),
  );
  const previousLocale = i18n.locale || "en";
  try {
    i18n.activate("it");
    expect(koalaAppearanceLabels().noses.lungo).toBe("Lungo");
    expect(i18n._("Long")).toBe("Long");
  } finally {
    i18n.activate(previousLocale);
  }
});
