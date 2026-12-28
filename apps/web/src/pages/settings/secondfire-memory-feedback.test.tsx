// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog";
import { QueryClient } from "@tanstack/react-query";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { SecondfireConnectedMemory } from "./SecondfireOrganizationMemorySettings";

it.each([
  [
    "MEMORY_PERSON_KEY_REQUIRED",
    "Chiedi a chi amministra l’organizzazione di riemettere la tua chiave personale della memoria.",
  ],
  ["MEMORY_REVIEW_REQUIRES_GROUP", "Le proposte di memoria richiedono un gruppo condiviso."],
  [
    "MEMORY_SENSITIVITY_ABOVE_CLEARANCE",
    "La tua autorizzazione non consente questo livello di sensibilità della memoria.",
  ],
  [
    "MEMORY_SENSITIVITY_RAISED",
    "La memoria non è stata salvata perché contiene informazioni più sensibili.",
  ],
  ["MEMORY_TRANSFER_IN_PROGRESS", "La memoria è in trasferimento. Attendi che finisca."],
])("renders the Italian feedback for %s on Memory", async (code, expected) => {
  const locale = i18n.locale;
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, entry]) => [id, entry.translation]),
    ),
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async () =>
    Response.json({ code, message: "Fixture error" }, { status: 422 }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createQueryRoot(container, client);
  try {
    await import("@secondfire/secondfire-guide/memory");
    await act(async () =>
      root.render(<SecondfireConnectedMemory spaceId="fixture" watch={() => () => {}} />),
    );
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(expected);
    });
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
    i18n.activate(locale || "en");
  }
});
