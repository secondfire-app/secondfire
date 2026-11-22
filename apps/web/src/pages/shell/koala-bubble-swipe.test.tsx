// @vitest-environment jsdom

import type { ThreadMessage } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageHoverActions } from "./chat/message-hover-actions";
import { PRESS_SLOP } from "./koala-bubble-press";
import {
  SWIPE_REPLY_PX,
  swipeAxis,
  swipeBelongsToContent,
  swipeOffset,
  swipeProgress,
  swipeReplies,
  swipeStartsAtEdge,
  swipeTravel,
} from "./koala-bubble-swipe";
import { MOBILE_SIDEBAR_SWIPE_EDGE_PX } from "./sidebar/use-mobile-sidebar";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

describe("the direction of a drag", () => {
  it("is not decided while the finger is inside the long press's slop", () => {
    expect(swipeAxis(PRESS_SLOP, 0)).toBe("undecided");
    expect(swipeAxis(6, 6)).toBe("undecided");
  });

  it("drags the bubble only for a move that is clearly sideways, toward the right", () => {
    expect(swipeAxis(20, 0)).toBe("reply");
    expect(swipeAxis(30, 12)).toBe("reply");
    // The chat's own scroll, a slanted move and a move to the left never drag it.
    expect(swipeAxis(0, 20)).toBe("other");
    expect(swipeAxis(4, -40)).toBe("other");
    expect(swipeAxis(30, 25)).toBe("other");
    expect(swipeAxis(-30, 0)).toBe("other");
  });

  it("is mirrored where text runs from the right", () => {
    expect(swipeAxis(-30, 0, true)).toBe("reply");
    expect(swipeAxis(30, 0, true)).toBe("other");
    expect(swipeTravel(-40, true)).toBe(40);
    expect(swipeTravel(40, true)).toBe(0);
  });
});

describe("the threshold of a drag", () => {
  it("replies from 56 of the finger's travel, not before", () => {
    expect(SWIPE_REPLY_PX).toBe(56);
    expect(swipeReplies(55)).toBe(false);
    expect(swipeReplies(56)).toBe(true);
    expect(swipeReplies(200)).toBe(true);
  });

  it("moves the bubble less than the finger, and hardly at all past the threshold", () => {
    expect(swipeOffset(0)).toBe(0);
    expect(swipeOffset(-20)).toBe(0);
    expect(swipeOffset(40)).toBe(30);
    expect(swipeOffset(56)).toBe(42);
    expect(swipeOffset(76)).toBe(46);
    // However far the finger goes, the bubble stops.
    expect(swipeOffset(1000)).toBe(60);
  });

  it("says how much of the way the finger has gone", () => {
    expect(swipeProgress(0)).toBe(0);
    expect(swipeProgress(28)).toBe(0.5);
    expect(swipeProgress(300)).toBe(1);
  });
});

describe("the edge of the screen", () => {
  it("is left to the sidebar and to the system's «back», as wide as the sidebar's strip", () => {
    expect(MOBILE_SIDEBAR_SWIPE_EDGE_PX).toBe(32);
    expect(swipeStartsAtEdge(0, 393)).toBe(true);
    expect(swipeStartsAtEdge(32, 393)).toBe(true);
    expect(swipeStartsAtEdge(33, 393)).toBe(false);
    expect(swipeStartsAtEdge(380, 393)).toBe(false);
  });

  it("is the other edge where text runs from the right", () => {
    expect(swipeStartsAtEdge(380, 393, true)).toBe(true);
    expect(swipeStartsAtEdge(361, 393, true)).toBe(true);
    expect(swipeStartsAtEdge(360, 393, true)).toBe(false);
    expect(swipeStartsAtEdge(10, 393, true)).toBe(false);
  });
});

describe("what keeps the sideways move for itself", () => {
  function tree(html: string) {
    const area = document.createElement("div");
    area.innerHTML = html;
    document.body.appendChild(area);
    return area;
  }
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("a table or a block of code that scrolls sideways", () => {
    const area = tree('<div class="scroll" style="overflow-x: auto"><p>cell</p></div><p>text</p>');
    const scroller = area.querySelector<HTMLElement>(".scroll")!;
    Object.defineProperty(scroller, "scrollWidth", { value: 900 });
    Object.defineProperty(scroller, "clientWidth", { value: 300 });
    expect(swipeBelongsToContent(scroller.querySelector("p"), area)).toBe(true);
    expect(swipeBelongsToContent(area.querySelector(":scope > p"), area)).toBe(false);
  });

  it("not a block that is wider than its box without scrolling", () => {
    const area = tree('<div class="clip" style="overflow-x: hidden"><p>cell</p></div>');
    const clipped = area.querySelector<HTMLElement>(".clip")!;
    Object.defineProperty(clipped, "scrollWidth", { value: 900 });
    Object.defineProperty(clipped, "clientWidth", { value: 300 });
    expect(swipeBelongsToContent(clipped.querySelector("p"), area)).toBe(false);
  });

  it("a field that takes text, and what the fork marks", () => {
    const area = tree(
      '<label><input /></label><textarea></textarea><div data-koala-swipe="ignore"><b>x</b></div>',
    );
    expect(swipeBelongsToContent(area.querySelector("input"), area)).toBe(true);
    expect(swipeBelongsToContent(area.querySelector("textarea"), area)).toBe(true);
    expect(swipeBelongsToContent(area.querySelector("b"), area)).toBe(true);
    expect(swipeBelongsToContent(area.querySelector("label"), area)).toBe(false);
  });
});

const message: ThreadMessage = {
  id: "m1",
  threadId: "thread",
  seq: 2,
  role: "bot",
  botId: "bot-1",
  createdAt: new Date().toISOString(),
  blocks: [{ kind: "text", text: "Answer text" }],
};

function touchScreen(only: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query === "(hover: none)" ? only : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("dragging a message's bubble", () => {
  let root: Root;
  let container: HTMLDivElement;
  const onReply = vi.fn();
  const vibrate = vi.fn();

  function render(shown: ThreadMessage = message) {
    act(() =>
      root.render(
        <div data-message-id={shown.id}>
          <div data-testid="message-bubble-frame">
            <div className="relative">
              <div data-koala-bubble="agent">
                Answer text <a href="https://example.com">the invoices of November</a>
                <div className="table" style={{ overflowX: "auto" }}>
                  <span>cell</span>
                </div>
              </div>
              <MessageHoverActions
                message={shown}
                side="end"
                onReply={onReply}
                onMarkUnread={vi.fn()}
                onReact={vi.fn(async () => {})}
              />
            </div>
          </div>
        </div>,
      ),
    );
    const table = container.querySelector<HTMLElement>(".table");
    if (table) {
      Object.defineProperty(table, "scrollWidth", { value: 900 });
      Object.defineProperty(table, "clientWidth", { value: 300 });
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    touchScreen(true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    onReply.mockClear();
    vibrate.mockClear();
    Reflect.deleteProperty(window, "matchMedia");
    Reflect.deleteProperty(navigator, "vibrate");
    vi.useRealTimers();
  });

  const row = () => container.querySelector<HTMLElement>("[data-message-id]")!;
  const bubble = () => container.querySelector<HTMLElement>("[data-koala-bubble]")!;
  const sheet = () => document.querySelector("[data-koala-message-sheet]");

  function touch(target: Element, type: string, x = 100, y = 100, cancelable = true) {
    const event = new Event(type, { bubbles: true, cancelable });
    Object.defineProperty(event, "touches", {
      value: type === "touchend" || type === "touchcancel" ? [] : [{ clientX: x, clientY: y }],
    });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  }

  it("draws the «Rispondi» mark only on a screen that is only touched", () => {
    render();
    expect(container.querySelector("[data-koala-swipe-reply]")).not.toBeNull();
    expect(container.querySelector("[data-koala-swipe-reply]")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("follows the finger, lights up past the threshold and replies when it lifts", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 108, 101);
    // Inside the slop nothing moves yet.
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    const move = touch(bubble(), "touchmove", 140, 102);
    expect(row().getAttribute("data-koala-swipe")).toBe("drag");
    expect(row().style.getPropertyValue("--koala-swipe")).toBe("30px");
    expect(row().hasAttribute("data-koala-swipe-armed")).toBe(false);
    // The move is the bubble's: the page does not scroll with it.
    expect(move.defaultPrevented).toBe(true);
    expect(vibrate).not.toHaveBeenCalled();

    touch(bubble(), "touchmove", 160, 103);
    expect(row().hasAttribute("data-koala-swipe-armed")).toBe(true);
    expect(row().style.getPropertyValue("--koala-swipe")).toBe("42.8px");
    expect(row().style.getPropertyValue("--koala-swipe-progress")).toBe("1");
    expect(vibrate).toHaveBeenCalledTimes(1);
    // Still past the threshold: it does not vibrate again.
    touch(bubble(), "touchmove", 170, 103);
    expect(vibrate).toHaveBeenCalledTimes(1);

    const end = touch(bubble(), "touchend");
    expect(onReply).toHaveBeenCalledExactlyOnceWith(message);
    // No click reaches what was under the finger.
    expect(end.defaultPrevented).toBe(true);
    expect(row().getAttribute("data-koala-swipe")).toBe("back");
    expect(row().style.getPropertyValue("--koala-swipe")).toBe("0px");
    act(() => vi.advanceTimersByTime(500));
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(row().style.getPropertyValue("--koala-swipe")).toBe("");
  });

  it("goes back and does nothing when the finger lifts before the threshold", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 150, 100);
    expect(row().getAttribute("data-koala-swipe")).toBe("drag");
    touch(bubble(), "touchend");
    expect(onReply).not.toHaveBeenCalled();
    expect(row().getAttribute("data-koala-swipe")).toBe("back");
  });

  it("does nothing when the finger comes back before lifting", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 180, 100);
    expect(row().hasAttribute("data-koala-swipe-armed")).toBe(true);
    touch(bubble(), "touchmove", 120, 100);
    expect(row().hasAttribute("data-koala-swipe-armed")).toBe(false);
    touch(bubble(), "touchend");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("never moves for the chat's scroll, even if the finger then goes sideways", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    const scroll = touch(bubble(), "touchmove", 104, 140);
    expect(scroll.defaultPrevented).toBe(false);
    touch(bubble(), "touchmove", 220, 140);
    touch(bubble(), "touchend");
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(onReply).not.toHaveBeenCalled();
  });

  it("leaves alone a move the page is already scrolling with", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 160, 100, false);
    touch(bubble(), "touchmove", 220, 100);
    touch(bubble(), "touchend");
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(onReply).not.toHaveBeenCalled();
  });

  it("does not start in the strip of the edge", () => {
    render();
    touch(bubble(), "touchstart", 20, 100);
    touch(bubble(), "touchmove", 140, 100);
    touch(bubble(), "touchend");
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(onReply).not.toHaveBeenCalled();
  });

  it("leaves a table's sideways scroll to the table", () => {
    render();
    const cell = container.querySelector<HTMLElement>(".table span")!;
    touch(cell, "touchstart", 100, 100);
    touch(cell, "touchmove", 200, 100);
    touch(cell, "touchend");
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(onReply).not.toHaveBeenCalled();
  });

  it("gives up with a second finger, or when the touch is taken away", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 180, 100);
    touch(bubble(), "touchcancel");
    expect(row().getAttribute("data-koala-swipe")).toBe("back");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("never opens the long press's sheet, however long the finger then rests", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 130, 100);
    act(() => vi.advanceTimersByTime(2000));
    expect(sheet()).toBeNull();
    touch(bubble(), "touchend");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("is given up when the long press opens: the finger that slides after it drags nothing", () => {
    render();
    touch(bubble(), "touchstart", 100, 100);
    act(() => vi.advanceTimersByTime(500));
    expect(sheet()).not.toBeNull();
    touch(bubble(), "touchmove", 200, 100);
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    touch(bubble(), "touchend");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("is not offered on a reply that is still arriving", () => {
    render({ ...message, id: "progress:run-1" });
    expect(container.querySelector("[data-koala-swipe-reply]")).toBeNull();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 200, 100);
    touch(bubble(), "touchend");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("is not there on a screen with a mouse: nothing is added and nothing moves", () => {
    touchScreen(false);
    render();
    expect(container.querySelector("[data-koala-swipe-reply]")).toBeNull();
    touch(bubble(), "touchstart", 100, 100);
    touch(bubble(), "touchmove", 200, 100);
    touch(bubble(), "touchend");
    expect(row().hasAttribute("data-koala-swipe")).toBe(false);
    expect(onReply).not.toHaveBeenCalled();
  });
});
