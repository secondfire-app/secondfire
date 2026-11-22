import type { ComponentProps, CSSProperties, RefObject } from "react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMedia } from "../../lib/pages/pages";
import "./koala-chat-viewport.css";

const MobileChatViewport = createContext(false);
const KeyboardOpen = createContext(false);

/**
 * The keyboard of a phone takes at least this much of the screen. Less than this is the
 * browser's own bar going in and out, not a keyboard.
 */
export const KEYBOARD_MIN_PX = 150;

/**
 * Koala, spazi con la tastiera aperta (22/11/2026): whether the phone's keyboard is up, read in
 * this one place. A phone's keyboard does not resize the page: it covers the lower part of it,
 * and the browser says how much is left to see (the visual viewport). The keyboard is up when
 * what is left is shorter than the page by more than a browser's bar.
 *
 * While the person has zoomed in with two fingers the part left to see is small for another
 * reason: the answer then stays what it was.
 */
export function koalaKeyboardOpen(
  screen: { pageHeight: number; visibleHeight: number; scale: number },
  before = false,
): boolean {
  if (screen.scale !== 1) return before;
  return screen.pageHeight - screen.visibleHeight >= KEYBOARD_MIN_PX;
}

/**
 * The room the keyboard leaves on the page, for the windows that rise from the bottom of a
 * phone (new agent, rename, share, settings). They are fixed to the bottom of the page, and a
 * phone's keyboard covers the bottom of the page: the name's field and «Salva» ended under it.
 *
 * While the keyboard is up the page says so on `<html>` (`data-koala-keyboard="open"`) with
 * three lengths, and the stylesheet places those windows by them (koala-chat-viewport.css):
 * `--koala-keyboard-gap`, from the bottom of the page to the bottom of what is in view,
 * `--koala-visible-height`, how tall the part in view is, and `--koala-visible-top`, how far
 * the phone moved the page up to show the field. It is the same arithmetic that keeps
 * the chat's field on the keyboard. Mounted once, at the root of the app.
 */
const KEYBOARD_ROOM_LENGTHS = [
  "--koala-keyboard-gap",
  "--koala-visible-height",
  "--koala-visible-top",
] as const;

export function KoalaKeyboardRoom() {
  useLayoutEffect(() => {
    const visible = window.visualViewport;
    const page = document.documentElement;
    if (!visible) return;
    let open = false;
    const clear = () => {
      page.removeAttribute("data-koala-keyboard");
      for (const name of KEYBOARD_ROOM_LENGTHS) page.style.removeProperty(name);
    };
    const sync = () => {
      open = koalaKeyboardOpen(
        { pageHeight: page.clientHeight, visibleHeight: visible.height, scale: visible.scale },
        open,
      );
      if (!open) {
        clear();
        return;
      }
      // Zoomed in, the lengths of the last unzoomed moment stay.
      if (visible.scale !== 1) return;
      page.setAttribute("data-koala-keyboard", "open");
      page.style.setProperty(
        "--koala-keyboard-gap",
        `${Math.max(0, page.clientHeight - visible.height - visible.offsetTop)}px`,
      );
      page.style.setProperty("--koala-visible-height", `${visible.height}px`);
      page.style.setProperty("--koala-visible-top", `${Math.max(0, visible.offsetTop)}px`);
    };
    sync();
    visible.addEventListener("resize", sync);
    visible.addEventListener("scroll", sync);
    return () => {
      visible.removeEventListener("resize", sync);
      visible.removeEventListener("scroll", sync);
      clear();
    };
  }, []);
  return null;
}

/** Whether the phone's keyboard is up over the chat (always false on a wide screen). */
export const useKoalaKeyboardOpen = () => useContext(KeyboardOpen);

/** Safari's keyboard changes the visual viewport without resizing the layout viewport. */
export function KoalaChatViewport({
  enabled = true,
  className,
  style,
  children,
  ...props
}: ComponentProps<"main"> & { enabled?: boolean }) {
  const narrow = useMedia("(max-width: 479px)");
  const active = enabled && narrow;
  const [viewport, setViewport] = useState<CSSProperties>();
  const [keyboard, setKeyboard] = useState(false);
  useLayoutEffect(() => {
    const visible = window.visualViewport;
    if (!active || !visible) {
      setKeyboard(false);
      return;
    }
    const sync = () => {
      setKeyboard((before) =>
        koalaKeyboardOpen(
          {
            pageHeight: document.documentElement.clientHeight,
            visibleHeight: visible.height,
            scale: visible.scale,
          },
          before,
        ),
      );
      // Preserve native pinch zoom; it must not resize and reflow the chat.
      if (visible.scale !== 1) return;
      setViewport({
        "--koala-viewport-height": `${visible.height}px`,
        "--koala-viewport-top": `${visible.offsetTop}px`,
        "--koala-viewport-bottom-gap": `${Math.max(0, document.documentElement.clientHeight - visible.height - visible.offsetTop)}px`,
      } as CSSProperties);
    };
    sync();
    visible.addEventListener("resize", sync);
    visible.addEventListener("scroll", sync);
    return () => {
      visible.removeEventListener("resize", sync);
      visible.removeEventListener("scroll", sync);
    };
  }, [active]);
  const keyboardOpen = active && keyboard;
  return (
    <MobileChatViewport value={active}>
      <KeyboardOpen value={keyboardOpen}>
        <main
          {...props}
          data-koala-chat-viewport=""
          // The stylesheet draws the chat for the room the keyboard leaves (one row of head,
          // no row of its own for what floats): koala-chat-viewport.css.
          data-koala-keyboard={keyboardOpen ? "open" : undefined}
          className={`${enabled ? "koala-chat-viewport" : ""} ${className ?? ""}`}
          style={active ? { ...style, ...viewport } : style}
        >
          {children}
        </main>
      </KeyboardOpen>
    </MobileChatViewport>
  );
}

/** A finger that travels less than this up or down the messages has not scrolled them. */
const DISMISS_TRAVEL_PX = 24;
/** A scroll is up or down: this many times longer that way than sideways. */
const DISMISS_AXIS_RATIO = 1.5;

/**
 * Whether a finger's move over the messages is a scroll that puts the keyboard away: a decided
 * drag up or down. A tap is not, a sideways drag (the «Rispondi» of a bubble) is not.
 */
export function scrollDismissesKeyboard(dx: number, dy: number): boolean {
  const travel = Math.abs(dy);
  return travel >= DISMISS_TRAVEL_PX && travel >= Math.abs(dx) * DISMISS_AXIS_RATIO;
}

/** A field a phone opens its keyboard for. */
function typingField(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement)
    return !["button", "checkbox", "radio", "range", "file", "submit", "reset", "color"].includes(
      element.type,
    );
  return element.isContentEditable;
}

/**
 * Scrolling the messages puts the keyboard away, as the owner asked (22/11/2026): «se sto
 * scrivendo e scrollo la chat». On a phone, a finger that drags the messages up or down while
 * a field of the chat has the focus takes the focus from it: the keyboard goes down and the
 * messages get the whole screen. What was written stays in the field; a tap on the field brings
 * the keyboard back.
 *
 * Only a finger does it. The chat that scrolls by itself to a new message moves no finger, and
 * a selection in the field is made with the finger on the field, not on the messages.
 */
export function useKoalaScrollDismissesKeyboard(scrollRef: RefObject<HTMLElement | null>) {
  const active = useContext(MobileChatViewport);
  useEffect(() => {
    const element = scrollRef.current;
    if (!active || !element) return;
    let start: { x: number; y: number } | null = null;
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      start = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    };
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!start || !touch) return;
      if (!scrollDismissesKeyboard(touch.clientX - start.x, touch.clientY - start.y)) return;
      start = null;
      const focused = document.activeElement;
      // Only a field of this chat: a sheet open over it keeps its own keyboard.
      if (typingField(focused) && focused.closest("[data-koala-chat-viewport]")) focused.blur();
    };
    const onEnd = () => {
      start = null;
    };
    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, { passive: true });
    element.addEventListener("touchend", onEnd);
    element.addEventListener("touchcancel", onEnd);
    return () => {
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("touchcancel", onEnd);
    };
  }, [active, scrollRef]);
}

/** Keep tail-following through keyboard/composer resizing without moving a reader browsing history. */
export function useKoalaTranscriptViewport(
  scrollRef: RefObject<HTMLDivElement | null>,
  following: RefObject<boolean>,
  snapToEnd: () => void,
) {
  const active = useContext(MobileChatViewport);
  const height = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!active || !element) return;
    height.current = element.clientHeight;
    const observer = new ResizeObserver(() => {
      height.current = element.clientHeight;
      if (following.current) snapToEnd();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, scrollRef, following, snapToEnd]);
  // A resize can dispatch scroll before ResizeObserver; that is not a reader leaving the tail.
  return () => active && following.current && scrollRef.current?.clientHeight !== height.current;
}
