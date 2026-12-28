// @vitest-environment node

import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { messages } from "@secondfire/i18n/locales/it/messages.po";
import { expect, it } from "vitest";

it("translates the shared Space policy labels into Italian", () => {
  const previous = i18n.locale;
  i18n.loadAndActivate({ locale: "it", messages: messages as Messages });
  try {
    expect(t`Policies`).toBe("Criteri");
    expect(t`Same model for every bot`).toBe("Stesso modello per ogni bot");
    expect(t`Members can create bots`).toBe("I membri possono creare bot");
    expect(t`Limit tools`).toBe("Limita strumenti");
  } finally {
    if (previous) i18n.activate(previous);
  }
});
