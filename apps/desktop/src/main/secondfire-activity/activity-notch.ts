import { execFile } from "node:child_process";
import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import { screen } from "electron";
import { desktop } from "../desktop-state.js";
import type { Notch } from "./activity-view.js";
import {
  COLLAPSE,
  captionBounds,
  captionPage,
  EXPAND,
  hasSomething,
  notchBounds,
  notchHeight,
  notchPage,
  offered,
  parseNotches,
  shadowBounds,
  shadowPage,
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
 * What shows around the camera housing: the strip, or the card it opens into. It exists only
 * while there is something to show on a screen that has one; on any other screen the menu bar
 * symbol is the way. The caption and the card's shadow have windows of their own, because
 * macOS has no way to let clicks through only part of one.
 */
export function createNotch({
  show,
  open,
  screensChanged,
  failed,
}: {
  show: () => DesktopActivity | null;
  open: (target: DesktopActivityTarget) => void;
  screensChanged: () => void;
  /** The strip could not be drawn, so it does not show. */
  failed: () => void;
}) {
  let notches: Map<number, Notch> | undefined;
  let reading = false;
  /** A screen changed while the screens were being read. */
  let outdated = false;
  let surface: ActivityWindow | null = null;
  let beside: { kind: "caption" | "shadow"; surface: ActivityWindow } | null = null;
  let expanded = false;
  /** What was last animated in, so a redraw of the same thing stays still. */
  let entered = "";

  function read() {
    outdated = reading;
    if (reading) return;
    reading = true;
    void bestEffort(
      "read the screens' camera housing",
      readScreens().then((json) => {
        notches = parseNotches(json);
      }),
    ).finally(() => {
      reading = false;
      if (outdated) read();
      else screensChanged();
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

  function closeBeside() {
    const closing = beside?.surface.win;
    beside = null;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }

  function close() {
    const closing = surface?.win;
    surface = null;
    entered = "";
    expanded = false;
    closeBeside();
    if (closing && !closing.isDestroyed()) closing.destroy();
  }

  /** The window next to the strip or under the card, made again when it changes what it is. */
  function besideFor(kind: "caption" | "shadow") {
    if (beside?.kind === kind) return beside.surface;
    closeBeside();
    const created = createActivityWindow({ follow, closed: closeBeside });
    if (kind === "shadow") created.win.setIgnoreMouseEvents(true);
    beside = { kind, surface: created };
    return created;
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
    const created = createActivityWindow({
      follow,
      closed() {
        close();
        failed();
      },
    });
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
    const bounds = notchBounds(screenShown.bounds, notch, {
      open: expanded,
      height: notchHeight(activity, notch, state),
    });
    const caption = captionPage(activity, state);
    const arrival = `${expanded}:${!!caption}:${state.request?.id ?? ""}`;
    const entering = arrival !== entered;
    entered = arrival;
    const drawing = { ...state, entering };
    shown.draw(
      bounds,
      notchPage(activity, notch, drawing),
      () => shown.win.showInactive(),
      notchPage(activity, notch, state),
    );
    if (expanded) {
      const { win, draw } = besideFor("shadow");
      draw(shadowBounds(bounds), shadowPage(), () => {
        win.showInactive();
        shown.win.moveTop();
      });
    } else if (caption) {
      const { win, draw } = besideFor("caption");
      const page = captionPage(activity, drawing) ?? caption;
      draw(captionBounds(bounds), page, () => win.showInactive(), caption);
    } else closeBeside();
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
