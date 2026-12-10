// @vitest-environment node

import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { messages } from "@rakazo/i18n/locales/it/messages.po";
import { afterEach, expect, it } from "vitest";

afterEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
});

function italian() {
  i18n.loadAndActivate({ locale: "it", messages: messages as Messages });
}

it("names the bot style Koala in Italian", () => {
  italian();
  expect(t`Rakazo`).toBe("Koala");
  expect(t`Original`).toBe("Originale");
});
