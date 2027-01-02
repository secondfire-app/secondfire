import { desktop } from "../desktop-state.js";

/**
 * Tells when another window becomes the app's own, or none is. Opening, closing, focusing and
 * switching servers each set it in a place of their own, so it is heard where it is kept, once
 * the code that set it has finished with the rest of its state.
 */
export function onMainWindowChange(changed: () => void) {
  let win = desktop.mainWindow;
  Object.defineProperty(desktop, "mainWindow", {
    configurable: true,
    enumerable: true,
    get: () => win,
    set(next: typeof win) {
      if (next === win) return;
      win = next;
      queueMicrotask(changed);
    },
  });
  queueMicrotask(changed);
}
