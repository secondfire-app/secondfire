import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import { desktopActivitySchema } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import type { BrowserWindow, MenuItemConstructorOptions, WebContents } from "electron";
import { app, nativeImage, powerMonitor } from "electron";
import { desktop } from "../desktop-state.js";
import { handleIpc } from "../ipc/ipc.js";
import { createNotch } from "./activity-notch.js";
import { activityMenu } from "./activity-view.js";

const PREFERENCE = "secondfire-activity.json";

/**
 * Keeps what the signed-in page says is waiting and under way, and shows it on macOS in the
 * menu bar menu and around the camera housing. Nothing happens until a page sends some,
 * which only the new look does.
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
  let locked = false;
  let listening = false;
  let inNotch: boolean | undefined;
  const followed = new WeakSet<WebContents>();
  const images = new Map<string, Electron.NativeImage>();

  const current = () => {
    const win = desktop.mainWindow;
    return !locked && owner && win && !win.isDestroyed() && win.webContents === owner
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
    win.webContents.send("desktop.activity.open", target);
  }

  const notch = createNotch({
    show: () => (showInNotch() ? current() : null),
    open,
    screensChanged: () => update(),
  });

  function update() {
    notch.render();
    changed();
  }

  function drop() {
    activity = null;
    images.clear();
    update();
  }

  /** A locked or sleeping screen shows nothing; coming back, the page reads again. */
  function listen() {
    if (listening) return;
    listening = true;
    const hide = () => {
      locked = true;
      drop();
    };
    const back = () => {
      locked = false;
      if (owner && !owner.isDestroyed()) owner.send("desktop.activity.read");
    };
    powerMonitor.on("lock-screen", hide);
    powerMonitor.on("suspend", hide);
    powerMonitor.on("user-did-resign-active", hide);
    powerMonitor.on("unlock-screen", back);
    powerMonitor.on("resume", back);
    powerMonitor.on("user-did-become-active", back);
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
    if (!parsed.success) return;
    if (!parsed.data && !activity) return;
    listen();
    if (!followed.has(sender)) {
      followed.add(sender);
      const clear = () => {
        if (owner === sender && !desktop.quitting) drop();
      };
      sender.on("did-navigate", clear);
      sender.on("render-process-gone", clear);
      sender.once("destroyed", clear);
      app.once("will-quit", () => notch.close());
    }
    owner = sender;
    activity = locked ? null : parsed.data;
    update();
  });

  return {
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
