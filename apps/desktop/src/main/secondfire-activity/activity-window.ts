import { bestEffort } from "@secondfire/logging";
import { app, BrowserWindow } from "electron";
import { pointWindows } from "../windows/app-lifetime.js";
import { actionOf, COLLAPSE } from "./activity-view.js";

/**
 * A window that only shows a generated page: no script, no reach, and every link read as a
 * request. It keeps track of the link under the keyboard, so a redraw can put it back there.
 */
export function createActivityWindow({
  follow,
  closed,
}: {
  follow: (action: string | null) => void;
  closed: () => void;
}) {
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
  let focused: string | null = null;
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => {
    event.preventDefault();
    follow(actionOf(event.url));
  });
  contents.on("update-target-url", (_event, url) => {
    if (win.isFocused()) focused = actionOf(url) ?? focused;
  });
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.key !== "Escape") return;
    event.preventDefault();
    follow(COLLAPSE);
  });
  contents.on("render-process-gone", closed);
  return {
    win,
    /** The link the keyboard was last on. */
    focused: () => focused,
    async load(html: string): Promise<boolean> {
      const loaded = await bestEffort(
        "draw the activity",
        win
          .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
          .then(() => true as const),
      );
      return loaded === true && !win.isDestroyed();
    },
  };
}

export type ActivityWindow = ReturnType<typeof createActivityWindow>;
