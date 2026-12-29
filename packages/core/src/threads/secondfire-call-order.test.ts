import { describe, expect, it } from "vitest";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  mergeThreadHistory,
  openThreadWindow,
  prependThreadHistoryPage,
} from "../messages/message-pages.js";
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

  describe("in a long chat", () => {
    type Row = { id: string; seq?: number };
    const row = (seq: number): Row => ({ id: `m${seq}`, seq });
    const page = (from: number, to: number) => ({
      threadId: "thread",
      messages: Array.from({ length: to - from + 1 }, (_, index) => row(from + index)),
      olderCursor: from > 1 ? from : null,
    });
    /** The words that began at `seq` are written only now. */
    const late = <T extends ReturnType<typeof page>>(chat: T, seq: number): T => ({
      ...chat,
      messages: placeCallMessage(
        [...chat.messages, row(seq)],
        `m${seq}`,
        chat.messages.flatMap((other) => (other.seq! > seq ? [other.id] : [])),
        chat.olderCursor,
      ),
    });
    const seqs = (chat: { messages: readonly Row[] } | null) =>
      chat?.messages.map(({ seq }) => seq);
    const all = (from: number, to: number) => seqs(page(from, to));

    it("scrolls back to the same order whatever was loaded when the words came", () => {
      const few = late(page(161, 200), 1);
      // Their page is not there yet, so they are not either.
      expect(seqs(few)).toEqual(all(161, 200));
      const middle = prependThreadHistoryPage(few, page(61, 160));
      expect(seqs(prependThreadHistoryPage(middle, page(1, 60)))).toEqual(all(1, 200));
      expect(seqs(late({ ...page(2, 200), olderCursor: null }, 1))).toEqual(all(1, 200));
    });

    it("puts a page around words that are already shown", () => {
      const chat = { ...page(161, 200), messages: [row(100), ...page(161, 200).messages] };
      expect(seqs(prependThreadHistoryPage(chat, page(61, 160)))).toEqual(all(61, 200));
    });

    it.each([false, true])(
      "hides nothing after words written between two open pages (refreshed: %s)",
      (refreshed) => {
        const opened = openThreadWindow(page(161, 200), page(1, 40));
        expect(opened.newerCursor).toBe(40);
        let chat = opened.snapshot;
        if (refreshed) chat = mergeThreadHistory(chat, page(161, 200), true, 40);
        const latest = leaveThreadWindow(late(chat, 100), 40);
        expect(seqs(latest)).toEqual(all(161, 200));
        expect(latest.olderCursor).toBe(161);
      },
    );

    it("loses no message when the old page had been read on into the newest", () => {
      // A place nobody used leaves a number out.
      const newest = {
        ...page(5, 9),
        messages: page(5, 9).messages.filter(({ seq }) => seq !== 6),
      };
      const opened = openThreadWindow(newest, page(1, 2));
      const read = appendNewerThreadPage(opened.snapshot, 2, page(3, 4), 4);
      expect(read.newerCursor).toBe(5);
      const latest = leaveThreadWindow(read.snapshot, read.newerCursor);
      const missing = page(1, latest.olderCursor! - 1);
      expect(seqs(prependThreadHistoryPage(latest, missing))).toEqual([1, 2, 3, 4, 5, 7, 8, 9]);
    });
  });
});
