import { expect, it } from "vitest";
import { desktopLocale, resolveDesktopLocale, startDesktopLocale } from "./main/i18n.js";

startDesktopLocale("es", undefined);

it("resets the desktop locale to its production default after file imports", () => {
  expect(desktopLocale()).toBe(resolveDesktopLocale(null, undefined));
  expect(desktopLocale()).toBe("it");
});
