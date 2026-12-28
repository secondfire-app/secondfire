let shown = typeof document !== "undefined" && document.documentElement.dataset.look === "new";

/**
 * Whether this window draws the new look now. It starts from what `public/theme.js` painted, so it
 * answers before the session is known, and it needs no component.
 */
export function newLookShown(): boolean {
  return shown;
}

export function setNewLookShown(on: boolean): void {
  shown = on;
}

/** The bar and the margin beside the page, as `frame/frame.css` lays them out. */
const FRAME_WIDTH = 104;

/** What the frame takes from the window's width, for panels that share the rest. */
export function frameWidth(): number {
  return shown ? FRAME_WIDTH : 0;
}
