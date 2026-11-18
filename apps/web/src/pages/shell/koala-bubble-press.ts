import { useCallback, useEffect, useRef, useState } from "react";

/** How long a finger rests on the bubble before its commands open, as a long press on iOS. */
const PRESS_MS = 450;
/** A finger that moves further than this is scrolling, not pressing. */
const PRESS_SLOP = 10;
/** Menus and pickers the commands open live in portals: touching them keeps the commands. */
const KEEP_OPEN = '[data-slot="dropdown-menu-content"], [data-slot="popover-content"]';

/**
 * Koala, second look: on a touch screen the commands of a message (reaction, reply, «…») are
 * not a row under every bubble. A long press on the bubble opens them in a glass menu; a touch
 * elsewhere or a command closes it. Keyboard and screen reader still reach them, as focus shows
 * them (koala-apple.css).
 *
 * `ref` goes on the commands' own element; the press is listened to on the positioned wrapper
 * the message view gives the bubble and its commands.
 */
export function useKoalaBubblePress() {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState<HTMLElement | null>(null);
  const rail = useRef<HTMLElement | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    const own = element?.closest<HTMLElement>('[data-testid="message-hover-rail"]') ?? element;
    rail.current = own;
    setArea(own?.parentElement ?? null);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!area) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      start = null;
    };
    const point = (event: Event) => {
      const touch = (event as TouchEvent).touches?.[0];
      return touch ? { x: touch.clientX, y: touch.clientY } : { x: 0, y: 0 };
    };
    const onStart = (event: Event) => {
      if (rail.current?.contains(event.target as Node)) return;
      stop();
      start = point(event);
      timer = setTimeout(() => {
        timer = undefined;
        setOpen(true);
      }, PRESS_MS);
    };
    const onMove = (event: Event) => {
      if (!start) return;
      const now = point(event);
      if (Math.hypot(now.x - start.x, now.y - start.y) > PRESS_SLOP) stop();
    };
    // Android answers a long press with the page's own menu: the commands take its place.
    const onContextMenu = (event: Event) => {
      if (!window.matchMedia?.("(hover: none)").matches) return;
      event.preventDefault();
      stop();
      setOpen(true);
    };
    area.addEventListener("touchstart", onStart, { passive: true });
    area.addEventListener("touchmove", onMove, { passive: true });
    area.addEventListener("touchend", stop);
    area.addEventListener("touchcancel", stop);
    area.addEventListener("contextmenu", onContextMenu);
    return () => {
      stop();
      area.removeEventListener("touchstart", onStart);
      area.removeEventListener("touchmove", onMove);
      area.removeEventListener("touchend", stop);
      area.removeEventListener("touchcancel", stop);
      area.removeEventListener("contextmenu", onContextMenu);
    };
  }, [area]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: Event) => {
      const target = event.target as Element | null;
      if (rail.current?.contains(target)) return;
      if (target?.closest?.(KEEP_OPEN)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [open]);

  return { ref, open, close };
}
