import { describe, expect, it } from "vitest";
import { openThreadWindow } from "../messages/message-pages.js";
import { placeCallMessage } from "./secondfire-call-order.js";
import type { LiveThreadSnapshot } from "./thread-snapshot-events.js";
import { reduceThreadSnapshot } from "./thread-snapshot-events.js";

const rows = (...names: string[]) => names.map((id) => ({ id }));
const ids = (messages: { id: string }[]) => messages.map(({ id }) => id);

describe("call words written after the answer to them", () => {
  it("shows them above it in a chat already on screen, as web and phone do", () => {
    const event = (seq: number, id: string, role: string, type: string, placeBefore?: string[]) =>
      ({
        type,
        seq,
        threadId: "thread",
        createdAt: new Date(0).toISOString(),
        payload: { messageId: id, role, placeBefore, blocks: [{ kind: "text", text: id }] },
      }) as never;
    const apply = (chat: LiveThreadSnapshot, next: never) =>
      reduceThreadSnapshot<LiveThreadSnapshot>(chat, next)!;
    const created = "thread.message.created";
    let chat: LiveThreadSnapshot = {
      threadId: "thread",
      messages: [],
      cursor: 0,
      activeRuns: [],
    } as never;
    chat = apply(chat, event(1, "Nuovi lead?", "user", created));
    chat = apply(chat, event(2, "Due.", "bot", created));
    // A line the call held back.
    chat = apply(chat, event(3, "Ci sei?", "user", created, ["Due."]));
    expect(ids(chat.messages)).toEqual(["Nuovi lead?", "Ci sei?", "Due."]);
  });

  it("stays in place when an older page is opened", () => {
    type Row = { id: string; seq?: number };
    const old = {
      threadId: "thread",
      messages: [{ id: "old", seq: 1 }] as Row[],
      olderCursor: null,
    };
    // The reply before the words and the one after them came live, without a seq.
    const onScreen: Row[] = [{ id: "first" }, { id: "words", seq: 49 }, { id: "answer" }];
    const latest = { ...old, messages: onScreen };
    expect(ids(openThreadWindow(latest, old).snapshot.messages)).toEqual([
      "old",
      "first",
      "words",
      "answer",
    ]);
  });

  it("shows words older than everything loaded above it all", () => {
    const loaded = Array.from({ length: 40 }, (_, index) => `later-${index}`);
    const placeBefore = Array.from({ length: 60 }, (_, index) => `later-${index - 20}`);
    const messages = rows(...loaded, "words");
    expect(ids(placeCallMessage(messages, "words", placeBefore))[0]).toBe("words");
  });

  it("keeps rows that are still streaming at the end", () => {
    const messages = rows("answer", "progress:run", "words");
    expect(ids(placeCallMessage(messages, "words", ["answer"]))).toEqual([
      "words",
      "answer",
      "progress:run",
    ]);
  });

  it("moves nothing when the event names no place or an unknown one", () => {
    const messages = rows("a", "b");
    expect(placeCallMessage(messages, "b", undefined)).toBe(messages);
    expect(placeCallMessage(messages, "b", ["gone"])).toBe(messages);
  });
});
