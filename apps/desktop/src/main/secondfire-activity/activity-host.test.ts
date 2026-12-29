import type { DesktopActivity } from "@secondfire/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { installDesktopActivity } from "./activity-host.js";

type Listener = (...args: unknown[]) => void;
const electron = vi.hoisted(() => ({
  power: new Map<string, () => void>(),
  idle: "active",
  set: undefined as ((event: unknown, value: unknown) => void) | undefined,
  begin: undefined as ((event: unknown) => number) | undefined,
  inNotch: false,
}));

vi.mock("electron", () => ({
  app: { getPath: () => "/nonexistent", once: vi.fn(), whenReady: async () => {} },
  nativeImage: { createEmpty: () => ({ addRepresentation() {}, isEmpty: () => true }) },
  powerMonitor: {
    on: (name: string, listener: () => void) => electron.power.set(name, listener),
    getSystemIdleState: () => electron.idle,
  },
}));
vi.mock("../ipc/ipc.js", () => ({
  handleIpc: (name: string, handler: never) => {
    electron[name === "desktop.activity.set" ? "set" : "begin"] = handler;
  },
}));
vi.mock("./activity-notch.js", () => ({
  createNotch: () => ({
    render() {},
    close() {},
    available: () => false,
    shown: () => electron.inNotch,
  }),
}));
vi.mock("./activity-panel.js", () => ({
  createPanel: () => ({ render() {}, close() {}, toggle() {} }),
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
  requests: [],
  working: [],
};

function page() {
  const listeners = new Map<string, Listener>();
  return {
    listeners,
    send: vi.fn(),
    on: (name: string, listener: Listener) => listeners.set(name, listener),
    once: (name: string, listener: Listener) => listeners.set(name, listener),
    isDestroyed: () => false,
  };
}

describe("what the desktop app keeps of the page's activity", () => {
  let contents: ReturnType<typeof page>;
  let win: Map<string, () => void>;
  let host: ReturnType<typeof installDesktopActivity>;
  const changed = vi.fn();
  const closeMenu = vi.fn();
  const power = (...events: string[]) => {
    for (const event of events) electron.power.get(event)?.();
  };
  /** The page starts to read, and is told which round its reads answer. */
  const begin = () => electron.begin?.({ sender: contents }) ?? 0;
  const send = (value: unknown) => electron.set?.({ sender: contents }, value);
  const read = () => send({ ...activity, round: begin() });
  const shown = () => ({ waiting: host.waiting(4), covered: host.covered() });
  const SHOWN = { waiting: 2, covered: false };
  const HIDDEN = { waiting: 0, covered: true };

  function appWindow() {
    const next = page();
    win = new Map();
    desktop.mainWindow = {
      webContents: next,
      isDestroyed: () => false,
      on: (name: string, listener: () => void) => win.set(name, listener),
    } as never;
    return next;
  }

  beforeEach(async () => {
    electron.power.clear();
    electron.idle = "active";
    electron.inNotch = false;
    changed.mockReset();
    closeMenu.mockReset();
    contents = appWindow();
    host = installDesktopActivity({ platform: "darwin", changed, closeMenu, reveal: vi.fn() });
    await Promise.resolve();
  });

  it("leaves the menu alone until the page says something, and refuses what is not activity", () => {
    expect(shown()).toEqual({ waiting: 4, covered: false });
    begin();
    send({ waiting: 9 });
    expect(shown()).toEqual({ waiting: 4, covered: false });
    read();
    expect(shown()).toEqual(SHOWN);
  });

  it("covers the menu while the screen is locked, and asks the page to read again after", () => {
    read();
    power("lock-screen");
    expect(shown()).toEqual(HIDDEN);
    expect(closeMenu).toHaveBeenCalled();
    read();
    expect(shown()).toEqual(HIDDEN);
    power("unlock-screen");
    expect(contents.send).toHaveBeenCalledWith("desktop.activity.read");
    expect(shown()).toEqual(HIDDEN);
    read();
    expect(shown()).toEqual(SHOWN);
  });

  it.each([
    ["lock-screen", "unlock-screen"],
    ["suspend", "resume"],
    ["user-did-resign-active", "user-did-become-active"],
  ])("refuses after %s what was read before the return", (leave, back) => {
    const before = begin();
    power(leave);
    const during = begin();
    power(back);
    // Already on their way when the screen came back.
    send({ ...activity, round: before });
    send({ ...activity, round: during });
    expect(shown()).toEqual(HIDDEN);
    expect(host.menuItems()).toEqual([]);
    read();
    expect(shown()).toEqual(SHOWN);
  });

  it("stays covered after sleep until the screen is unlocked too", () => {
    read();
    power("lock-screen", "suspend", "resume");
    read();
    expect(shown()).toEqual(HIDDEN);
    expect(contents.send).not.toHaveBeenCalled();
    power("unlock-screen");
    read();
    expect(shown()).toEqual(SHOWN);
  });

  it("shows nothing while the system says the screen is locked, whatever it was told", () => {
    electron.idle = "locked";
    read();
    expect(shown()).toEqual(HIDDEN);
  });

  it("drops what it had when the page sends something it cannot read", () => {
    read();
    send({ waiting: 9 });
    expect(host.waiting(4)).toBe(4);
  });

  it("gives the menu back when the page stops reporting, as when the new look is turned off", () => {
    read();
    power("lock-screen", "unlock-screen");
    send(null);
    expect(shown()).toEqual({ waiting: 4, covered: false });
    power("lock-screen");
    expect(shown()).toEqual({ waiting: 4, covered: false });
  });

  it("drops it when the page is loaded again or its window is no longer the app's", () => {
    read();
    contents.listeners.get("did-navigate")?.();
    expect(host.waiting(4)).toBe(4);
    read();
    appWindow();
    expect(host.waiting(4)).toBe(4);
    expect(host.menuItems()).toEqual([]);
  });

  it("changes the way the menu opens as soon as the window reaches another screen", () => {
    electron.inNotch = true;
    read();
    expect(host.hasPanel()).toBe(false);
    changed.mockReset();
    win.get("move")?.();
    expect(changed).not.toHaveBeenCalled();
    electron.inNotch = false;
    win.get("move")?.();
    expect(changed).toHaveBeenCalledOnce();
    expect(host.hasPanel()).toBe(true);
    win.get("move")?.();
    expect(changed).toHaveBeenCalledOnce();
  });
});
