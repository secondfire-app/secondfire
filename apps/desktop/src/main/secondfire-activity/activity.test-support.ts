import type { DesktopActivity, DesktopReport } from "@secondfire/contracts";
import type { MenuItemConstructorOptions } from "electron";
import type { Mock } from "vitest";
import { vi } from "vitest";
import { desktop } from "../desktop-state.js";

type Rows = MenuItemConstructorOptions[];
type FakeMenu = {
  rows: Rows;
  once: (name: string, listener: () => void) => void;
  closed: () => void;
};

/** What a Mac shows and says, as far as the menu bar, the Dock and the screen go. */
export const mac = {
  title: "",
  dock: 0,
  idle: "active",
  power: new Map<string, () => void>(),
  handlers: new Map<string, (event: unknown, value?: unknown) => unknown>(),
  clicks: new Map<string, (event: object, bounds: object) => void>(),
  /** The last menu built, which the next click opens. */
  menu: undefined as FakeMenu | undefined,
  /** The menu on screen, and the only one the symbol can close: its own. */
  open: undefined as FakeMenu | undefined,
  owned: undefined as FakeMenu | undefined,
  /** The strip as last drawn, on a screen that has a housing. */
  strip: null as DesktopActivity | null,
  housing: true,
  stripFailed: () => {},
  panel: null as DesktopActivity | null,
  /** The menu bar chat is in front of the symbol. */
  cover: (_covered: boolean) => {},
  /** The menu bar chat itself: whether this Mac has it, and whether it is on screen. */
  chat: { installed: false, open: false },
  /** What the app does each time another window comes to the front. */
  refreshMenu: () => {},
};

export function resetMac() {
  Object.assign(mac, { title: "", dock: 0, idle: "active", housing: true, strip: null });
  Object.assign(mac, { menu: undefined, open: undefined, owned: undefined, panel: null });
  mac.chat = { installed: false, open: false };
}

function closeOpen() {
  const closing = mac.open;
  mac.open = undefined;
  closing?.closed();
}

const image = {
  isEmpty: () => false,
  resize: (): object => image,
  getSize: () => ({ width: 1, height: 1 }),
};

export const electron = {
  app: {
    name: "Secondfire",
    getAppPath: () => "/fake/desktop",
    getPath: () => "/nonexistent",
    whenReady: async () => {},
    on() {},
    once() {},
    focus() {},
    setBadgeCount(count: number) {
      mac.dock = count;
      return true;
    },
  },
  Menu: {
    buildFromTemplate(rows: Rows) {
      const listeners: (() => void)[] = [];
      mac.menu = {
        rows,
        once: (_name, listener) => listeners.push(listener),
        closed() {
          for (const listener of listeners.splice(0)) listener();
        },
      };
      return Object.assign(mac.menu, { getMenuItemById: () => null });
    },
  },
  nativeImage: {
    createFromPath: () => image,
    createFromBitmap: () => image,
    createEmpty: () => ({ ...image, addRepresentation() {} }),
  },
  powerMonitor: {
    on: (name: string, listener: () => void) => mac.power.set(name, listener),
    getSystemIdleState: () => mac.idle,
  },
  // As Electron's own: a menu handed to `popUpContextMenu` is not the symbol's to close, and one
  // the symbol no longer owns closes.
  Tray: class {
    setTitle(title: string) {
      mac.title = title;
    }
    on(name: string, listener: () => void) {
      mac.clicks.set(name, listener);
    }
    setContextMenu(menu: FakeMenu | null) {
      if (mac.open && mac.open === mac.owned && menu !== mac.owned) closeOpen();
      mac.owned = menu ?? undefined;
    }
    popUpContextMenu(menu = mac.owned) {
      mac.open = menu;
    }
    closeContextMenu() {
      if (mac.open === mac.owned) closeOpen();
    }
    getBounds = () => ({ x: 0, y: 0, width: 24, height: 24 });
    setImage() {}
    setIgnoreDoubleClickEvents() {}
    setToolTip() {}
    destroy() {}
  },
};

export const ipc = {
  handleIpc: (name: string, handler: (event: unknown, value?: unknown) => unknown) =>
    mac.handlers.set(name, handler),
};

export const notch = {
  createNotch: ({ show, failed }: { show: () => DesktopActivity | null; failed: () => void }) => {
    let broken = false;
    mac.stripFailed = () => {
      broken = true;
      mac.strip = null;
      failed();
    };
    return {
      render() {
        broken = false;
        mac.strip = mac.housing ? show() : null;
      },
      close() {},
      available: () => mac.housing,
      shown: () => !broken && !!mac.strip,
    };
  },
};

export const panel = {
  createPanel: ({ show }: { show: () => DesktopActivity | null }) => ({
    render: () => {
      if (mac.panel) mac.panel = show();
    },
    close: () => {
      mac.panel = null;
    },
    toggle: () => {
      mac.panel = mac.panel ? null : show();
    },
  }),
};

export const miniChat = {
  installMiniChat: (tray: { coverTray: (covered: boolean) => void; closed: () => boolean }) => {
    mac.cover = tray.coverTray;
    return {
      sync() {
        if (tray.closed()) mac.chat.open = false;
      },
      get ready() {
        return mac.chat.installed;
      },
      toggle() {
        if (!mac.chat.installed || tray.closed()) return false;
        mac.chat.open = !mac.chat.open;
        return true;
      },
      dispose() {},
    };
  },
};

/** The same bot under every name a test stamps on it. */
const botId = (name: string) => name.replace(/-\d+$/, "").toLowerCase();

type Listener = (event?: unknown, value?: unknown) => void;

/** A page in a window of its own, which becomes the app's own window unless told otherwise. */
export function appPage({ front = true } = {}) {
  const page = new Map<string, Listener[]>();
  const windowEvents = new Map<string, Listener>();
  const cookies = new Set<Listener>();
  const listen = (name: string, listener: Listener) =>
    page.set(name, [...(page.get(name) ?? []), listener]);
  const send: Mock<(channel: string, value?: unknown) => void> = vi.fn();
  const sender = {
    on: listen,
    once: listen,
    send,
    isDestroyed: () => false,
    getURL: () => "https://office.example.test/app",
    session: {
      cookies: {
        on: (_name: string, listener: Listener) => cookies.add(listener),
        removeListener: (_name: string, listener: Listener) => cookies.delete(listener),
      },
    },
  };
  const win = {
    webContents: sender,
    isDestroyed: () => false,
    isMinimized: () => false,
    show() {},
    focus() {},
    on: (name: string, listener: Listener) => windowEvents.set(name, listener),
  } as never;
  if (front) desktop.mainWindow = win;
  const call = (name: string, value?: unknown) => mac.handlers.get(name)?.({ sender }, value);
  const emit = (name: string, event?: unknown, value?: unknown) => {
    for (const listener of page.get(name) ?? []) listener(event, value);
  };
  return {
    sender,
    win,
    /** Something happens to the page itself, such as another load. */
    emit,
    /** The person comes to this window, as the app learns from its focus. */
    async toFront() {
      desktop.mainWindow = win;
      mac.refreshMenu();
      await Promise.resolve();
    },
    /** The page is asked to load again, and the server has not answered yet. */
    reload: () => emit("did-start-navigation", { isMainFrame: true, isSameDocument: false }),
    /** The person does something in the window. */
    press: (type = "mouseDown") => emit("input-event", {}, { type }),
    depart: () => call("desktop.activity.depart"),
    cookie(name = "__Secure-better-auth.session_token", domain = "office.example.test") {
      for (const listener of cookies) listener({}, { name, domain });
    },
    window: (name: string) => windowEvents.get(name)?.(),
    begin: () => call("desktop.activity.begin") as number,
    leave: () => call("desktop.activity.leave") as number | null,
    report: (report: DesktopReport | null) => call("desktop.activity.set", report) as boolean,
    /** What the page tells by itself, with no round, as it does in the current look. */
    tellMenu(name: string, unread: number) {
      call("desktop.badge.set", unread);
      call("desktop.tray.setRecentBots", [{ id: botId(name), name, unread: unread > 0 }]);
    },
  };
}

export const power = (...events: string[]) => {
  for (const event of events) mac.power.get(event)?.();
};

/** Everything of the person's someone can read at the Mac, without opening the app. */
export function readable() {
  const rows = (menu: FakeMenu | undefined) =>
    menu?.rows.flatMap(({ label, click, id, role }) =>
      label && click && !id && !role && !/^(Quick Ask|Open )/.test(label) ? [label] : [],
    ) ?? [];
  return {
    title: mac.title,
    dock: mac.dock,
    menu: rows(mac.menu),
    open: rows(mac.open),
    strip: mac.strip?.requests.map(({ title }) => title) ?? [],
    panel: mac.panel?.requests.map(({ title }) => title) ?? [],
    chat: mac.chat.open,
  };
}

export const NOTHING = {
  title: "",
  dock: 0,
  menu: [],
  open: [],
  strip: [],
  panel: [],
  chat: false,
};

const LABELS = {
  needsYou: "Needs you",
  all: "All requests",
  working: "Working now",
  open: "Open",
  notNow: "Not now",
  close: "Close",
  showInNotch: "Show activity in the notch",
  openApp: "Open Secondfire",
  quit: "Quit",
  minutes: "min",
};

/** A report whose every word and number says where it comes from. */
export const reportOf = (round: number, name: string, waiting = 2, unread = 3): DesktopReport => ({
  round,
  unread,
  bots: [{ id: botId(name), name, unread: true }],
  activity: {
    labels: LABELS,
    waiting,
    quiet: false,
    requests: [{ id: `${name}:0`, title: `${name} asks`, bot: name, detail: "", from: "" }],
    working: [],
  },
});
