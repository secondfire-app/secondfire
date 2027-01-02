import type { Menu, Tray } from "electron";

/**
 * Pops the menu up in a way that can be undone. Electron closes only the menu the symbol owns, not
 * one handed to `popUpContextMenu`, so the symbol owns it for as long as it is open.
 */
export function createMenuPopup({
  tray,
  closed,
}: {
  tray: () => Tray | undefined;
  /** The symbol can take its own click again. */
  closed: () => void;
}) {
  let open: Menu | null = null;
  return {
    isOpen: () => open !== null,
    show(menu: Menu) {
      const symbol = tray();
      if (!symbol || open) return;
      open = menu;
      symbol.setContextMenu(menu);
      menu.once("menu-will-close", () => {
        // macOS runs the chosen row right after this, and it needs the menu until then.
        setImmediate(() => {
          if (open !== menu) return;
          open = null;
          closed();
        });
      });
      symbol.popUpContextMenu();
    },
    close() {
      tray()?.closeContextMenu();
      open = null;
    },
  };
}
