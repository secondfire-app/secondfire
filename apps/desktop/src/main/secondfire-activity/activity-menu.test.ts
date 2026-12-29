import type { DesktopActivity } from "@secondfire/contracts";
import type { MenuItemConstructorOptions } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { registerDesktopTrayQuickAsk } from "../system/tray-quick-ask.js";

const electron = vi.hoisted(() => ({
  menu: [] as MenuItemConstructorOptions[],
  title: "",
  power: new Map<string, () => void>(),
  handlers: new Map<string, (event: unknown, value?: unknown) => unknown>(),
}));
vi.mock("electron", () => {
  const image = {
    isEmpty: () => false,
    resize: () => image,
    addRepresentation() {},
  };
  return {
    app: {
      name: "Secondfire",
      getAppPath: () => "/fake/desktop",
      getPath: () => "/nonexistent",
      whenReady: async () => {},
      on() {},
      once() {},
      focus() {},
      setBadgeCount: () => true,
    },
    Menu: {
      buildFromTemplate: (items: MenuItemConstructorOptions[]) => {
        electron.menu = items;
        return { getMenuItemById: () => null };
      },
    },
    nativeImage: { createFromPath: () => image, createEmpty: () => image },
    powerMonitor: {
      on: (name: string, listener: () => void) => electron.power.set(name, listener),
      getSystemIdleState: () => "active",
    },
    Tray: class {
      setTitle(title: string) {
        electron.title = title;
      }
      on() {}
      setToolTip() {}
      setContextMenu() {}
      closeContextMenu() {}
      destroy() {}
    },
  };
});
vi.mock("../ipc/ipc.js", () => ({
  handleIpc: (name: string, handler: (event: unknown, value?: unknown) => unknown) =>
    electron.handlers.set(name, handler),
}));
vi.mock("./activity-notch.js", () => ({
  createNotch: () => ({ render() {}, close() {}, available: () => false, shown: () => true }),
}));

const activity: DesktopActivity = {
  round: 0,
  labels: {
    needsYou: "Needs you",
    all: "All requests (2)",
    working: "Working now",
    open: "Open",
    notNow: "Not now",
    close: "Close",
    showInNotch: "Show activity in the notch",
    openApp: "Open Secondfire",
    quit: "Quit",
    minutes: "min",
  },
  waiting: 2,
  quiet: false,
  requests: [{ id: "a:0", title: "Send the quote", bot: "Quotes", detail: "", from: "" }],
  working: [],
};
const sender = { on() {}, once() {}, send: vi.fn(), isDestroyed: () => false };
const call = (name: string, value?: unknown) => electron.handlers.get(name)?.({ sender }, value);
const begin = () => (call("desktop.activity.begin") as number | undefined) ?? 0;
const report = (round = begin()) => call("desktop.activity.set", { ...activity, round });
const power = (event: string) => electron.power.get(event)?.();
/** What someone at the Mac can read of the person's bots, without opening anything. */
const readable = () => ({
  title: electron.title,
  rows: electron.menu
    .map(({ label }) => label)
    .filter((label) => label && ["Design", "Send the quote", "Recent Bots"].includes(label)),
});

beforeEach(async () => {
  desktop.mainWindow = { webContents: sender, isDestroyed: () => false, on() {} } as never;
  registerDesktopTrayQuickAsk(vi.fn(), {
    platform: "darwin",
    systemRelease: "25.0.0",
  }).startTray();
  await Promise.resolve();
  call("desktop.badge.set", 4);
  call("desktop.tray.setRecentBots", [{ id: "bot-1", name: "Design", unread: true }]);
});
afterEach(() => {
  desktop.mainWindow = null;
});

it.each([
  ["lock-screen", "unlock-screen"],
  ["suspend", "resume"],
  ["user-did-resign-active", "user-did-become-active"],
])("empties the menu and its number on %s until a new read after the return", (leave, back) => {
  const before = begin();
  report(before);
  const everything = { title: "2", rows: ["Send the quote", "Recent Bots", "Design"] };
  expect(readable()).toEqual(everything);
  power(leave);
  expect(readable()).toEqual({ title: "", rows: [] });
  // The page goes on by itself while the screen is away.
  call("desktop.badge.set", 5);
  call("desktop.tray.setRecentBots", [{ id: "bot-1", name: "Design", unread: false }]);
  expect(readable()).toEqual({ title: "", rows: [] });
  power(back);
  report(before);
  expect(readable()).toEqual({ title: "", rows: [] });
  report();
  expect(readable()).toEqual(everything);
});

it("leaves the menu as it always was when no page reports, as in the current look", () => {
  const always = { title: "4", rows: ["Recent Bots", "Design"] };
  expect(readable()).toEqual(always);
  power("lock-screen");
  expect(readable()).toEqual(always);
  power("unlock-screen");
  expect(readable()).toEqual(always);
});
