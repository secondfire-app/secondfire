import { readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";

it("shows installation memory in simple Italian", async () => {
  const filename = new URL("../../../../packages/i18n/locales/it/messages.po", import.meta.url);
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: filename.pathname,
  });
  for (const [message, translation] of [
    ["Space memory", "Memoria dello spazio"],
    ["Available", "Disponibile"],
    ["Unavailable", "Non raggiungibile"],
    ["Tools: {0}", "Strumenti: {0}"],
  ])
    expect(Object.values(catalog).find((entry) => entry.message === message)?.translation).toBe(
      translation,
    );
});
