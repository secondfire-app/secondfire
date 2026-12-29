import { execFile } from "node:child_process";
import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import { screen } from "electron";
import { desktop } from "../desktop-state.js";
import type { Notch } from "./activity-view.js";
import {
  COLLAPSE,
  EXPAND,
  hasSomething,
  notchBounds,
  notchHeight,
  notchPage,
  offered,
  parseNotches,
} from "./activity-view.js";
import type { ActivityWindow } from "./activity-window.js";
import { createActivityWindow } from "./activity-window.js";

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
 * a screen that has one; on any other screen the menu bar symbol is the way.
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
  let surface: ActivityWindow | null = null;
  let expanded = false;
  let drawn = "";
  /** What was last animated in, so a redraw of the same thing stays still. */
  let entered = "";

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
    const closing = surface?.win;
    surface = null;
    drawn = "";
    entered = "";
    expanded = false;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }

  function follow(action: string | null) {
    if (action === EXPAND || action === COLLAPSE) {
      expanded = action === EXPAND;
      render();
      if (expanded) surface?.win.focus();
    } else if (action) {
      expanded = false;
      render();
      open(action);
    }
  }

  function create() {
    const created = createActivityWindow({ follow, closed: close });
    created.win.on("blur", () => {
      if (expanded) follow(COLLAPSE);
    });
    return created;
  }

  /** The screen's housing, if there is something to show there. */
  function place() {
    const activity = show();
    if (!activity || !hasSomething(activity)) return null;
    if (!watching) {
      watching = true;
      watchScreens();
    }
    const screenShown = display();
    const notch = notches?.get(screenShown.id);
    return notch ? { activity, screenShown, notch } : null;
  }

  function render() {
    const placed = place();
    if (!placed) return close();
    const { activity, screenShown, notch } = placed;
    const inFront = !!desktop.mainWindow?.isFocused?.();
    surface ??= create();
    const shown = surface;
    const state = {
      open: expanded,
      request: offered(activity, inFront),
      focused: shown.focused(),
    };
    const height = notchHeight(activity, notch, state);
    const bounds = notchBounds(screenShown.bounds, notch, { open: expanded, height });
    const still = notchPage(activity, notch, state);
    const next = JSON.stringify([bounds, still]);
    if (next === drawn) return;
    drawn = next;
    const arrival = `${expanded}:${height > notch.height}:${state.request?.id ?? ""}`;
    const entering = arrival !== entered;
    entered = arrival;
    shown.win.setBounds(bounds);
    shown.win.setHasShadow(expanded);
    void shown.load(notchPage(activity, notch, { ...state, entering })).then((loaded) => {
      if (surface !== shown) return;
      // A page that failed must not stay: the next change draws from nothing.
      if (!loaded) close();
      else if (!shown.win.isVisible()) shown.win.showInactive();
    });
  }

  return {
    render,
    close,
    /** Whether any screen has a housing, so the choice to use it is worth offering. */
    available: () => !!notches?.size,
    /** Whether the screen in use has one and it is showing, so no other panel is needed. */
    shown: () => !!surface,
  };
}
