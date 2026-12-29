import { flush } from "@secondfire/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { appWindowTargets, desktop } from "../desktop-state.js";
import { installMiniChat } from "./install.js";

const fake = vi.hoisted(() => ({
  handlers: new Map<string, (event: object, ...args: unknown[]) => unknown>(),
  client: {
    ready: true,
    alert: vi.fn(() => true),
    dispose: vi.fn(),
    hide: vi.fn(),
    refresh: vi.fn(),
    resume: vi.fn(),
    showRoster: vi.fn(),
    toggle: vi.fn(() => true),
  },
}));
vi.mock("electron", () => ({ app: { getPath: () => "/nonexistent" } }));
vi.mock("../ipc/ipc.js", () => ({
  handleIpc: (name: string, handler: (event: object) => unknown) =>
    fake.handlers.set(name, handler),
}));
vi.mock("./helper.js", () => ({ miniChatBinary: () => "/helper", startMiniChat: vi.fn() }));
vi.mock("./controller.js", () => ({ createMiniChat: () => fake.client }));

afterEach(() => {
  desktop.mainWindow = null;
  desktop.currentTargetUrl = null;
});

it("puts the chat away and brings it back as the menu bar closes and opens", async () => {
  const url = "https://office.example.test";
  const cookies = { on: vi.fn(), removeListener: vi.fn() };
  const mainFrame = { url: `${url}/app` };
  const page = {
    mainFrame,
    session: { cookies },
    isDestroyed: () => false,
    on: vi.fn(),
    once: vi.fn(),
  };
  const win = { webContents: page, isDestroyed: () => false } as never;
  desktop.mainWindow = win;
  desktop.currentTargetUrl = url;
  appWindowTargets.set(win, url);
  const tray = {
    anchor: () => undefined,
    refreshMenu: () => void mini.sync(),
    openBot: vi.fn(),
    coverTray: vi.fn(),
    closed: vi.fn(() => false),
    reports: vi.fn(() => false),
  };
  const mini = installMiniChat(tray)!;
  await vi.waitFor(() => {
    fake.handlers.get("desktop.miniChat.space")?.({ sender: page }, "design");
    expect(mini.ready).toBe(true);
  });
  await flush();
  tray.closed.mockReturnValue(true);
  mini.sync();
  mini.sync();
  expect(fake.client.hide.mock.calls).toEqual([[false]]);
  tray.closed.mockReturnValue(false);
  tray.reports.mockReturnValue(true);
  mini.sync();
  mini.sync();
  expect(fake.client.resume.mock.calls).toEqual([[true]]);
  expect(fake.client.dispose).not.toHaveBeenCalled();
});
