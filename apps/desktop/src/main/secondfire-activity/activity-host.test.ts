import type { DesktopActivity } from "@secondfire/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { installDesktopActivity } from "./activity-host.js";

type Listener = (...args: unknown[]) => void;
const electron = vi.hoisted(() => ({
  power: new Map<string, () => void>(),
  set: undefined as ((event: unknown, value: unknown) => void) | undefined,
}));

vi.mock("electron", () => ({
  app: { getPath: () => "/nonexistent", once: vi.fn() },
  nativeImage: { createEmpty: () => ({ addRepresentation() {}, isEmpty: () => true }) },
  powerMonitor: {
    on: (name: string, listener: () => void) => electron.power.set(name, listener),
  },
}));
vi.mock("../ipc/ipc.js", () => ({
  handleIpc: (_name: string, handler: (event: unknown, value: unknown) => void) => {
    electron.set = handler;
  },
}));
vi.mock("./activity-notch.js", () => ({
  createNotch: () => ({ render() {}, close() {}, available: () => false }),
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
  },
  waiting: 2,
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

  beforeEach(() => {
    electron.power.clear();
    contents = page();
    desktop.mainWindow = { webContents: contents, isDestroyed: () => false } as never;
    host = installDesktopActivity({ platform: "darwin", changed: vi.fn(), reveal: vi.fn() });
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

  it("drops it when the page is loaded again or its window is no longer the app's", () => {
    send(activity);
    contents.listeners.get("did-navigate")?.();
    expect(host.waiting()).toBeNull();
    send(activity);
    desktop.mainWindow = { webContents: page(), isDestroyed: () => false } as never;
    expect(host.waiting()).toBeNull();
    expect(host.menuItems()).toEqual([]);
  });
});
