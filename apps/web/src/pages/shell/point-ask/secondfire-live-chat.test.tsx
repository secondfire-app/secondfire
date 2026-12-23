// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PointAskLayout } from "./point-ask-layout";
import type { PointAsk } from "./use-point-ask";

vi.mock("./point-live", () => ({
  PointLive: ({ botId }: { botId?: string }) => <div data-live={botId ?? "none"} />,
}));

afterEach(() => vi.unstubAllGlobals());

async function openLiveFromMenu(liveChatRequired: boolean) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // Bot avatars read the reduced-motion preference.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const pointAsk = {
    bridge: { layout: vi.fn(async () => {}), close: vi.fn(async () => {}) },
    state: {
      session: 1,
      phase: "composing",
      botId: null,
      startLive: true,
      liveDeviceId: "device",
      sources: [],
    },
    bots: [{ id: "bot-1", name: "Planner", color: "#123456" }],
    active: undefined,
    live: true,
    liveChatRequired,
    navigate: vi.fn(),
  } as unknown as PointAsk;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () =>
    root.render(<PointAskLayout pointAsk={pointAsk} transcript={null} composer={null} />),
  );
  return {
    host,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

it("asks for a bot chat before Live control starts when the chat is required", async () => {
  const { host, unmount } = await openLiveFromMenu(true);
  try {
    expect(host.textContent).toContain("Choose a bot chat for Live control.");
    expect(host.querySelector("[data-live]")).toBeNull();

    const pick = [...host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Planner"),
    )!;
    await act(async () => pick.click());

    expect(host.querySelector("[data-live]")?.getAttribute("data-live")).toBe("bot-1");
  } finally {
    await unmount();
  }
});

it("starts Live control without a chat as before when no chat is required", async () => {
  const { host, unmount } = await openLiveFromMenu(false);
  try {
    expect(host.textContent).not.toContain("Choose a bot chat for Live control.");
    expect(host.querySelector("[data-live]")?.getAttribute("data-live")).toBe("none");
  } finally {
    await unmount();
  }
});
