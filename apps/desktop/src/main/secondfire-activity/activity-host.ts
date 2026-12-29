import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { DesktopActivityTarget, DesktopReport } from "@secondfire/contracts";
import { desktopReportSchema } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging";
import type {
  BrowserWindow,
  Menu,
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
import { createPanel } from "./activity-panel.js";
import { createMenuPopup } from "./activity-popup.js";
import { activityMenu, hasSomething } from "./activity-view.js";

const PREFERENCE = "secondfire-activity.json";

type Sender = Pick<IpcCaller, "sender">;
type MenuContent = Pick<DesktopReport, "bots" | "unread">;

/**
 * Shows what the signed-in page reports on macOS, in the menu bar menu and around the camera
 * housing or in a panel under the menu bar symbol. `activity-guard.ts` decides when. A page that
 * never reports, as in the current look, keeps the menu and the numbers it always had.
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
  /** Puts a page's bots in the menu and its unread chats in the Dock. */
  fill: (page: WebContents, content: MenuContent) => void;
  reveal: (win: BrowserWindow) => unknown;
}) {
  let inNotch: boolean | undefined;
  /** Whether the menu was last built with a panel on the left button. */
  let panelInMenu = false;
  const followed = new WeakSet<WebContents>();
  const windows = new WeakSet<BrowserWindow>();
  const images = new Map<string, Electron.NativeImage>();

  const popup = createMenuPopup({ tray, closed: changed });
  const guard = createActivityGuard<WebContents, DesktopReport>({
    // True during a screen saver too, whose end no event tells.
    covered: () => powerMonitor.getSystemIdleState(60) === "locked",
    filled(page, report) {
      if (!report) {
        popup.close();
        images.clear();
      }
      fill(page, report ?? { bots: [], unread: 0 });
      if (report && !report.activity) guard.release(page);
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
    return !!shown && guard.holds(shown) && !guard.shown(shown);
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
    if (desktop.mainWindow?.webContents === sender) followWindow(desktop.mainWindow);
    if (followed.has(sender)) return;
    followed.add(sender);
    const lost = () => {
      if (!desktop.quitting) guard.close(sender);
    };
    sender.on("did-navigate", lost);
    sender.on("render-process-gone", lost);
    sender.once("destroyed", () => {
      lost();
      guard.release(sender);
      if (!desktop.quitting) update();
    });
  }

  handleIpc("desktop.activity.begin", ({ sender }) => {
    if (!listens()) return -1;
    follow(sender);
    return guard.begin(sender);
  });

  handleIpc("desktop.activity.leave", ({ sender }) =>
    listens() && guard.holds(sender) ? guard.begin(sender) : null,
  );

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
    /** Whether the page reports and nothing of it may show now. */
    closed,
    /** Lets only a page that does not report fill the menu and the Dock by itself. */
    unlessHeld:
      <Answer>(handler: (event: Sender, value: unknown) => Answer) =>
      (event: Sender, value: unknown) =>
        guard.holds(event.sender) ? undefined : handler(event, value),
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
    /** Pops the menu up for a page that reports; false leaves it to the caller. */
    popUp(menu: Menu) {
      const shown = page();
      if (!shown || !guard.holds(shown)) return false;
      popup.show(menu);
      return true;
    },
    menuIsUp: popup.isOpen,
    /** The number beside the menu bar icon, in place of the icon's own where a page reports. */
    waiting: (own: number) => (closed() ? 0 : (current()?.waiting ?? own)),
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
