// @vitest-environment jsdom

import { MemorySettingsOverlay } from "./MemorySettingsOverlay";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

const memory = vi.hoisted(() => ({
  providers: vi.fn(),
  providerConfig: vi.fn(),
  list: vi.fn(),
  budget: vi.fn(),
  connectProvider: vi.fn(),
  updateProvider: vi.fn(),
  setDefaultScope: vi.fn(),
  disconnectProvider: vi.fn(),
}));
vi.mock("../../lib/query/rpc", () => {
  const client = { memory };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values),
  }),
}));
vi.mock("../space/KnowledgeSection", () => ({ SpaceMemorySection: () => <div>Shared notes</div> }));

import type { SettingsScope } from "@rakazo/contracts";

it.each([false, true])(
  "keeps shared notes and sheets visible without external memory controls (embedded: %s)",
  async (embedded) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient();
    memory.providerConfig.mockResolvedValue({
      provider: "hindsight",
      connectionLabel: "Hindsight Cloud",
    });
    memory.providers.mockResolvedValue([{ id: "hindsight", displayName: "Hindsight" }]);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <QueryClientProvider client={client}>
              <MemorySettingsOverlay embedded={embedded} sheetsEnabled onClose={() => {}} />
            </QueryClientProvider>
          </MemoryRouter>,
        ),
      );
      expect(document.body.textContent).toContain("Shared notes");
      expect(document.body.textContent).toContain("Open memory sheets");
      expect(document.body.textContent).not.toMatch(
        /memory provider|Supermemory|Serenity|Honcho|Hindsight|API key/i,
      );
      for (const call of Object.values(memory)) expect(call).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);
