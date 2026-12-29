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

/**
 * Keeps what the signed-in page says is waiting and under way, and shows it on macOS in the
 * menu bar menu and around the camera housing or in a panel under the menu bar symbol.
 * Nothing is shown until a page sends some, which only the new look does.
 */
export function installDesktopActivity({
  platform,
  changed,
  reveal,
}: {
  platform: NodeJS.Platform;
  changed: () => void;
  reveal: (win: BrowserWindow) => unknown;
}) {
  let activity: DesktopActivity | null = null;
  let owner: WebContents | null = null;
  // Each is lifted only by its own event: waking from sleep does not unlock the screen.
  const away = { locked: false, asleep: false, inactive: false };
  let inNotch: boolean | undefined;
  const followed = new WeakSet<WebContents>();
  const windows = new WeakSet<BrowserWindow>();
  const images = new Map<string, Electron.NativeImage>();

  /** Whether the screen may be read by someone else. In doubt, nothing is shown. */
  const hidden = () =>
    away.locked || away.asleep || away.inactive || powerMonitor.getSystemIdleState(60) === "locked";

  const current = () => {
    const win = desktop.mainWindow;
    return owner && win && !win.isDestroyed() && win.webContents === owner && !hidden()
      ? activity
      : null;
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

  function drop() {
    activity = null;
    images.clear();
    update();
  }

  /** Listens from the start, so a lock that comes before the first summary is not missed. */
  function listen() {
    const leave = (why: keyof typeof away) => () => {
      away[why] = true;
      panel.close();
      drop();
    };
    const back = (why: keyof typeof away) => () => {
      away[why] = false;
      if (!hidden() && owner && !owner.isDestroyed()) owner.send("desktop.activity.read");
    };
    powerMonitor.on("lock-screen", leave("locked"));
    powerMonitor.on("unlock-screen", back("locked"));
    powerMonitor.on("suspend", leave("asleep"));
    powerMonitor.on("resume", back("asleep"));
    powerMonitor.on("user-did-resign-active", leave("inactive"));
    powerMonitor.on("user-did-become-active", back("inactive"));
  }
  if (platform === "darwin")
    void bestEffort(
      "watch for a locked or sleeping screen",
      (async () => {
        await app.whenReady();
        listen();
      })(),
    );

  /** The strip changes screen with the window, and holds back what the window already shows. */
  function followWindow(win: BrowserWindow) {
    if (windows.has(win)) return;
    windows.add(win);
    const redraw = () => notch.render();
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

  handleIpc("desktop.activity.set", ({ sender }, value) => {
    // Only the app's own window speaks: one open on another server keeps to itself.
    if (platform !== "darwin" || desktop.quitting || sender !== desktop.mainWindow?.webContents)
      return;
    const parsed = desktopActivitySchema.nullable().safeParse(value);
    // What cannot be read replaces nothing, and leaves nothing older on screen either.
    if (!parsed.success) return sender === owner ? drop() : undefined;
    if (!parsed.data && !activity) return;
    if (desktop.mainWindow) followWindow(desktop.mainWindow);
    if (!followed.has(sender)) {
      followed.add(sender);
      const clear = () => {
        if (owner === sender && !desktop.quitting) drop();
      };
      sender.on("did-navigate", clear);
      sender.on("render-process-gone", clear);
      sender.once("destroyed", clear);
      app.once("will-quit", () => {
        notch.close();
        panel.close();
      });
    }
    owner = sender;
    activity = hidden() ? null : parsed.data;
    update();
  });

  /** The panel stands in where no housing is showing the activity. */
  const panelOffered = () => {
    const shown = current();
    return !!shown && hasSomething(shown) && !notch.shown();
  };

  return {
    hasPanel: panelOffered,
    /** Opens or closes the panel under the menu bar symbol; false leaves the click to the menu. */
    togglePanel(bounds: Rectangle) {
      if (!panelOffered()) return false;
      panel.toggle(bounds);
      return true;
    },
    /** The number beside the menu bar icon, or null to leave the icon's own. */
    waiting: () => current()?.waiting ?? null,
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
