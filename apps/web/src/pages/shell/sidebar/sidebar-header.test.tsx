// @vitest-environment jsdom

import type { RakazoDesktop } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarHeader } from "./sidebar-header";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../../components/IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => root.unmount());
  client.clear();
  host.remove();
  delete window.rakazoDesktop;
  vi.unstubAllGlobals();
});

const noop = () => undefined;

function renderHeader(mini = false) {
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SidebarHeader
            mini={mini}
            createMenuOpen={false}
            setCreateMenuOpen={noop}
            activityMode={false}
            toggleActivityMode={noop}
            setBotsSidebarCollapsedPref={noop}
            bots={[]}
            setMobileSidebarOpen={noop}
            setPanel={noop}
            navigate={noop}
            setNewSpaceOpen={noop}
            openAgentImport={noop}
            setCreateBotOpen={noop}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  return host.firstElementChild!;
}

it.each([
  ["in a browser", undefined],
  ["with a native Windows frame", { platform: "win32", nativeWindowFrame: true } as RakazoDesktop],
] as const)("uses the compact header %s", (_surface, desktop) => {
  window.rakazoDesktop = desktop;
  const header = renderHeader();
  expect(header.querySelectorAll('[aria-label="Minimize bots"]')).toHaveLength(1);
  expect(header.querySelector('div.app-drag[aria-hidden="true"]')).toBeNull();

  const miniHeader = renderHeader(true);
  expect(miniHeader.classList).toContain("pt-2");
  expect(miniHeader.classList).not.toContain("pt-5");
});

it("clears the macOS traffic lights with the rail disabled", () => {
  window.rakazoDesktop = { platform: "darwin" } as RakazoDesktop;
  const header = renderHeader();
  const spacer = header.querySelector<HTMLDivElement>('div.app-drag[aria-hidden="true"]');
  expect(spacer?.style.width).toBe("72px");

  const miniHeader = renderHeader(true);
  expect(miniHeader.classList).toContain("pt-4");
  expect(miniHeader.querySelector('[aria-label="Show bots"]')).not.toBeNull();
});

it("shows frameless Linux controls with the rail disabled", () => {
  window.rakazoDesktop = { platform: "linux" } as RakazoDesktop;
  const header = renderHeader();
  const chrome = header.querySelector("div.app-drag");
  const buttons = [...(chrome?.querySelectorAll("button") ?? [])];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Close",
    "Minimize",
    "Fullscreen",
  ]);

  const miniHeader = renderHeader(true);
  expect(miniHeader.classList).toContain("pt-4");
  expect(miniHeader.querySelector('[aria-label="Show bots"]')).not.toBeNull();
});
