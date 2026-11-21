import type { CSSProperties, RefObject } from "react";
import { useLayoutEffect, useMemo, useState } from "react";

/**
 * Koala (20/11/2026): the «@» menu opens above the field and must fit in what the screen shows
 * between its top and the field, also with the phone's keyboard open. Before, it took up to 60% of
 * the screen whatever the room, so on an iPhone with the keyboard open its first names went past
 * the top of the screen and could not be reached. The safe area at the top (the clock, the notch)
 * is taken off in koala-apple.css, where `env()` knows it.
 */

/** Room left between the menu and the top of the screen, so it does not stick to it. */
export const MENTION_TOP_GAP = 8;

/** The height the menu may take: from its bottom edge, which stays put, up to the visible top. */
export function mentionSpace(menuBottom: number, visibleTop: number) {
  return Math.max(0, Math.floor(menuBottom - visibleTop - MENTION_TOP_GAP));
}

/**
 * The menu's bottom edge where the layout puts it. The menu slides in by a few pixels when it
 * opens, and a measure with the slide would keep that offset once it ends.
 */
function layoutBottom(menu: HTMLElement) {
  const parent = menu.offsetParent;
  if (!(parent instanceof HTMLElement)) return menu.getBoundingClientRect().bottom;
  return parent.getBoundingClientRect().top + parent.clientTop + menu.offsetTop + menu.offsetHeight;
}

/** The top of what the screen shows, in the page's coordinates. */
function visibleTop(menu: HTMLElement) {
  // On a phone the chat is pinned to the visible part of the page (koala-chat-viewport.css).
  // Measured against it, the room stays right even while the chat follows the keyboard.
  const frame = menu.closest<HTMLElement>("[data-koala-chat-viewport]");
  if (frame && getComputedStyle(frame).position === "fixed")
    return frame.getBoundingClientRect().top;
  const visible = window.visualViewport;
  // A pinch zoom pans the visible part around; the menu then keeps to the page, as the chat does.
  return visible && visible.scale === 1 ? visible.offsetTop : 0;
}

/** Follows the room above the menu: keyboard, screen size, a field that grows or a notice. */
export function useKoalaMentionSpace(menu: RefObject<HTMLElement | null>) {
  const [space, setSpace] = useState<number>();
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const sync = () => setSpace(mentionSpace(layoutBottom(element), visibleTop(element)));
    sync();
    const visible = window.visualViewport;
    visible?.addEventListener("resize", sync);
    visible?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
    for (const watched of [
      element.parentElement,
      element.closest<HTMLElement>("[data-koala-chat-viewport]"),
    ])
      if (watched) observer?.observe(watched);
    return () => {
      visible?.removeEventListener("resize", sync);
      visible?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      observer?.disconnect();
    };
  }, [menu]);
  const style = useMemo(
    () =>
      space === undefined
        ? undefined
        : ({ "--koala-mention-space": `${space}px` } as CSSProperties),
    [space],
  );
  return { space, style };
}

/**
 * Where the menu must scroll so the chosen row shows whole. The first row brings back the top of
 * the menu, its group title included; a row that opens a group brings its title along. Positions
 * are measured inside the scrolled content.
 */
export function mentionScrollTop(
  view: { scrollTop: number; clientHeight: number; scrollHeight: number },
  row: { top: number; bottom: number },
  edge: "first" | "last" | null,
) {
  if (edge === "first") return 0;
  if (row.top < view.scrollTop) return Math.max(0, row.top);
  if (row.bottom > view.scrollTop + view.clientHeight)
    return edge === "last"
      ? Math.max(0, view.scrollHeight - view.clientHeight)
      : row.bottom - view.clientHeight;
  return view.scrollTop;
}

/** The part of the menu that scrolls: the inner list when it scrolls itself, else the menu. */
function mentionScroller(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>("[data-person-mention-list]");
  return list && /auto|scroll/.test(getComputedStyle(list).overflowY) ? list : root;
}

/**
 * Scrolls only the menu to the chosen row. `scrollIntoView` moved every scrolling box around it as
 * well, and the chat on a phone is one of them.
 */
export function revealMentionOption(root: HTMLElement, index: number) {
  const rows = root.querySelectorAll<HTMLElement>('[role="option"]');
  const row = rows[index];
  if (!row) return;
  const scroller = mentionScroller(root);
  const origin = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
  const before = row.previousElementSibling;
  const start = before?.hasAttribute("data-mention-heading") ? before : row;
  const next = mentionScrollTop(
    scroller,
    {
      top: start.getBoundingClientRect().top - origin,
      bottom: row.getBoundingClientRect().bottom - origin,
    },
    index === 0 ? "first" : index === rows.length - 1 ? "last" : null,
  );
  if (next !== scroller.scrollTop) scroller.scrollTop = next;
}
