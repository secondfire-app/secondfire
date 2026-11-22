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
import { KoalaSelectableMessage, selectableBlockText } from "./koala-message-selectable";
import { messageSheetEntries } from "./koala-message-sheet";
import { selectedTextWithin } from "./koala-message-text-sheet";
import { koalaOwnReactions } from "./koala-own-reactions";
import { imageFileName, koalaSaveImage } from "./koala-save-image";
import { liftStep } from "./koala-sheet-lift";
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
      saveImage: false,
      correct: true,
    });
  });

  it("«Salva immagine» only on a message with a picture that is drawn", () => {
    const photo = {
      ...own,
      blocks: [
        { kind: "text" as const, text: "La ricevuta" },
        { kind: "image" as const, artifactId: "a1", mimeType: "image/png", name: "ricevuta.png" },
      ],
    };
    const base = { markedUnread: false, correctable: false };
    expect(messageSheetEntries(photo, { ...base, savableImage: true }).saveImage).toBe(true);
    // Not loaded yet, so there is nothing to save.
    expect(messageSheetEntries(photo, { ...base, savableImage: false }).saveImage).toBe(false);
    // No picture in the message.
    expect(messageSheetEntries(reply, { ...base, savableImage: true }).saveImage).toBe(false);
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
  it("stays where it is when the message ends above the sheet, with 12 of air", () => {
    expect(liftStep(300, 460, 0)).toBe(0);
    expect(liftStep(448, 460, 0)).toBe(0);
  });

  it("scrolls by what the sheet covers of the message, and 12 more", () => {
    expect(liftStep(460, 460, 0)).toBe(12);
    expect(liftStep(607, 460, 0)).toBe(159);
  });

  it("follows the sheet while it is still rising", () => {
    // The sheet's edge is half way up: only what it covers so far.
    expect(liftStep(607, 600, 0)).toBe(19);
    // The edge went on up after the chat had scrolled 19: the rest.
    expect(liftStep(588, 460, 19)).toBe(140);
  });

  it("goes down again when the page moves the message, as with the «NUOVO» line", () => {
    // The message was just above the sheet; a line arrived above it and pushed it 46 lower.
    expect(liftStep(494, 460, 159)).toBe(46);
  });

  it("comes back with the sheet, and never past where it started", () => {
    // The sheet is leaving: there is room again, the chat gives back what it took.
    expect(liftStep(448, 560, 159)).toBe(-100);
    expect(liftStep(548, 852, 59)).toBe(-59);
    // Nothing was taken: nothing to give back.
    expect(liftStep(300, 852, 0)).toBe(0);
  });
});

describe("the text «Seleziona testo» draws", () => {
  it("is what «Copia» copies: text, a request's question, a relayed line; nothing for a picture", () => {
    expect(selectableBlockText({ kind: "text", text: "**Totale**" })).toBe("**Totale**");
    expect(
      selectableBlockText({
        kind: "image",
        artifactId: "a1",
        mimeType: "image/png",
        name: "foto.png",
      }),
    ).toBe("");
    expect(
      selectableBlockText({
        kind: "channel_message",
        provider: "telegram",
        channelId: "channel-1",
        fromAddress: "jack",
        fromLabel: "Jack",
        text: "Ciao",
      }),
    ).toContain("Jack");
  });

  it("draws an agent's reply with its formatting, and a person's words as written", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    act(() =>
      root.render(
        <KoalaSelectableMessage
          messageRole="bot"
          blocks={[{ kind: "text", text: "**Totale**: 3\n\n- una\n- due" }]}
        />,
      ),
    );
    expect(container.querySelector("strong")?.textContent).toBe("Totale");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.textContent).not.toContain("**");

    act(() =>
      root.render(
        <KoalaSelectableMessage
          messageRole="user"
          blocks={[{ kind: "text", text: "**come scritto**" }]}
        />,
      ),
    );
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).toBe("**come scritto**");
    act(() => root.unmount());
    container.remove();
  });
});

describe("saving a picture", () => {
  it("gives the file a name the photos accept", () => {
    expect(imageFileName("ricevuta.png", "image/png")).toBe("ricevuta.png");
    expect(imageFileName("grafico", "image/jpeg")).toBe("grafico.jpg");
    expect(imageFileName("  ", "image/webp")).toBe("immagine.webp");
    expect(imageFileName("foto", "")).toBe("foto.png");
  });

  const pictureUrl = () =>
    URL.createObjectURL(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));

  it("hands the picture to the system's share sheet", async () => {
    const share = vi.fn(async (_data: ShareData) => {});
    const openTab = vi.fn();
    const outcome = await koalaSaveImage(
      pictureUrl(),
      "ricevuta",
      "image/png",
      { share, canShare: () => true },
      openTab,
    );
    expect(outcome).toBe("shared");
    const file = share.mock.calls[0]?.[0].files?.[0];
    expect(file?.name).toBe("ricevuta.png");
    expect(file?.type).toBe("image/png");
    expect(openTab).not.toHaveBeenCalled();
  });

  it("opens nothing else when the person closes the share sheet", async () => {
    const openTab = vi.fn();
    const outcome = await koalaSaveImage(
      pictureUrl(),
      "ricevuta.png",
      "image/png",
      {
        share: async () => {
          throw new DOMException("closed", "AbortError");
        },
        canShare: () => true,
      },
      openTab,
    );
    expect(outcome).toBe("cancelled");
    expect(openTab).not.toHaveBeenCalled();
  });

  it("opens the picture in a tab where a file cannot be shared", async () => {
    const openTab = vi.fn();
    const url = pictureUrl();
    expect(await koalaSaveImage(url, "ricevuta.png", "image/png", {}, openTab)).toBe("opened");
    expect(openTab).toHaveBeenCalledExactlyOnceWith(url);

    const refused = vi.fn();
    expect(
      await koalaSaveImage(
        url,
        "ricevuta.png",
        "image/png",
        { share: async () => {}, canShare: () => false },
        refused,
      ),
    ).toBe("opened");
    expect(refused).toHaveBeenCalledExactlyOnceWith(url);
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
    const text = textSheet()!.querySelector<HTMLElement>("[data-koala-message-text] p")!;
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
