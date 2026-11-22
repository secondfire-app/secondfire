import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { koalaTouchScreen } from "./koala-touch-screen";

/** How long a finger rests on the bubble before its commands open, as a long press on iOS. */
const PRESS_MS = 450;
/** A finger that moves further than this is scrolling or dragging, not pressing. */
export const PRESS_SLOP = 10;
/** Menus and pickers the commands open live in portals: touching them keeps the commands. */
const KEEP_OPEN = '[data-slot="dropdown-menu-content"], [data-slot="popover-content"]';

/**
 * Koala, second look: on a touch screen the commands of a message (reaction, reply, «…») are
 * not a row under every bubble. A long press on the bubble opens them; a touch elsewhere or a
 * command closes them. Keyboard and screen reader still reach them, as focus shows them
 * (koala-apple.css).
 *
 * Rispondere dal telefono (22/11/2026): on a screen that is only touched (`sheet`) the long
 * press opens the sheet from the bottom, which closes itself; elsewhere it opens the glass
 * menu beside the bubble, as before. A finger that moves past the slop never presses, so a
 * drag or a scroll opens nothing; `onOpen` runs at the moment the press opens, so a drag that
 * was waiting gives up.
 *
 * `ref` goes on the commands' own element; the press is listened to on the positioned wrapper
 * the message view gives the bubble and its commands (`area`). On a screen that is only touched
 * the area is the whole message: a picture or a file beside the text is pressed and dragged as
 * the text is (ritocco C: the long press took the system's own menu away from them too).
 * `target` is what was under the finger when the press opened.
 */
export function useKoalaBubblePress(onOpen?: () => void) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [area, setArea] = useState<HTMLElement | null>(null);
  const rail = useRef<HTMLElement | null>(null);
  const target = useRef<Element | null>(null);
  const opened = useRef(onOpen);
  useLayoutEffect(() => {
    opened.current = onOpen;
  }, [onOpen]);
  const ref = useCallback((element: HTMLElement | null) => {
    const own = element?.closest<HTMLElement>('[data-testid="message-hover-rail"]') ?? element;
    rail.current = own;
    const whole = koalaTouchScreen()
      ? own?.closest<HTMLElement>('[data-testid="message-bubble-frame"]')
      : null;
    setArea(whole ?? own?.parentElement ?? null);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!area) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    let under: Element | null = null;
    let pressed = false;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      start = null;
    };
    const show = () => {
      target.current = under;
      opened.current?.();
      setSheet(koalaTouchScreen());
      setOpen(true);
    };
    const point = (event: Event) => {
      const touch = (event as TouchEvent).touches?.[0];
      return touch ? { x: touch.clientX, y: touch.clientY } : { x: 0, y: 0 };
    };
    const onStart = (event: Event) => {
      if (rail.current?.contains(event.target as Node)) return;
      stop();
      pressed = false;
      under = event.target instanceof Element ? event.target : null;
      start = point(event);
      timer = setTimeout(() => {
        timer = undefined;
        pressed = true;
        show();
      }, PRESS_MS);
    };
    const onMove = (event: Event) => {
      if (!start) return;
      const now = point(event);
      if (Math.hypot(now.x - start.x, now.y - start.y) > PRESS_SLOP) stop();
    };
    // The finger that pressed lifts: a link or a key under it must not take that as a tap.
    const onEnd = (event: Event) => {
      if (pressed && event.cancelable) event.preventDefault();
      pressed = false;
      stop();
    };
    const onCancel = () => {
      pressed = false;
      stop();
    };
    // Android answers a long press with the page's own menu: the commands take its place.
    const onContextMenu = (event: Event) => {
      if (!koalaTouchScreen()) return;
      event.preventDefault();
      stop();
      under = event.target instanceof Element ? event.target : under;
      show();
    };
    area.addEventListener("touchstart", onStart, { passive: true });
    area.addEventListener("touchmove", onMove, { passive: true });
    area.addEventListener("touchend", onEnd);
    area.addEventListener("touchcancel", onCancel);
    area.addEventListener("contextmenu", onContextMenu);
    return () => {
      stop();
      area.removeEventListener("touchstart", onStart);
      area.removeEventListener("touchmove", onMove);
      area.removeEventListener("touchend", onEnd);
      area.removeEventListener("touchcancel", onCancel);
      area.removeEventListener("contextmenu", onContextMenu);
    };
  }, [area]);

  // The glass menu closes with a touch elsewhere; the sheet has its own ground to touch.
  useEffect(() => {
    if (!open || sheet) return;
    const onOutside = (event: Event) => {
      const target = event.target as Element | null;
      if (rail.current?.contains(target)) return;
      if (target?.closest?.(KEEP_OPEN)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [open, sheet]);

  return { ref, area, target, open, sheet, close };
}
