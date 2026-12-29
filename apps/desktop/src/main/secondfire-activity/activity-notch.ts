import { execFile } from "node:child_process";
import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import { app, BrowserWindow, screen } from "electron";
import { desktop } from "../desktop-state.js";
import { pointWindows } from "../windows/app-lifetime.js";
import type { Notch } from "./activity-view.js";
import {
  actionOf,
  COLLAPSE,
  EXPAND,
  hasSomething,
  notchBounds,
  notchPage,
  openHeight,
  parseNotches,
} from "./activity-view.js";

// AppKit says where the housing is; Electron does not. Reading it needs no permission.
const READ_SCREENS = `ObjC.import("AppKit");
const screens = $.NSScreen.screens;
const out = [];
for (let i = 0; i < screens.count; i++) {
  const screen = screens.objectAtIndex(i);
  if (!screen.respondsToSelector("auxiliaryTopLeftArea")) continue;
  const left = screen.auxiliaryTopLeftArea, right = screen.auxiliaryTopRightArea;
  out.push({
    id: ObjC.unwrap(screen.deviceDescription.objectForKey("NSScreenNumber")),
    width: screen.frame.size.width,
    left: left.size.width,
    right: right.size.width,
    height: left.size.height,
  });
}
JSON.stringify(out);`;

const readScreens = () =>
  new Promise<string>((resolve, reject) => {
    execFile(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", READ_SCREENS],
      { timeout: 5000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });

/**
 * The window around the camera housing. It exists only while there is something to show on
 * a screen that has one; on any other screen the menu bar menu is the way.
 */
export function createNotch({
  show,
  open,
  screensChanged,
}: {
  show: () => DesktopActivity | null;
  open: (target: DesktopActivityTarget) => void;
  screensChanged: () => void;
}) {
  let notches: Map<number, Notch> | undefined;
  let reading = false;
  let window: BrowserWindow | null = null;
  let expanded = false;
  let drawn = "";

  function read() {
    if (reading) return;
    reading = true;
    void bestEffort(
      "read the screens' camera housing",
      readScreens().then((json) => {
        notches = parseNotches(json);
      }),
    ).finally(() => {
      reading = false;
      screensChanged();
    });
  }

  function watchScreens() {
    const again = () => read();
    screen.on("display-added", again);
    screen.on("display-removed", again);
    screen.on("display-metrics-changed", again);
    read();
  }

  let watching = false;

  /** The screen of the app's window while it shows, otherwise the main one. */
  function display() {
    const main = desktop.mainWindow;
    return main && !main.isDestroyed() && main.isVisible()
      ? screen.getDisplayMatching(main.getBounds())
      : screen.getPrimaryDisplay();
  }

  function close() {
    const closing = window;
    window = null;
    drawn = "";
    expanded = false;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }

  function follow(action: string | null) {
    if (action === EXPAND || action === COLLAPSE) {
      expanded = action === EXPAND;
      render();
      if (expanded) window?.focus();
    } else if (action) {
      expanded = false;
      render();
      open(action);
    }
  }

  function create() {
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      roundedCorners: false,
      // Lets the window sit over the menu bar.
      enableLargerThanScreen: true,
      type: "panel",
      // The first click opens it, without one spent on focus.
      acceptFirstMouse: true,
      title: "Activity",
      webPreferences: {
        javascript: false,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        devTools: !app.isPackaged,
        partition: "secondfire-activity",
      },
    });
    // It never keeps the app open by itself.
    pointWindows.add(win);
    win.setAlwaysOnTop(true, "screen-saver");
    // An unpackaged build stays visible to screenshots, so it can be checked.
    win.setContentProtection(app.isPackaged);
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    const contents = win.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => {
      event.preventDefault();
      follow(actionOf(event.url));
    });
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || input.key !== "Escape") return;
      event.preventDefault();
      follow(COLLAPSE);
    });
    contents.on("render-process-gone", close);
    win.on("blur", () => {
      if (expanded) follow(COLLAPSE);
    });
    return win;
  }

  function render() {
    const activity = show();
    if (!activity || !hasSomething(activity)) return close();
    if (!watching) {
      watching = true;
      watchScreens();
    }
    const screenShown = display();
    const notch = notches?.get(screenShown.id);
    if (!notch) return close();
    window ??= create();
    const win = window;
    const bounds = notchBounds(
      screenShown.bounds,
      notch,
      expanded ? openHeight(activity, notch) : undefined,
    );
    const page = notchPage(activity, notch, expanded);
    const next = JSON.stringify([bounds, page]);
    if (next === drawn) return;
    drawn = next;
    win.setBounds(bounds);
    void bestEffort(
      "draw the activity around the camera housing",
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`).then(() => {
        if (window === win && !win.isDestroyed() && !win.isVisible()) win.showInactive();
      }),
    );
  }

  return {
    render,
    close,
    /** Whether any screen has a housing, so the choice to use it is worth offering. */
    available: () => !!notches?.size,
  };
}
