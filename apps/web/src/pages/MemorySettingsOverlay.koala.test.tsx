// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MemorySettingsOverlay } from "./settings/MemorySettingsOverlay";

const { status } = vi.hoisted(() => ({ status: vi.fn(async () => ({ enabled: true })) }));
vi.mock("../lib/query/rpc", () => {
  const client = {
    memorySheets: { status },
    memory: {
      providers: vi.fn(async () => []),
      providerConfig: vi.fn(),
      list: vi.fn(),
      budget: vi.fn(),
    },
  };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});
vi.mock("./space/KnowledgeSection", () => ({ SpaceMemorySection: () => null }));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: import("react").ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

it.each([false, true])(
  "uses the bootstrap flag without making a status request: %s",
  async (sheetsEnabled) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    status.mockClear();
    const container = document.createElement("div");
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <MemoryRouter>
              <MemorySettingsOverlay
                embedded
                config={undefined}
                sheetsEnabled={sheetsEnabled}
                onClose={() => {}}
                onConfigChange={() => {}}
              />
            </MemoryRouter>
          </QueryClientProvider>,
        ),
      );
      expect(status).not.toHaveBeenCalled();
      expect(container.textContent?.includes("Open memory sheets")).toBe(sheetsEnabled);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
