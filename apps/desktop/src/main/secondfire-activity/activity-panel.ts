import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import type { Rectangle } from "electron";
import { app, screen } from "electron";
import { COLLAPSE, PANEL_WIDTH, panelHeight, panelPage, QUIT } from "./activity-view.js";
import type { ActivityWindow } from "./activity-window.js";
import { createActivityWindow } from "./activity-window.js";

/** The panel under the menu bar symbol, for a screen with no camera housing to show it around. */
export function createPanel({
  show,
  open,
}: {
  show: () => DesktopActivity | null;
  open: (target: DesktopActivityTarget) => void;
}) {
  let surface: ActivityWindow | null = null;
  let anchor: Rectangle | undefined;
  let drawn = "";

  function close() {
    const closing = surface?.win;
    surface = null;
    drawn = "";
    if (closing && !closing.isDestroyed()) closing.destroy();
  }

  function follow(action: string | null) {
    if (!action) return;
    close();
    if (action === QUIT) app.quit();
    else if (action !== COLLAPSE) open(action);
  }

  function render() {
    const activity = show();
    if (!surface || !anchor) return;
    if (!activity) return close();
    const shown = surface;
    const area = screen.getDisplayMatching(anchor).workArea;
    const height = Math.min(panelHeight(activity), area.height - 4);
    const x = Math.round(anchor.x + anchor.width / 2 - PANEL_WIDTH / 2);
    const bounds = {
      x: Math.max(area.x, Math.min(x, area.x + area.width - PANEL_WIDTH)),
      y: area.y + 2,
      width: PANEL_WIDTH,
      height,
    };
    const html = panelPage(activity, shown.focused());
    const next = JSON.stringify([bounds, html]);
    if (next === drawn) return;
    drawn = next;
    shown.win.setBounds(bounds);
    void shown.load(html).then((loaded) => {
      if (surface !== shown) return;
      if (!loaded) return close();
      if (!shown.win.isVisible()) {
        shown.win.show();
        shown.win.focus();
      }
    });
  }

  return {
    render,
    close,
    toggle(under: Rectangle) {
      if (surface) return close();
      anchor = under;
      const created = createActivityWindow({ follow, closed: close });
      surface = created;
      created.win.setHasShadow(true);
      created.win.on("blur", close);
      render();
    },
  };
}
