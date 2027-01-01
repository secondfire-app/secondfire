// @vitest-environment ctrl-dom

import type { SecondfireDesktop } from "@secondfire/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarHeader } from "./sidebar-header";

vi.mock("../../../components/IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));
// SECONDFIRE: web-alias-access
vi.mock("../../../lib/spaces/space-policy", () => ({
  useMemberLimits: () => ({ botsLocked: false }),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  vi.unstubAllGlobals();
});

const noop = () => undefined;

function renderHeader(mini = false) {
  act(() =>
    root.render(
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
        openNewSection={noop}
        setNewSpaceOpen={noop}
        openAgentImport={noop}
        setCreateBotOpen={noop}
      />,
    ),
  );
  return host.firstElementChild!;
}

it.each([
  ["in a browser", undefined],
  [
    "with a native Windows frame",
    { platform: "win32", nativeWindowFrame: true } as SecondfireDesktop,
  ],
] as const)("uses the compact header %s", (_surface, desktop) => {
  window.rakazoDesktop = desktop;
  const header = renderHeader();
  const leadingActions = header.firstElementChild!;
  expect(leadingActions.children).toHaveLength(1);
  expect(leadingActions.firstElementChild?.getAttribute("aria-label")).toBe("Minimize bots");

  const miniHeader = renderHeader(true);
  expect(miniHeader.classList).toContain("pt-0.5");
  expect(miniHeader.classList).not.toContain("pt-5");
});

it("clears the macOS traffic lights with the rail disabled", () => {
  window.rakazoDesktop = { platform: "darwin" } as SecondfireDesktop;
  const header = renderHeader();
  const spacer = header.querySelector<HTMLDivElement>('div.app-drag[aria-hidden="true"]');
  expect(spacer?.style.width).toBe("72px");

  expect(renderHeader(true).classList).toContain("pt-5");
});

it("shows frameless Linux controls with the rail disabled", () => {
  window.rakazoDesktop = { platform: "linux" } as SecondfireDesktop;
  const header = renderHeader();
  const chrome = header.querySelector("div.app-drag");
  const buttons = [...(chrome?.querySelectorAll("button") ?? [])];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Close",
    "Minimize",
    "Fullscreen",
  ]);

  expect(renderHeader(true).classList).toContain("pt-5");
});

// SECONDFIRE: web-alias-access
it("omits Import an agent and New private space from the create menu when unavailable", async () => {
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "scrollIntoView",
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: noop,
  });
  try {
    act(() =>
      root.render(
        <SidebarHeader
          mini={false}
          createMenuOpen
          setCreateMenuOpen={noop}
          activityMode={false}
          toggleActivityMode={noop}
          setBotsSidebarCollapsedPref={noop}
          bots={[]}
          setMobileSidebarOpen={noop}
          setPanel={noop}
          navigate={noop}
          openNewSection={noop}
          setCreateBotOpen={noop}
        />,
      ),
    );
    // SECONDFIRE: web-alias-access
    await act(async () => {
      await import("../bots/bot-picker");
    });
    expect(document.querySelector('[data-testid="create-new-bot"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="create-new-group"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="create-new-section"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="create-import-agent"]')).toBeNull();
    expect(document.querySelector('[data-testid="create-new-space"]')).toBeNull();

    act(() =>
      root.render(
        <SidebarHeader
          mini={false}
          createMenuOpen
          setCreateMenuOpen={noop}
          activityMode={false}
          toggleActivityMode={noop}
          setBotsSidebarCollapsedPref={noop}
          bots={[]}
          setMobileSidebarOpen={noop}
          setPanel={noop}
          navigate={noop}
          openNewSection={noop}
          setNewSpaceOpen={noop}
          openAgentImport={noop}
          setCreateBotOpen={noop}
        />,
      ),
    );
    expect(document.querySelector('[data-testid="create-import-agent"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="create-new-space"]')).not.toBeNull();
  } finally {
    if (originalScrollIntoView) {
      Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
    } else {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  }
});
