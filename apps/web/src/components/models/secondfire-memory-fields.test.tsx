// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog" with { type: "json" };
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProviderSettingsForm } from "./ProviderSettingsForm";

it("explains the note search setting in Italian and names Secondfire", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previous = i18n.locale;
  const messages = Object.fromEntries(
    Object.entries(catalog.it).map(([id, entry]) => [id, entry.translation]),
  );
  i18n.loadAndActivate({ locale: "it", messages });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <ProviderSettingsForm
          fields={[
            {
              key: "indexNotes",
              kind: "toggle",
              required: true,
              default: "false",
              label: "Send new durable notes for search",
              description:
                "The provider keeps copies even after you edit or delete notes in Secondfire.",
            },
          ]}
          busy={false}
          advancedSettings={null}
          onSubmit={vi.fn()}
        />,
      ),
    );
    expect(host.textContent).toContain("Invia per la ricerca le nuove note durature");
    expect(host.textContent).toContain("elimini le note in Secondfire");
  } finally {
    act(() => root.unmount());
    host.remove();
    if (previous) i18n.activate(previous);
    vi.unstubAllGlobals();
  }
});
