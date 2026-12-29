// @vitest-environment jsdom
import type { DesktopRecentBot, SpaceBot } from "@secondfire/contracts";
import { RENDERER_MARK } from "@secondfire/secondfire-brand/bot-colors";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useDesktopRecentBots } from "../pages/shell/sidebar/use-desktop-recent-bots";
import { bot } from "./look.test-support";
import { setNewLook } from "./look-choice";

it("publishes the desktop menu before a photo arrives and forgets late photos on sign-out", async () => {
  const publish = vi.fn(async (_rows: DesktopRecentBot[]) => {});
  const pending = new Map<string, HTMLImageElement>();
  const latest = () => publish.mock.lastCall?.[0];
  const photo = (letter: string) => `/api/v1/bot-avatars/office/assistant/${letter.repeat(32)}`;
  const spaces = ["a", "b"].map((letter) => [
    { bots: [bot("assistant", "Agenda", { color: photo(letter) }) as SpaceBot] },
  ]);
  const retry = { current: null };
  const open = { current: vi.fn() };
  function Fixture({ version, user }: { version: number; user?: string }) {
    useDesktopRecentBots(spaces[version]!, user, 0, open, retry);
    return null;
  }

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("rakazoDesktop", { tray: { setRecentBots: publish, onOpenBot: vi.fn() } });
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    src: string,
  ) {
    pending.set(src, this);
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {},
  } as unknown as CanvasRenderingContext2D);
  const png = "data:image/png;base64,cG5n";
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(png);
  document.documentElement.dataset[RENDERER_MARK] = "true";
  setNewLook("owner", true);
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(<Fixture version={0} user="owner" />));
    await vi.dynamicImportSettled();
    expect(latest()?.[0]).toMatchObject({ name: "Agenda", icon: undefined });
    await act(async () => {
      pending.get(photo("a"))!.dispatchEvent(new Event("load"));
    });
    await vi.dynamicImportSettled();
    expect(latest()?.[0]?.icon).toBe(png);
    await act(async () => root.render(<Fixture version={1} user="owner" />));
    await vi.dynamicImportSettled();
    expect(latest()?.[0]?.icon).toBeUndefined();
    await act(async () => root.render(<Fixture version={1} />));
    const calls = publish.mock.calls.length;
    await act(async () => {
      pending.get(photo("b"))!.dispatchEvent(new Event("load"));
    });
    expect(latest()).toEqual([]);
    expect(publish).toHaveBeenCalledTimes(calls);
  } finally {
    act(() => root.unmount());
    delete document.documentElement.dataset[RENDERER_MARK];
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
