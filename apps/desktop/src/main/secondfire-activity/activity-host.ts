import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { DesktopActivityTarget, DesktopReport } from "@secondfire/contracts";
import { desktopReportSchema } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import type {
  BrowserWindow,
  MenuItemConstructorOptions,
  Rectangle,
  Tray,
  WebContents,
} from "electron";
import { app, nativeImage, powerMonitor } from "electron";
import { desktop } from "../desktop-state.js";
import type { IpcCaller } from "../ipc/ipc.js";
import { handleIpc } from "../ipc/ipc.js";
import { createActivityGuard } from "./activity-guard.js";
import { createNotch } from "./activity-notch.js";
import { onMainWindowChange } from "./activity-owner.js";
import { createPanel } from "./activity-panel.js";
import { createMenuPopup } from "./activity-popup.js";
import { activityMenu, hasSomething } from "./activity-view.js";
import { onSignInChange } from "./sign-in-cookie.js";

const PREFERENCE = "secondfire-activity.json";

type Sender = Pick<IpcCaller, "sender">;
type MenuContent = Pick<DesktopReport, "bots" | "unread">;

/**
 * Shows what the signed-in page reports on macOS, in the menu bar menu and around the camera
 * housing or in a panel under the menu bar symbol. `activity-guard.ts` decides when. A page that
 * never reports, as in the current look, keeps the menu and the numbers it always had for as long
 * as the screen is there to show them.
 */
export function installDesktopActivity({
  platform,
  tray,
  changed,
  fill,
  reveal,
}: {
  platform: NodeJS.Platform;
  tray: () => Tray | undefined;
  changed: () => void;
  /** Keeps a page's bots for the menu and its unread chats for the Dock. */
  fill: (page: WebContents, content: MenuContent) => void;
  reveal: (win: BrowserWindow) => unknown;
}) {
  let inNotch: boolean | undefined;
  /** Whether the menu was last built with a panel on the left button. */
  let panelInMenu = false;
  const followed = new WeakSet<WebContents>();
  const pressable = new WeakSet<WebContents>();
  const windows = new WeakSet<BrowserWindow>();
  const images = new Map<string, Electron.NativeImage>();

  const popup = createMenuPopup({ tray, closed: changed });
  const guard = createActivityGuard<WebContents, DesktopReport>({
    screen() {
      const state = powerMonitor.getSystemIdleState(60);
      // Also said during a screen saver, whose end no event tells.
      if (state === "locked") return "locked";
      return state === "active" || state === "idle" ? "free" : "unknown";
    },
    filled(page, report) {
      if (!report) images.clear();
      // Back in the current look, its number counts again as any page's that does not report.
      if (report && !report.activity) guard.release(page);
      fill(page, report ?? { bots: [], unread: 0 });
    },
    changed(closed) {
      if (closed) popup.close();
      update();
    },
    readAgain: (page) => page.send("desktop.activity.read"),
  });

  /** The page in the app's own window: one open on another server keeps to itself. */
  const page = () => {
    const win = desktop.mainWindow;
    return win && !win.isDestroyed() ? win.webContents : undefined;
  };
  const current = () => {
    const shown = page();
    return (shown && guard.shown(shown)?.activity) ?? null;
  };
  const closed = () => {
    const shown = page();
    return guard.isShut() || (!!shown && guard.holds(shown) && !guard.shown(shown));
  };
  /** For what is offered now: tells later whether nothing closed since. */
  const sameView = () => {
    const view = guard.view();
    return () => view === guard.view() && !closed();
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
    failed: () => modeChanged(),
  });

  const panel = createPanel({ show: current, open });

  function update() {
    notch.render();
    panel.render();
    changed();
  }

  /** The menu bar symbol changes what it opens as soon as the strip comes or goes. */
  function modeChanged() {
    if (panelOffered() === panelInMenu) return;
    if (panelInMenu) panel.close();
    changed();
  }

  /** Listens from the start, so a lock that comes before the first report is not missed. */
  function listen() {
    powerMonitor.on("lock-screen", () => guard.leave("locked"));
    powerMonitor.on("unlock-screen", () => guard.comeBack("locked"));
    powerMonitor.on("suspend", () => guard.leave("asleep"));
    powerMonitor.on("resume", () => guard.comeBack("asleep"));
    powerMonitor.on("user-did-resign-active", () => guard.leave("elsewhere"));
    powerMonitor.on("user-did-become-active", () => guard.comeBack("elsewhere"));
    app.once("will-quit", () => {
      notch.close();
      panel.close();
    });
  }
  if (platform === "darwin") {
    onMainWindowChange(followOwner);
    void bestEffort(
      "watch for a locked or sleeping screen",
      (async () => {
        await app.whenReady();
        listen();
      })(),
    );
  }

  function followOwner() {
    if (desktop.quitting) return;
    const shown = page();
    guard.own(shown);
    if (shown) hearPresses(shown);
    if (shown && guard.holds(shown)) followWindow(desktop.mainWindow!);
  }

  function hearPresses(shown: WebContents) {
    if (pressable.has(shown)) return;
    pressable.add(shown);
    shown.on("input-event", (_event, { type }) => {
      if (type === "mouseDown" || type === "rawKeyDown" || type === "keyDown") guard.pressed();
    });
  }

  /** The strip changes screen with the window, and holds back what the window already shows. */
  function followWindow(win: BrowserWindow) {
    if (windows.has(win)) return;
    windows.add(win);
    const redraw = () => {
      guard.uncover();
      notch.render();
      modeChanged();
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

  function follow(sender: WebContents) {
    if (followed.has(sender)) return;
    followed.add(sender);
    const unless = (tell: (page: WebContents) => void) => () => {
      if (!desktop.quitting) tell(sender);
    };
    sender.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument && !desktop.quitting) guard.departs(sender);
    });
    // Every navigation ends here, also one that failed, was called off or became a download.
    sender.on("did-stop-loading", unless(guard.stays));
    sender.on("did-navigate", unless(guard.arrives));
    sender.on("render-process-gone", unless(guard.arrives));
    const forget = onSignInChange(
      sender.session,
      () => URL.parse(sender.getURL())?.hostname,
      unless(guard.signInChanged),
    );
    sender.once("destroyed", () => {
      forget();
      unless(guard.arrives)();
      guard.release(sender);
      if (!desktop.quitting) update();
    });
  }

  handleIpc("desktop.activity.begin", ({ sender }) => {
    if (!listens()) return -1;
    follow(sender);
    guard.own(page());
    const round = guard.begin(sender);
    followOwner();
    return round;
  });

  handleIpc("desktop.activity.leave", ({ sender }) =>
    listens() && guard.holds(sender) ? guard.begin(sender) : null,
  );

  handleIpc("desktop.activity.depart", ({ sender }) => {
    if (listens()) guard.signsOut(sender);
  });

  handleIpc("desktop.activity.set", ({ sender }, value) => {
    if (!listens()) return false;
    follow(sender);
    const { data } = desktopReportSchema.safeParse(value);
    if (data) return guard.report(sender, data);
    guard.empty(sender);
    return false;
  });

  /** The panel stands in where no housing is showing the activity. */
  const panelOffered = () => {
    const shown = current();
    return !!shown && hasSomething(shown) && !notch.shown();
  };

  return {
    /** Whether nothing of the person's may show now: neither the menu's bots nor a number. */
    closed,
    /** Whether the page in the app's own window reports, so only new reads open it again. */
    reports: () => {
      const shown = page();
      return !!shown && guard.holds(shown);
    },
    sameView,
    /** The number for the Dock, which sums the windows that may show theirs. */
    dock: (unread: number) => (guard.isShut() ? 0 : unread),
    /** Lets only a page that does not report say by itself what the menu and the Dock have. */
    unlessHeld:
      <Answer>(handler: (event: Sender, value: unknown) => Answer) =>
      (event: Sender, value: unknown) => {
        if (listens()) guard.present();
        return guard.holds(event.sender) ? undefined : handler(event, value);
      },
    /** Whether the symbol opens the panel, for the menu being built. */
    hasPanel: () => {
      panelInMenu = panelOffered();
      return panelInMenu;
    },
    /** Opens or closes the panel under the menu bar symbol; false leaves the click to the menu. */
    togglePanel(bounds: Rectangle) {
      if (popup.isOpen()) return true;
      if (!panelOffered()) return false;
      panel.toggle(bounds);
      return true;
    },
    popUp: popup.show,
    menuIsUp: popup.isOpen,
    /**
     * The number beside the menu bar icon: what waits in the page that reports. In the current
     * look it is the unread chats of every window, less those of windows that report.
     */
    waiting(unread: number) {
      if (closed()) return 0;
      const reported = guard.reports().reduce((sum, report) => sum + report.unread, 0);
      return current()?.waiting ?? Math.max(0, unread - reported);
    },
    menuItems(): MenuItemConstructorOptions[] {
      const shown = current();
      if (!shown) return [];
      const still = sameView();
      const items = activityMenu(shown, (target) => still() && open(target), image);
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
