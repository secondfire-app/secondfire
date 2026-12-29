import type { DesktopActivity } from "@secondfire/contracts";
import { beforeEach, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { createNotch } from "./activity-notch.js";
import { createPanel } from "./activity-panel.js";

type Load = { page: string; done: () => void; fail: () => void };
type Bounds = { x: number; y: number; width: number; height: number };
const electron = vi.hoisted(() => ({ windows: [] as unknown[] }));

vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} });
    loads: Load[] = [];
    bounds: Bounds | undefined;
    visible = false;
    destroyed = false;
    ignoresMouse = false;
    constructor() {
      super();
      electron.windows.push(this);
    }
    loadURL(url: string) {
      return new Promise<void>((resolve, reject) => {
        this.loads.push({
          page: decodeURIComponent(url),
          done: resolve,
          fail: () => reject(new Error("ERR_ABORTED")),
        });
      });
    }
    setBounds(bounds: Bounds) {
      this.bounds = bounds;
    }
    setIgnoreMouseEvents(ignore: boolean) {
      this.ignoresMouse = ignore;
    }
    show() {
      this.visible = true;
    }
    showInactive() {
      this.visible = true;
    }
    destroy() {
      this.destroyed = true;
    }
    isDestroyed = () => this.destroyed;
    isVisible = () => this.visible;
    isFocused = () => false;
    focus() {}
    moveTop() {}
    setAlwaysOnTop() {}
    setContentProtection() {}
    setHasShadow() {}
    setVisibleOnAllWorkspaces() {}
  }
  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea: { x: 0, y: 32, width: 1512, height: 950 },
  };
  return {
    app: { isPackaged: false, on() {}, once() {} },
    BrowserWindow,
    screen: {
      on() {},
      getPrimaryDisplay: () => display,
      getDisplayMatching: () => display,
    },
  };
});
vi.mock("node:child_process", () => ({
  execFile: (_file: string, _args: string[], _options: object, done: (...a: unknown[]) => void) =>
    done(null, JSON.stringify([{ id: 1, width: 1512, left: 663, right: 664, height: 32 }])),
}));

type FakeWindow = {
  loads: Load[];
  bounds: Bounds;
  visible: boolean;
  destroyed: boolean;
  ignoresMouse: boolean;
  webContents: { emit: (name: string, ...args: unknown[]) => void };
};
const windows = () => (electron.windows as FakeWindow[]).filter((win) => !win.destroyed);
const settle = () => new Promise((resolve) => setTimeout(resolve));
/** Finishes every page still loading. */
async function draw() {
  for (const win of windows()) for (const load of win.loads) load.done();
  await settle();
}
const contains = ({ bounds }: FakeWindow, x: number, y: number) =>
  x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height;

const activity = {
  round: 0,
  labels: {
    needsYou: "Needs you",
    all: "All",
    working: "Working",
    open: "Open",
    notNow: "Not now",
    close: "Close",
    showInNotch: "Show",
    openApp: "Open app",
    quit: "Quit",
    minutes: "min",
  },
  waiting: 1,
  quiet: false,
  requests: [{ id: "a:0", title: "Send", bot: "Quotes", detail: "", from: "" }],
  working: [],
} satisfies DesktopActivity;
let current: DesktopActivity;

beforeEach(() => {
  electron.windows.length = 0;
  desktop.mainWindow = null;
  current = activity;
});

async function openNotch() {
  const notch = createNotch({
    show: () => current,
    open: () => {},
    screensChanged: () => notch.render(),
  });
  notch.render();
  await settle();
  return notch;
}

it("keeps the strip when a page that was overtaken by a newer one fails", async () => {
  const notch = await openNotch();
  const [strip] = windows();
  current = { ...activity, waiting: 2 };
  notch.render();
  expect(strip?.loads).toHaveLength(2);
  strip?.loads[0]?.fail();
  await settle();
  strip?.loads[1]?.done();
  await settle();
  expect(notch.shown()).toBe(true);
  expect(strip).toMatchObject({ destroyed: false, visible: true });
});

it("keeps the panel when a page that was overtaken by a newer one fails", async () => {
  const panel = createPanel({ show: () => current, open: () => {} });
  panel.toggle({ x: 1200, y: 0, width: 24, height: 24 });
  const [win] = windows();
  current = { ...activity, requests: [] };
  panel.render();
  expect(win?.loads).toHaveLength(2);
  win?.loads[0]?.fail();
  await settle();
  win?.loads[1]?.done();
  await settle();
  expect(win).toMatchObject({ destroyed: false, visible: true });
});

it("closes the strip when the page it is waiting for fails", async () => {
  const notch = await openNotch();
  windows()[0]?.loads[0]?.fail();
  await settle();
  expect(notch.shown()).toBe(false);
  expect(windows()).toHaveLength(0);
});

it("puts no window over the gap between the strip and its caption", async () => {
  await openNotch();
  await draw();
  const over = (y: number) => windows().filter((win) => contains(win, 756, y)).length;
  expect(over(31)).toBe(1);
  for (let y = 32; y < 39; y++) expect(over(y)).toBe(0);
  expect(over(39)).toBe(1);
  expect(over(82)).toBe(1);
  expect(over(83)).toBe(0);
});

it("lets every click through the shadow of the open card", async () => {
  await openNotch();
  await draw();
  windows()[0]?.webContents.emit(
    "will-navigate",
    Object.assign(new Event("will-navigate"), { url: "https://activity.invalid/expand" }),
  );
  await settle();
  await draw();
  const under = windows().filter((win) => contains(win, 480, 200));
  expect(under.map(({ ignoresMouse }) => ignoresMouse)).toEqual([true]);
  const card = windows().filter((win) => contains(win, 756, 100) && !win.ignoresMouse);
  expect(card).toHaveLength(1);
});
