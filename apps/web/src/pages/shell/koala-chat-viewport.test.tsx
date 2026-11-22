// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  KEYBOARD_MIN_PX,
  KoalaChatViewport,
  koalaKeyboardOpen,
  scrollDismissesKeyboard,
  useKoalaKeyboardOpen,
  useKoalaScrollDismissesKeyboard,
} from "./koala-chat-viewport";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let viewport: EventTarget & { height: number; offsetTop: number; scale: number };
let media: EventTarget & { matches: boolean };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport = Object.assign(new EventTarget(), { height: 852, offsetTop: 0, scale: 1 });
  media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("matchMedia", () => media);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
function render() {
  act(() =>
    root.render(
      <KoalaChatViewport aria-label="Chat">
        <header>Koala</header>
        <section>Conversation</section>
        <footer>Composer</footer>
      </KoalaChatViewport>,
    ),
  );
  return container.querySelector("main")!;
}
it("follows viewport resize and scroll, including a nonzero offset, then restores on close", () => {
  const main = render();
  act(() => {
    viewport.height = 440;
    viewport.offsetTop = 72;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("440px");
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("72px");
  act(() => {
    viewport.offsetTop = 116;
    viewport.dispatchEvent(new Event("scroll"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("116px");
  act(() => {
    viewport.height = 852;
    viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("852px");
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("0px");
});
it("leaves wide screens unchanged and removes listeners on breakpoint changes and unmount", () => {
  media.matches = false;
  const add = vi.spyOn(viewport, "addEventListener");
  const remove = vi.spyOn(viewport, "removeEventListener");
  const main = render();
  expect(main.getAttribute("style")).toBeNull();
  expect(add).not.toHaveBeenCalled();
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(add).toHaveBeenCalledTimes(2);
  act(() => {
    media.matches = false;
    media.dispatchEvent(new Event("change"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("");
  expect(remove).toHaveBeenCalledTimes(2);
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  act(() => root.unmount());
  expect(remove).toHaveBeenCalledTimes(4);
});
it("keeps native pinch zoom and works without the visual viewport API", () => {
  const main = render();
  act(() => {
    viewport.scale = 2;
    viewport.height = 220;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("852px");
  act(() => root.unmount());
  root = createRoot(container);
  vi.stubGlobal("visualViewport", undefined);
  expect(render().getAttribute("style")).toBeNull();
});

// --- Spazi con la tastiera aperta (22/11/2026) ---------------------------------------------

/** The page's own height, which a phone's keyboard does not change. */
function pageHeight(height: number) {
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    value: height,
  });
}
afterEach(() => Reflect.deleteProperty(document.documentElement, "clientHeight"));

it("reads the keyboard from the room it leaves: up when the page is cut by more than a bar", () => {
  expect(KEYBOARD_MIN_PX).toBe(150);
  const page = { pageHeight: 852, scale: 1 };
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 852 })).toBe(false);
  // Safari's bar going in and out is not a keyboard.
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 760 })).toBe(false);
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 703 })).toBe(false);
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 702 })).toBe(true);
  // Safari with its bars (436) and the app on the Home screen (534).
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 436 })).toBe(true);
  expect(koalaKeyboardOpen({ ...page, visibleHeight: 534 })).toBe(true);
});

it("reads the keyboard with the phone on its side, where the screen is short", () => {
  expect(koalaKeyboardOpen({ pageHeight: 393, visibleHeight: 393, scale: 1 })).toBe(false);
  expect(koalaKeyboardOpen({ pageHeight: 393, visibleHeight: 180, scale: 1 })).toBe(true);
});

it("keeps its answer while the person has zoomed in with two fingers", () => {
  // Zoomed, the part in view is small for another reason.
  const zoomed = { pageHeight: 852, visibleHeight: 426, scale: 2 };
  expect(koalaKeyboardOpen(zoomed, false)).toBe(false);
  expect(koalaKeyboardOpen(zoomed, true)).toBe(true);
});

function Probe() {
  return <output data-testid="keyboard">{useKoalaKeyboardOpen() ? "open" : "closed"}</output>;
}
function renderProbe() {
  act(() =>
    root.render(
      <KoalaChatViewport aria-label="Chat">
        <Probe />
      </KoalaChatViewport>,
    ),
  );
  return {
    main: container.querySelector("main")!,
    probe: container.querySelector('[data-testid="keyboard"]')!,
  };
}
function resize(height: number, scale = 1) {
  act(() => {
    viewport.height = height;
    viewport.scale = scale;
    viewport.dispatchEvent(new Event("resize"));
  });
}

it("marks the chat while the keyboard is up, and takes the mark away when it goes down", () => {
  pageHeight(852);
  const { main, probe } = renderProbe();
  expect(main.hasAttribute("data-koala-keyboard")).toBe(false);
  expect(probe.textContent).toBe("closed");

  resize(436);
  expect(main.getAttribute("data-koala-keyboard")).toBe("open");
  expect(probe.textContent).toBe("open");

  // Zoom with the keyboard up: still up; the chat is not laid out again for the zoom.
  resize(218, 2);
  expect(main.getAttribute("data-koala-keyboard")).toBe("open");
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("436px");

  resize(852);
  expect(main.hasAttribute("data-koala-keyboard")).toBe(false);
  expect(probe.textContent).toBe("closed");
});

it("follows a turn of the phone with the keyboard up", () => {
  pageHeight(852);
  const { main } = renderProbe();
  resize(436);
  expect(main.getAttribute("data-koala-keyboard")).toBe("open");
  // On its side: the page is 393 tall, the keyboard leaves 180.
  pageHeight(393);
  resize(180);
  expect(main.getAttribute("data-koala-keyboard")).toBe("open");
  resize(393);
  expect(main.hasAttribute("data-koala-keyboard")).toBe(false);
});

it("never marks a wide screen, where the chat is not framed for a phone", () => {
  media.matches = false;
  pageHeight(852);
  viewport.height = 436;
  const { main, probe } = renderProbe();
  expect(main.hasAttribute("data-koala-keyboard")).toBe(false);
  expect(probe.textContent).toBe("closed");
});

it("takes a decided drag up or down the messages for a scroll, not a tap or a sideways drag", () => {
  expect(scrollDismissesKeyboard(0, 0)).toBe(false);
  expect(scrollDismissesKeyboard(2, 12)).toBe(false);
  expect(scrollDismissesKeyboard(3, 24)).toBe(true);
  expect(scrollDismissesKeyboard(-4, -60)).toBe(true);
  // The «Rispondi» of a bubble, and a slanted drag.
  expect(scrollDismissesKeyboard(90, 4)).toBe(false);
  expect(scrollDismissesKeyboard(40, 40)).toBe(false);
});

function Chat() {
  const messages = useRef<HTMLDivElement>(null);
  useKoalaScrollDismissesKeyboard(messages);
  return (
    <>
      <div ref={messages} data-testid="messages">
        Messages
      </div>
      <textarea name="chat-message" defaultValue="Half a sentence" />
    </>
  );
}
function touch(target: Element, type: string, x = 100, y = 300) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", {
    value: type === "touchend" ? [] : [{ clientX: x, clientY: y }],
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

it("puts the keyboard away when a finger scrolls the messages, and keeps what was written", () => {
  act(() =>
    root.render(
      <KoalaChatViewport aria-label="Chat">
        <Chat />
      </KoalaChatViewport>,
    ),
  );
  const messages = container.querySelector('[data-testid="messages"]')!;
  const field = container.querySelector("textarea")!;
  act(() => field.focus());

  // A tap, and a sideways drag: the field keeps the focus.
  touch(messages, "touchstart");
  touch(messages, "touchend");
  touch(messages, "touchstart", 100, 300);
  touch(messages, "touchmove", 190, 304);
  touch(messages, "touchend");
  expect(document.activeElement).toBe(field);

  // The chat that scrolls by itself moves no finger.
  act(() => {
    messages.dispatchEvent(new Event("scroll"));
  });
  expect(document.activeElement).toBe(field);

  touch(messages, "touchstart", 100, 300);
  touch(messages, "touchmove", 102, 320);
  expect(document.activeElement).toBe(field);
  touch(messages, "touchmove", 104, 250);
  expect(document.activeElement).not.toBe(field);
  expect(field.value).toBe("Half a sentence");
});

it("leaves the keyboard of a sheet open over the chat, and of a wide screen, alone", () => {
  act(() =>
    root.render(
      <>
        <KoalaChatViewport aria-label="Chat">
          <Chat />
        </KoalaChatViewport>
        <input aria-label="Rename" />
      </>,
    ),
  );
  const messages = container.querySelector('[data-testid="messages"]')!;
  const sheetField = container.querySelector("input")!;
  act(() => sheetField.focus());
  touch(messages, "touchstart", 100, 300);
  touch(messages, "touchmove", 100, 200);
  expect(document.activeElement).toBe(sheetField);

  act(() => root.unmount());
  root = createRoot(container);
  media.matches = false;
  act(() =>
    root.render(
      <KoalaChatViewport aria-label="Chat">
        <Chat />
      </KoalaChatViewport>,
    ),
  );
  const field = container.querySelector("textarea")!;
  act(() => field.focus());
  touch(container.querySelector('[data-testid="messages"]')!, "touchstart", 100, 300);
  touch(container.querySelector('[data-testid="messages"]')!, "touchmove", 100, 200);
  expect(document.activeElement).toBe(field);
});
