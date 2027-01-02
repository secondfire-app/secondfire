import { i18n } from "@lingui/core";
import { DASHBOARD_CARD_GONE_ERROR, DASHBOARD_CARD_NOT_YOURS_ERROR } from "@secondfire/contracts";
import { afterEach, expect, it } from "vitest";
import catalog from "../../secondfire/messages.json" with { type: "json" };
import { errorText } from "../user-error.js";

afterEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

// The apps give their own fallback, which a readable message of the server would replace.
it.each([
  [DASHBOARD_CARD_GONE_ERROR, "Questa scheda non è più disponibile."],
  [DASHBOARD_CARD_NOT_YOURS_ERROR, "Solo chi ha avviato questo lavoro può ignorare questa scheda."],
])("says “%s” in the reader's language", (message, italian) => {
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
    ),
  });
  expect(errorText(new Error(message), "Impossibile ignorare questa scheda")).toBe(italian);
});
