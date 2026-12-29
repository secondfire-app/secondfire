import { createLatestGate } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";
import type { Rectangle } from "electron";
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
    // Following it can close this very window, which must first be done with the event. One closed
    // meanwhile offered what may no longer show.
    setImmediate(() => {
      if (!win.isDestroyed()) follow(actionOf(event.url));
    });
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
  let drawn = "";
  const draws = createLatestGate();
  return {
    win,
    /** The link the keyboard was last on. */
    focused: () => focused,
    /**
     * Draws a page and shows the window once it is there. `still` is the page without what
     * only animates it in, so the same thing is not drawn twice. A page that fails closes the
     * window, unless a newer one is already on its way there.
     */
    draw(bounds: Rectangle, html: string, reveal: () => void, still = html) {
      const next = JSON.stringify([bounds, still]);
      if (next === drawn) return;
      drawn = next;
      const isLatest = draws.begin();
      const overtaken = () => !isLatest() || win.isDestroyed();
      win.setBounds(bounds);
      void bestEffort(
        "draw the activity",
        win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).then(
          () => true,
          (error: unknown) => {
            if (!overtaken()) throw error;
          },
        ),
      ).then((loaded) => {
        if (overtaken()) return;
        if (!loaded) closed();
        else if (!win.isVisible()) reveal();
      });
    },
  };
}

export type ActivityWindow = ReturnType<typeof createActivityWindow>;
