// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MemorySettingsOverlay } from "./MemorySettingsOverlay";

const { status } = vi.hoisted(() => ({ status: vi.fn(async () => ({ enabled: true })) }));
vi.mock("../lib/space-rpc", () => ({ useSpaceRpc: () => ({ memorySheets: { status } }) }));
vi.mock("./KnowledgeSection", () => ({ SpaceMemorySection: () => null }));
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
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <MemorySettingsOverlay
              embedded
              config={undefined}
              sheetsEnabled={sheetsEnabled}
              onClose={() => {}}
              onConfigChange={() => {}}
            />
          </MemoryRouter>,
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
