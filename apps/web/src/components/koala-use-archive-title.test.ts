import type { Messages } from "@lingui/core";
import { setupI18n } from "@lingui/core";
import { messages } from "@rakazo/i18n/locales/it/messages.po";
import { expect, it } from "vitest";
import { koalaUseArchiveTitle } from "./koala-use-archive-title";

it("shows the private archive title in Italian and preserves personal chat titles", () => {
  const i18n = setupI18n({ locale: "it", messages: { it: messages as Messages } });
  expect(koalaUseArchiveTitle("Imported private archive", i18n)).toBe("Archivio privato importato");
  expect(koalaUseArchiveTitle("Appunti inventati", i18n)).toBe("Appunti inventati");
});
