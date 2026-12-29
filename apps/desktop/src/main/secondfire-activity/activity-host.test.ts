import type { DesktopActivity } from "@secondfire/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { installDesktopActivity } from "./activity-host.js";

type Listener = (...args: unknown[]) => void;
const electron = vi.hoisted(() => ({
  power: new Map<string, () => void>(),
  idle: "active",
  set: undefined as ((event: unknown, value: unknown) => void) | undefined,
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
  handleIpc: (_name: string, handler: (event: unknown, value: unknown) => void) => {
    electron.set = handler;
  },
}));
vi.mock("./activity-notch.js", () => ({
  createNotch: () => ({ render() {}, close() {}, available: () => false, shown: () => false }),
}));
vi.mock("./activity-panel.js", () => ({
  createPanel: () => ({ render() {}, close() {}, toggle() {} }),
}));

const activity: DesktopActivity = {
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
  let host: ReturnType<typeof installDesktopActivity>;
  const send = (value: unknown) => electron.set?.({ sender: contents }, value);

  beforeEach(async () => {
    electron.power.clear();
    electron.idle = "active";
    contents = page();
    desktop.mainWindow = { webContents: contents, isDestroyed: () => false, on: vi.fn() } as never;
    host = installDesktopActivity({ platform: "darwin", changed: vi.fn(), reveal: vi.fn() });
    await Promise.resolve();
  });

  it("shows nothing until the page says something, and refuses what is not activity", () => {
    expect(host.waiting()).toBeNull();
    send({ waiting: 4 });
    expect(host.waiting()).toBeNull();
    send(activity);
    expect(host.waiting()).toBe(2);
  });

  it("drops it when the screen locks, and asks the page to read again", () => {
    send(activity);
    electron.power.get("lock-screen")?.();
    expect(host.waiting()).toBeNull();
    send(activity);
    expect(host.waiting()).toBeNull();
    electron.power.get("unlock-screen")?.();
    expect(contents.send).toHaveBeenCalledWith("desktop.activity.read");
    send(activity);
    expect(host.waiting()).toBe(2);
  });

  it("stays blank after sleep until the screen is unlocked too", () => {
    electron.power.get("lock-screen")?.();
    electron.power.get("suspend")?.();
    electron.power.get("resume")?.();
    send(activity);
    expect(host.waiting()).toBeNull();
    expect(contents.send).not.toHaveBeenCalled();
    electron.power.get("unlock-screen")?.();
    send(activity);
    expect(host.waiting()).toBe(2);
  });

  it("shows nothing while the system says the screen is locked, whatever it was told", () => {
    electron.idle = "locked";
    send(activity);
    expect(host.waiting()).toBeNull();
  });

  it("drops what it had when the page sends something it cannot read", () => {
    send(activity);
    send({ waiting: 4 });
    expect(host.waiting()).toBeNull();
  });

  it("drops it when the page is loaded again or its window is no longer the app's", () => {
    send(activity);
    contents.listeners.get("did-navigate")?.();
    expect(host.waiting()).toBeNull();
    send(activity);
    desktop.mainWindow = { webContents: page(), isDestroyed: () => false, on: vi.fn() } as never;
    expect(host.waiting()).toBeNull();
    expect(host.menuItems()).toEqual([]);
  });
});
