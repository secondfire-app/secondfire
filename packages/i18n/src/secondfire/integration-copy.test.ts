import { i18n } from "@lingui/core";
import { MCP_SOURCE_PRESETS } from "@secondfire/core";
import { afterEach, expect, it } from "vitest";
import catalog from "../../secondfire/messages.json" with { type: "json" };
import { localizeSecondfireIntegrationCopy } from "./integration-copy.js";

afterEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

it("translates every built-in integration description into Italian", () => {
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
    ),
  });

  for (const { name, description } of MCP_SOURCE_PRESETS) {
    if (!description) continue;
    const translated = localizeSecondfireIntegrationCopy(description).trim();
    expect(translated, name).not.toBe("");
    expect(translated, name).not.toBe(description);
  }
});
