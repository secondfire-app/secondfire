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
  if (!shown) return 0;
  if (typeof document === "undefined") return FRAME_WIDTH;
  const bar = document.querySelector<HTMLElement>(".look-bar");
  if (bar && window.innerWidth < 768) return 0;
  const list = document.querySelector<HTMLElement>(".look-chats[data-docked]")?.offsetWidth ?? 0;
  if (bar?.hasAttribute("data-symbols")) return 58 + 8 + list;
  return (bar?.offsetWidth ? bar.offsetWidth + 8 : FRAME_WIDTH) + list;
}
