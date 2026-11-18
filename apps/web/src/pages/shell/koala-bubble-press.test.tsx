// @vitest-environment jsdom

import type { ThreadMessage } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageHoverActions } from "./chat/message-hover-actions";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

const message: ThreadMessage = {
  id: "m1",
  threadId: "thread",
  seq: 2,
  role: "bot",
  createdAt: new Date().toISOString(),
  blocks: [{ kind: "text", text: "Answer text" }],
};

let root: Root;
let container: HTMLDivElement;
const onReply = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // As in the message view: the bubble and the commands share one positioned wrapper.
  act(() =>
    root.render(
      <div className="relative">
        <div data-koala-bubble="agent">Answer text</div>
        <MessageHoverActions
          message={message}
          side="end"
          onReply={onReply}
          onMarkUnread={vi.fn()}
          onReact={vi.fn(async () => {})}
        />
      </div>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  onReply.mockClear();
  vi.useRealTimers();
});

const bubble = () => container.querySelector<HTMLElement>("[data-koala-bubble]")!;
const actions = () =>
  container.querySelector<HTMLElement>('[data-testid="message-hover-actions"]')!;
const isOpen = () => actions().hasAttribute("data-koala-open");

function touch(target: Element, type: string, x = 10, y = 10) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", {
    value: type === "touchend" ? [] : [{ clientX: x, clientY: y }],
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

describe("the commands of a message on a touch screen", () => {
  it("open with a long press on the bubble, and say which side they belong to", () => {
    expect(isOpen()).toBe(false);
    expect(actions().getAttribute("data-koala-side")).toBe("end");
    touch(bubble(), "touchstart");
    act(() => vi.advanceTimersByTime(500));
    expect(isOpen()).toBe(true);
  });

  it("stay closed for a tap or a scroll", () => {
    touch(bubble(), "touchstart");
    act(() => vi.advanceTimersByTime(200));
    touch(bubble(), "touchend");
    act(() => vi.advanceTimersByTime(500));
    expect(isOpen()).toBe(false);
    touch(bubble(), "touchstart", 10, 10);
    touch(bubble(), "touchmove", 10, 40);
    act(() => vi.advanceTimersByTime(500));
    expect(isOpen()).toBe(false);
  });

  it("close with a touch elsewhere, and after a command", () => {
    touch(bubble(), "touchstart");
    act(() => vi.advanceTimersByTime(500));
    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(isOpen()).toBe(false);
    touch(bubble(), "touchstart");
    act(() => vi.advanceTimersByTime(500));
    act(() => container.querySelector<HTMLElement>('[aria-label="Reply"]')!.click());
    expect(onReply).toHaveBeenCalledOnce();
    expect(isOpen()).toBe(false);
  });
});
