import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import { desktopActivitySchema } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import type { BrowserWindow, MenuItemConstructorOptions, Rectangle, WebContents } from "electron";
import { app, nativeImage, powerMonitor } from "electron";
import { desktop } from "../desktop-state.js";
import { handleIpc } from "../ipc/ipc.js";
import { createNotch } from "./activity-notch.js";
import { createPanel } from "./activity-panel.js";
import { activityMenu, hasSomething } from "./activity-view.js";

const PREFERENCE = "secondfire-activity.json";

/** What a page that reports said, and whether it must read again before the menu shows any. */
type Page = { activity: DesktopActivity | null; stale: boolean };

/**
 * Keeps what the signed-in page says is waiting and under way, and shows it on macOS in the
 * menu bar menu and around the camera housing or in a panel under the menu bar symbol.
 * Nothing is shown until a page reports, which only the new look does.
 */
export function installDesktopActivity({
  platform,
  changed,
  closeMenu,
  reveal,
}: {
  platform: NodeJS.Platform;
  changed: () => void;
  /** Takes down a menu that is open, whose rows can no longer be changed. */
  closeMenu: () => void;
  reveal: (win: BrowserWindow) => unknown;
}) {
  const pages = new Map<WebContents, Page>();
  // Each is lifted only by its own event: waking from sleep does not unlock the screen.
  const away = { locked: false, asleep: false, inactive: false };
  /** Grows when the screen comes back. Only a summary read since then is shown. */
  let round = 0;
  let inNotch: boolean | undefined;
  /** Whether the menu was last built with a panel on the left button. */
  let panelInMenu = false;
  const followed = new WeakSet<WebContents>();
  const windows = new WeakSet<BrowserWindow>();
  const images = new Map<string, Electron.NativeImage>();

  /** Whether the screen may be read by someone else. In doubt, nothing is shown. */
  const hidden = () =>
    away.locked || away.asleep || away.inactive || powerMonitor.getSystemIdleState(60) === "locked";

  /** What the page in the app's own window reported: one open on another server keeps to itself. */
  const reporting = () => {
    const win = desktop.mainWindow;
    return win && !win.isDestroyed() ? pages.get(win.webContents) : undefined;
  };
  const current = () => {
    const page = reporting();
    return page?.activity && !hidden() ? page.activity : null;
  };
  /** Whether the menu must keep even its own names and numbers to itself. */
  const covered = () => {
    const page = reporting();
    return !!page && (page.stale || hidden());
  };

  const preferenceFile = () => path.join(app.getPath("userData"), PREFERENCE);
  function showInNotch() {
    if (inNotch === undefined) {
      try {
        inNotch = JSON.parse(readFileSync(preferenceFile(), "utf8")).showInNotch !== false;
      } catch {
        inNotch = true;
      }
    }
    return inNotch;
  }

  function open(target: DesktopActivityTarget) {
    const win = desktop.mainWindow;
    if (!current() || !win) return;
    reveal(win);
    if (target !== "app") win.webContents.send("desktop.activity.open", target);
  }

  const notch = createNotch({
    show: () => (showInNotch() ? current() : null),
    open,
    screensChanged: () => update(),
  });

  const panel = createPanel({ show: current, open });

  function update() {
    notch.render();
    panel.render();
    changed();
  }

  function clear() {
    for (const page of pages.values()) Object.assign(page, { activity: null, stale: true });
    images.clear();
    update();
  }

  /** Listens from the start, so a lock that comes before the first summary is not missed. */
  function listen() {
    const leave = (why: keyof typeof away) => () => {
      away[why] = true;
      if (!pages.size) return;
      panel.close();
      closeMenu();
      clear();
    };
    const back = (why: keyof typeof away) => () => {
      away[why] = false;
      if (away.locked || away.asleep || away.inactive) return;
      round++;
      if (!pages.size) return;
      clear();
      for (const page of pages.keys()) page.send("desktop.activity.read");
    };
    powerMonitor.on("lock-screen", leave("locked"));
    powerMonitor.on("unlock-screen", back("locked"));
    powerMonitor.on("suspend", leave("asleep"));
    powerMonitor.on("resume", back("asleep"));
    powerMonitor.on("user-did-resign-active", leave("inactive"));
    powerMonitor.on("user-did-become-active", back("inactive"));
    app.once("will-quit", () => {
      notch.close();
      panel.close();
    });
  }
  if (platform === "darwin")
    void bestEffort(
      "watch for a locked or sleeping screen",
      (async () => {
        await app.whenReady();
        listen();
      })(),
    );

  /**
   * The strip changes screen with the window, and holds back what the window already shows.
   * Where it comes or goes, the menu bar symbol changes what it opens at once.
   */
  function followWindow(win: BrowserWindow) {
    if (windows.has(win)) return;
    windows.add(win);
    const redraw = () => {
      notch.render();
      if (panelOffered() === panelInMenu) return;
      if (panelInMenu) panel.close();
      changed();
    };
    for (const event of ["move", "show", "hide", "minimize", "restore", "focus", "blur"])
      win.on(event as "move", redraw);
  }

  function image(icon: string | undefined) {
    if (!icon) return undefined;
    let found = images.get(icon);
    if (!found) {
      found = nativeImage.createEmpty();
      found.addRepresentation({ scaleFactor: 2, dataURL: icon });
      if (images.size >= 32) images.clear();
      images.set(icon, found);
    }
    return found.isEmpty() ? undefined : found;
  }

  const listens = () => platform === "darwin" && !desktop.quitting;

  handleIpc("desktop.activity.begin", ({ sender }) => {
    if (!listens()) return -1;
    const page = pages.get(sender);
    if (page) {
      if (page.activity) closeMenu();
      page.activity = null;
    } else {
      pages.set(sender, { activity: null, stale: hidden() });
    }
    if (!followed.has(sender)) {
      followed.add(sender);
      const forget = () => {
        if (pages.delete(sender) && !desktop.quitting) update();
      };
      sender.on("did-navigate", forget);
      sender.on("render-process-gone", forget);
      sender.once("destroyed", forget);
    }
    if (desktop.mainWindow?.webContents === sender) followWindow(desktop.mainWindow);
    update();
    return round;
  });

  handleIpc("desktop.activity.set", ({ sender }, value) => {
    const page = pages.get(sender);
    if (!listens() || !page) return;
    if (value === null) pages.delete(sender);
    else {
      const { data } = desktopActivitySchema.safeParse(value);
      // Read before the screen came back, or while it was away.
      if (data && (data.round !== round || hidden())) return;
      // What cannot be read replaces nothing, and leaves nothing older on screen either.
      page.activity = data ?? null;
      if (data) page.stale = false;
      if (desktop.mainWindow?.webContents === sender) followWindow(desktop.mainWindow);
    }
    update();
  });

  /** The panel stands in where no housing is showing the activity. */
  const panelOffered = () => {
    const shown = current();
    return !!shown && hasSomething(shown) && !notch.shown();
  };

  return {
    covered,
    /** Whether the symbol opens the panel, for the menu being built. */
    hasPanel: () => {
      panelInMenu = panelOffered();
      return panelInMenu;
    },
    /** Opens or closes the panel under the menu bar symbol; false leaves the click to the menu. */
    togglePanel(bounds: Rectangle) {
      if (!panelOffered()) return false;
      panel.toggle(bounds);
      return true;
    },
    /** The number beside the menu bar icon, in place of the icon's own where a page reports. */
    waiting: (own: number) => (covered() ? 0 : (current()?.waiting ?? own)),
    menuItems(): MenuItemConstructorOptions[] {
      const shown = current();
      if (!shown) return [];
      const items = activityMenu(shown, open, image);
      if (notch.available())
        items.push(
          {
            label: shown.labels.showInNotch,
            type: "checkbox",
            checked: showInNotch(),
            click: ({ checked }) => {
              inNotch = checked;
              void bestEffort(
                "keep the camera housing choice",
                writeFile(preferenceFile(), JSON.stringify({ showInNotch: checked })),
              );
              update();
            },
          },
          { type: "separator" },
        );
      return items;
    },
  };
}
