// @vitest-environment jsdom

import type { MessageReaction, ThreadMessage } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KoalaCheckScopeValue } from "../koala-check-scope";
import { KoalaCheckProvider } from "../koala-check-scope";
import { sheetDragCloses } from "../koala-sheet";
import { messageSheetEntries, sheetLift } from "./koala-message-sheet";
import { selectedTextWithin } from "./koala-message-text-sheet";
import { koalaOwnReactions } from "./koala-own-reactions";
import { MessageHoverActions } from "./message-hover-actions";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce(
        (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
        "",
      ),
  }),
}));

const reply: ThreadMessage = {
  id: "m2",
  threadId: "thread",
  seq: 2,
  role: "bot",
  botId: "bot-1",
  createdAt: new Date().toISOString(),
  blocks: [{ kind: "text", text: "Answer text" }],
};
const own: ThreadMessage = {
  id: "m1",
  threadId: "thread",
  seq: 1,
  role: "user",
  createdAt: new Date().toISOString(),
  blocks: [{ kind: "text", text: "A question" }],
};

describe("what the sheet offers, by the menu's own checks", () => {
  it("an agent's reply: everything", () => {
    expect(messageSheetEntries(reply, { markedUnread: false, correctable: true })).toEqual({
      reactions: true,
      reply: true,
      markUnread: true,
      copy: true,
      selectText: true,
      correct: true,
    });
  });

  it("no «Segna come non letto» on the message already marked", () => {
    expect(messageSheetEntries(reply, { markedUnread: true, correctable: true }).markUnread).toBe(
      false,
    );
  });

  it("no reactions and no «Segna come non letto» where the menu has none", () => {
    // A helper's card takes neither a reaction nor the unread mark, and is not corrected.
    const helper = { ...reply, id: "subagent:1" };
    const entries = messageSheetEntries(helper, { markedUnread: false, correctable: false });
    expect(entries.reactions).toBe(false);
    expect(entries.markUnread).toBe(false);
    expect(entries.correct).toBe(false);
    expect(entries.reply).toBe(true);
  });

  it("no reactions on a message relayed from a chat app", () => {
    const relayed = {
      ...own,
      blocks: [
        {
          kind: "channel_message" as const,
          provider: "telegram",
          channelId: "channel-1",
          fromAddress: "jack",
          fromLabel: "Jack",
          text: "Ciao",
        },
      ],
    };
    const entries = messageSheetEntries(relayed, { markedUnread: false, correctable: false });
    expect(entries.reactions).toBe(false);
    expect(entries.markUnread).toBe(true);
    expect(entries.copy).toBe(true);
  });

  it("no «Copia» and no «Seleziona testo» on a message with no text", () => {
    const image = {
      ...reply,
      blocks: [
        { kind: "image" as const, artifactId: "a1", mimeType: "image/png", name: "foto.png" },
      ],
    };
    const entries = messageSheetEntries(image, { markedUnread: false, correctable: true });
    expect(entries.copy).toBe(false);
    expect(entries.selectText).toBe(false);
    expect(entries.reply).toBe(true);
  });
});

describe("the chat under the sheet", () => {
  it("stays where it is when the message ends above the sheet", () => {
    expect(sheetLift(300, 852, 392)).toBe(0);
    // 12 of air between the message and the sheet.
    expect(sheetLift(448, 852, 392)).toBe(0);
  });

  it("rises by what the sheet would cover, and 12 more", () => {
    expect(sheetLift(460, 852, 392)).toBe(12);
    expect(sheetLift(700, 852, 392)).toBe(252);
  });
});

describe("dragging a sheet down", () => {
  it("closes it past 72, not before", () => {
    expect(sheetDragCloses(0)).toBe(false);
    expect(sheetDragCloses(72)).toBe(false);
    expect(sheetDragCloses(73)).toBe(true);
  });
});

describe("the reactions this person gave", () => {
  const reaction = (id: string, emoji: string, author?: { id: string; name: string }) => ({
    id,
    role: "user",
    blocks: [{ kind: "text" as const, text: emoji }],
    replyToMessageId: "m2",
    author,
  });
  const shown = new Map<string, Map<MessageReaction, number>>([
    [
      "m2",
      new Map<MessageReaction, number>([
        ["👍", 2],
        ["🎉", 1],
      ]),
    ],
  ]);

  it("are the ones with no other author", () => {
    const mine = koalaOwnReactions(
      [
        reaction("r1", "👍", { id: "me", name: "Me" }),
        reaction("r2", "👍", { id: "jack", name: "Jack" }),
        reaction("r3", "🎉", { id: "jack", name: "Jack" }),
      ],
      shown,
      "me",
    );
    expect([...(mine.get("m2") ?? [])]).toEqual(["👍"]);
  });

  it("count a reply with no author as this person's, as a bubble does", () => {
    const mine = koalaOwnReactions([reaction("r1", "🎉")], shown, "me");
    expect([...(mine.get("m2") ?? [])]).toEqual(["🎉"]);
  });

  it("leave out a one-emoji reply the chat draws as a bubble", () => {
    const mine = koalaOwnReactions([reaction("r1", "❤️")], shown, "me");
    expect(mine.size).toBe(0);
  });
});

describe("the part of the text that is selected", () => {
  const within = { contains: (node: Node | null) => node !== null && node !== outside };
  const outside = document.createTextNode("elsewhere");
  const inside = document.createTextNode("Answer text");
  const selection = (anchorNode: Node, focusNode: Node, text: string, isCollapsed = false) => ({
    anchorNode,
    focusNode,
    isCollapsed,
    toString: () => text,
  });

  it("is what the selection covers inside the sheet's text", () => {
    expect(selectedTextWithin(selection(inside, inside, "  Answer "), within)).toBe("Answer");
  });

  it("is nothing for a caret, or a selection that leaves the text", () => {
    expect(selectedTextWithin(selection(inside, inside, "", true), within)).toBe("");
    expect(selectedTextWithin(selection(inside, outside, "Answer else"), within)).toBe("");
    expect(selectedTextWithin(null, within)).toBe("");
  });

  it("is cut to what a quote may hold", () => {
    const long = "a".repeat(5000);
    const cut = selectedTextWithin(selection(inside, inside, long), within);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.length).toBeLessThan(5000);
  });
});

function touchScreen(only: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query === "(hover: none)" ? only : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("the sheet of a message's commands", () => {
  let root: Root;
  let container: HTMLDivElement;
  const onReply = vi.fn();
  const onMarkUnread = vi.fn();
  const onReact = vi.fn(async () => {});
  const onQuote = vi.fn();
  const correct = vi.fn();
  const checks: KoalaCheckScopeValue = {
    draft: null,
    correct,
    close: () => {},
    openChecks: () => {},
  };

  function render(
    message: ThreadMessage,
    props: { markedUnread?: boolean; ownReactions?: ReadonlySet<MessageReaction> } = {},
  ) {
    act(() =>
      root.render(
        <KoalaCheckProvider value={checks}>
          <textarea name="chat-message" />
          <div data-message-id={message.id}>
            <div data-testid="message-bubble-frame">
              <div className="relative">
                <div data-koala-bubble="agent">Answer text</div>
                <MessageHoverActions
                  message={message}
                  side="end"
                  speakerName="Lia"
                  onReply={onReply}
                  onMarkUnread={onMarkUnread}
                  onReact={onReact}
                  onQuote={onQuote}
                  {...props}
                />
              </div>
            </div>
          </div>
        </KoalaCheckProvider>,
      ),
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    touchScreen(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    for (const mock of [onReply, onMarkUnread, onReact, onQuote, correct]) mock.mockClear();
    Reflect.deleteProperty(window, "matchMedia");
    Reflect.deleteProperty(document, "execCommand");
    vi.useRealTimers();
  });

  const bubble = () => container.querySelector<HTMLElement>("[data-koala-bubble]")!;
  const sheet = () => document.querySelector<HTMLElement>("[data-koala-message-sheet]");
  const textSheet = () => document.querySelector<HTMLElement>("[data-koala-message-text-sheet]");
  const rows = () =>
    [...(sheet()?.querySelectorAll<HTMLElement>("[data-koala-card-row]") ?? [])].map(
      (row) => row.textContent,
    );
  const row = (label: string) =>
    [...(sheet()?.querySelectorAll<HTMLElement>("[data-koala-card-row]") ?? [])].find(
      (entry) => entry.textContent === label,
    )!;

  function touch(type: string, x = 100, y = 100) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", {
      value: type === "touchend" ? [] : [{ clientX: x, clientY: y }],
    });
    act(() => {
      bubble().dispatchEvent(event);
    });
    return event;
  }
  function press() {
    touch("touchstart");
    act(() => vi.advanceTimersByTime(500));
    return touch("touchend");
  }
  async function click(element: HTMLElement | null | undefined) {
    if (!element) throw new Error("Missing element");
    await act(async () => element.click());
  }

  it("opens with a long press, in the place of the menu under the bubble", () => {
    render(reply);
    expect(sheet()).toBeNull();
    const lifted = press();
    expect(sheet()).not.toBeNull();
    // The finger that pressed is not a tap on the link or the key under it.
    expect(lifted.defaultPrevented).toBe(true);
    const actions = container.querySelector('[data-testid="message-hover-actions"]')!;
    expect(actions.hasAttribute("data-koala-open")).toBe(false);
    expect(actions.hasAttribute("data-koala-pressed")).toBe(true);
  });

  it("has a name, the role of a window, and the six reactions with the given one chosen", () => {
    render(reply, { ownReactions: new Set<MessageReaction>(["❤️"]) });
    press();
    expect(sheet()?.getAttribute("role")).toBe("dialog");
    const title = document.getElementById(sheet()?.getAttribute("aria-labelledby") ?? "");
    expect(title?.textContent).toContain("Message actions, Lia");
    const keys = [
      ...sheet()!.querySelectorAll<HTMLElement>("[data-koala-message-reactions] button"),
    ];
    expect(keys.map((key) => key.textContent)).toEqual(["👍", "👎", "❤️", "😂", "🎉", "😮"]);
    expect(keys.map((key) => key.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "true",
      "false",
      "false",
      "false",
    ]);
  });

  it("lists the commands in groups, and nothing the owner did not ask for", () => {
    render(reply);
    press();
    expect(rows()).toEqual([
      "Reply",
      "Mark as unread",
      "Copy",
      "Select text",
      "Correct and remember",
    ]);
    const groups = [...sheet()!.querySelectorAll("[data-koala-card-group]")].map(
      (group) => group.querySelectorAll("[data-koala-card-row]").length,
    );
    expect(groups).toEqual([2, 2, 1]);
    expect(sheet()?.textContent).not.toMatch(/ID|Report/);
  });

  it("offers a person's own message no «Correct and remember»", () => {
    render(own);
    press();
    expect(rows()).not.toContain("Correct and remember");
    expect(rows()).toContain("Reply");
  });

  it("offers the message already marked no «Mark as unread»", () => {
    render(reply, { markedUnread: true });
    press();
    expect(rows()).toEqual(["Reply", "Copy", "Select text", "Correct and remember"]);
  });

  it("replies, and closes", async () => {
    render(reply);
    press();
    await click(row("Reply"));
    expect(onReply).toHaveBeenCalledExactlyOnceWith(reply);
    act(() => vi.advanceTimersByTime(600));
    expect(sheet()).toBeNull();
  });

  it("marks as unread, corrects and reacts as the menu does", async () => {
    render(reply);
    press();
    await click(row("Mark as unread"));
    expect(onMarkUnread).toHaveBeenCalledExactlyOnceWith(reply);
    act(() => vi.advanceTimersByTime(600));

    press();
    await click(row("Correct and remember"));
    expect(correct).toHaveBeenCalledExactlyOnceWith(reply);
    act(() => vi.advanceTimersByTime(600));

    press();
    await click(
      [...sheet()!.querySelectorAll<HTMLElement>("[data-koala-message-reactions] button")].find(
        (key) => key.textContent === "🎉",
      ),
    );
    expect(onReact).toHaveBeenCalledExactlyOnceWith(reply, "🎉");
  });

  it("does not send again a reaction already given", async () => {
    render(reply, { ownReactions: new Set<MessageReaction>(["👍"]) });
    press();
    await click(
      [...sheet()!.querySelectorAll<HTMLElement>("[data-koala-message-reactions] button")].find(
        (key) => key.textContent === "👍",
      ),
    );
    expect(onReact).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(600));
    expect(sheet()).toBeNull();
  });

  it("copies the message, says so, then closes", async () => {
    let copied = "";
    document.execCommand = vi.fn(() => {
      const field = document.querySelector("textarea:not([name])");
      copied = field instanceof HTMLTextAreaElement ? field.value : "";
      return true;
    });
    render(reply);
    press();
    await click(row("Copy"));
    expect(copied).toBe("Answer text");
    expect(rows()).toContain("Copied");
    expect(sheet()?.querySelector('[role="status"]')?.textContent).toBe("Copied");
    // The menu under the bubble does not come back to say it.
    expect(
      container
        .querySelector('[data-testid="message-hover-actions"]')
        ?.hasAttribute("data-koala-open"),
    ).toBe(false);
    act(() => vi.advanceTimersByTime(700));
    act(() => vi.advanceTimersByTime(600));
    expect(sheet()).toBeNull();
  });

  it("opens the text to select, and replies quoting the part selected", async () => {
    render(reply);
    press();
    await click(row("Select text"));
    act(() => vi.advanceTimersByTime(600));
    expect(sheet()).toBeNull();
    const text = textSheet()!.querySelector<HTMLElement>("[data-koala-message-text]")!;
    expect(text.textContent).toBe("Answer text");
    expect(textSheet()?.getAttribute("role")).toBe("dialog");
    const quote = textSheet()!.querySelector<HTMLButtonElement>("[data-koala-message-quote]")!;
    expect(quote.disabled).toBe(true);

    const range = document.createRange();
    range.setStart(text.firstChild!, 0);
    range.setEnd(text.firstChild!, 6);
    act(() => {
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(quote.disabled).toBe(false);
    await click(quote);
    expect(onQuote).toHaveBeenCalledExactlyOnceWith(reply, "Answer");
  });

  it("does not open on a screen with a mouse: the menu beside the bubble stays", () => {
    touchScreen(false);
    render(reply);
    press();
    expect(sheet()).toBeNull();
    expect(
      container
        .querySelector('[data-testid="message-hover-actions"]')
        ?.hasAttribute("data-koala-open"),
    ).toBe(true);
  });
});
