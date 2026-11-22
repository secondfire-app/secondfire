import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { PRESS_SLOP } from "./koala-bubble-press";
import { MOBILE_SIDEBAR_SWIPE_EDGE_PX } from "./sidebar/use-mobile-sidebar";

/** How far the finger travels sideways before lifting it replies. */
export const SWIPE_REPLY_PX = 56;
/** A sideways move counts only when it is this many times longer than its vertical part. */
const SWIPE_AXIS_RATIO = 1.5;
/** The bubble follows three quarters of the finger up to the threshold, a fifth of it after. */
const SWIPE_FOLLOW = 0.75;
const SWIPE_FOLLOW_PAST = 0.2;
/** The bubble never goes further than this past the threshold. */
const SWIPE_PAST_MAX = 18;
/** The bubble is back in its place this long after the finger lifts (the spring, 420ms). */
const SWIPE_BACK_MS = 450;
/** What takes the sideways move for itself: text fields and what the fork marks. */
const SWIPE_OWNERS =
  'input, textarea, select, [contenteditable="true"], iframe, [data-koala-swipe="ignore"]';

export type SwipeAxis = "undecided" | "reply" | "other";

function isRtl(): boolean {
  return document.documentElement.getAttribute("dir") === "rtl";
}

/** The finger's travel toward the reply side: to the right, or to the left where text runs so. */
export function swipeTravel(dx: number, rtl = false): number {
  return Math.max(0, rtl ? -dx : dx);
}

/**
 * Which way a finger is going. Nothing is decided inside the long press's slop; past it, only a
 * move that is clearly sideways and toward the reply side drags the bubble. Anything else is
 * the chat's own scroll, for the whole touch.
 */
export function swipeAxis(dx: number, dy: number, rtl = false): SwipeAxis {
  if (Math.hypot(dx, dy) <= PRESS_SLOP) return "undecided";
  const travel = swipeTravel(dx, rtl);
  return travel > 0 && travel > Math.abs(dy) * SWIPE_AXIS_RATIO ? "reply" : "other";
}

/**
 * The strip along the leading edge belongs to the sidebar's swipe and to the system's «back»:
 * a touch that starts there never drags a bubble. Same width as the sidebar's strip.
 */
export function swipeStartsAtEdge(x: number, viewportWidth: number, rtl = false): boolean {
  return rtl
    ? x >= viewportWidth - MOBILE_SIDEBAR_SWIPE_EDGE_PX
    : x <= MOBILE_SIDEBAR_SWIPE_EDGE_PX;
}

/** How far the bubble moves for a finger's travel: it resists, and nearly stops past the threshold. */
export function swipeOffset(travel: number): number {
  const along = Math.max(0, travel);
  if (along <= SWIPE_REPLY_PX) return along * SWIPE_FOLLOW;
  return (
    SWIPE_REPLY_PX * SWIPE_FOLLOW +
    Math.min((along - SWIPE_REPLY_PX) * SWIPE_FOLLOW_PAST, SWIPE_PAST_MAX)
  );
}

/** How much of the way to the threshold the finger has gone, from 0 to 1. */
export function swipeProgress(travel: number): number {
  return Math.min(1, Math.max(0, travel) / SWIPE_REPLY_PX);
}

/** Lifting the finger here replies. */
export function swipeReplies(travel: number): boolean {
  return travel >= SWIPE_REPLY_PX;
}

/**
 * Whether what is under the finger keeps the sideways move: a table, a block of code or a page
 * that scrolls sideways inside the bubble, or a field that takes text.
 */
export function swipeBelongsToContent(target: Element | null, area: Element): boolean {
  for (let element = target; element && element !== area; element = element.parentElement) {
    if (element.matches(SWIPE_OWNERS)) return true;
    if (element.scrollWidth > element.clientWidth + 1) {
      const overflow = getComputedStyle(element).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/**
 * Koala, rispondere dal telefono (22/11/2026): on a touch screen, dragging a message's bubble
 * toward the reply side replies to it. The message follows the finger with resistance; past
 * the threshold the «Rispondi» mark behind it lights up, with a light vibration where the
 * device has one; lifting the finger there replies, lifting it before does nothing.
 *
 * The move is written on the message's row (`data-koala-swipe`, `--koala-swipe`): the row's
 * frame is drawn by koala-apple.css, and no component is drawn again while the finger moves.
 *
 * `area` is the positioned wrapper of the bubble and its commands, the one the long press
 * listens on. `cancel` gives a move up, as when the long press opens its menu.
 */
export function useKoalaBubbleSwipe(
  area: HTMLElement | null,
  onReply: () => void,
  enabled: boolean,
): { cancel: () => void } {
  const reply = useRef(onReply);
  useLayoutEffect(() => {
    reply.current = onReply;
  }, [onReply]);
  const giveUp = useRef<() => void>(() => {});
  const cancel = useCallback(() => giveUp.current(), []);

  useEffect(() => {
    if (!area || !enabled) return;
    const row = area.closest<HTMLElement>("[data-message-id]") ?? area;
    let start: { x: number; y: number } | null = null;
    let dragging = false;
    let armed = false;
    let rtl = false;
    let back: ReturnType<typeof setTimeout> | undefined;

    const clear = () => {
      if (back) clearTimeout(back);
      back = undefined;
      row.removeAttribute("data-koala-swipe");
      row.removeAttribute("data-koala-swipe-armed");
      row.style.removeProperty("--koala-swipe");
      row.style.removeProperty("--koala-swipe-progress");
    };
    const settle = () => {
      start = null;
      if (!dragging) return;
      dragging = false;
      armed = false;
      row.removeAttribute("data-koala-swipe-armed");
      row.setAttribute("data-koala-swipe", "back");
      row.style.setProperty("--koala-swipe", "0px");
      row.style.setProperty("--koala-swipe-progress", "0");
      back = setTimeout(clear, SWIPE_BACK_MS);
    };
    giveUp.current = settle;

    const onStart = (event: TouchEvent) => {
      settle();
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (!touch || event.touches.length !== 1 || !target) return;
      rtl = isRtl();
      if (swipeStartsAtEdge(touch.clientX, window.innerWidth, rtl)) return;
      // The commands' own keys, and what scrolls sideways or takes text, keep their touch.
      if (target.closest('[data-testid="message-hover-rail"]')) return;
      if (swipeBelongsToContent(target, area)) return;
      start = { x: touch.clientX, y: touch.clientY };
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!start || !touch) return;
      if (event.touches.length !== 1) {
        settle();
        return;
      }
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!dragging) {
        // A move the page is already scrolling with cannot be taken back: it stays a scroll.
        const axis = event.cancelable ? swipeAxis(dx, dy, rtl) : "other";
        if (axis === "undecided") return;
        if (axis === "other") {
          start = null;
          return;
        }
        dragging = true;
        if (back) clearTimeout(back);
        back = undefined;
        row.setAttribute("data-koala-swipe", "drag");
      }
      if (event.cancelable) event.preventDefault();
      const travel = swipeTravel(dx, rtl);
      row.style.setProperty("--koala-swipe", `${(rtl ? -1 : 1) * swipeOffset(travel)}px`);
      row.style.setProperty("--koala-swipe-progress", String(swipeProgress(travel)));
      const next = swipeReplies(travel);
      if (next === armed) return;
      armed = next;
      row.toggleAttribute("data-koala-swipe-armed", armed);
      if (armed) navigator.vibrate?.(8);
    };
    const onEnd = (event: TouchEvent) => {
      if (!dragging) {
        start = null;
        return;
      }
      // The finger did not tap: what was under it gets no click.
      if (event.cancelable) event.preventDefault();
      const replies = armed;
      settle();
      if (replies) reply.current();
    };

    area.addEventListener("touchstart", onStart, { passive: true });
    area.addEventListener("touchmove", onMove, { passive: false });
    area.addEventListener("touchend", onEnd);
    area.addEventListener("touchcancel", settle);
    return () => {
      giveUp.current = () => {};
      clear();
      area.removeEventListener("touchstart", onStart);
      area.removeEventListener("touchmove", onMove);
      area.removeEventListener("touchend", onEnd);
      area.removeEventListener("touchcancel", settle);
    };
  }, [area, enabled]);

  return { cancel };
}
