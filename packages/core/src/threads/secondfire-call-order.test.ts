import { describe, expect, it } from "vitest";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  mergeThreadHistory,
  openThreadWindow,
  prependThreadHistoryPage,
} from "../messages/message-pages.js";
import { placeCallMessage } from "./secondfire-call-order.js";
import { threadBesidePage } from "./secondfire-thread-jump.js";
import type { LiveThreadSnapshot } from "./thread-snapshot-events.js";
import { reconcileRefreshedThread, reduceThreadSnapshot } from "./thread-snapshot-events.js";

const rows = (...names: string[]) => names.map((id) => ({ id }));
const ids = (messages: readonly { id: string }[]) => messages.map(({ id }) => id);
const placed = (messages: { id: string }[], id: string, placeBefore: unknown) =>
  placeCallMessage({ olderCursor: null }, messages, id, placeBefore).messages;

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
    expect(ids(placed(messages, "words", placeBefore))[0]).toBe("words");
  });

  it("keeps rows that are still streaming at the end", () => {
    const messages = rows("answer", "progress:run", "words");
    expect(ids(placed(messages, "words", ["answer"]))).toEqual(["words", "answer", "progress:run"]);
  });

  it("moves nothing when the event names no place or an unknown one", () => {
    const messages = rows("a", "b");
    expect(placed(messages, "b", undefined)).toBe(messages);
    expect(placed(messages, "b", ["gone"])).toBe(messages);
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
      ...placeCallMessage(
        chat,
        [...chat.messages, row(seq)],
        `m${seq}`,
        chat.messages.flatMap((other) => (other.seq! > seq ? [other.id] : [])),
      ),
    });
    const seqs = (chat: { messages: readonly Row[] } | null) =>
      chat?.messages.map(({ seq }) => seq);
    const all = (from: number, to: number) => seqs(page(from, to));
    /** The page as it was read before the words at `seq` were written. */
    const without = (seq: number, read: ReturnType<typeof page>) => ({
      ...read,
      messages: read.messages.filter((message) => message.seq !== seq),
    });

    it("scrolls back to the same order whatever was loaded when the words came", () => {
      const few = late(page(161, 200), 1);
      // Their page is not there yet, so they are not either.
      expect(seqs(few)).toEqual(all(161, 200));
      const middle = prependThreadHistoryPage(few, page(61, 160));
      expect(seqs(prependThreadHistoryPage(middle, page(1, 60)))).toEqual(all(1, 200));
      expect(seqs(late({ ...page(2, 200), olderCursor: null }, 1))).toEqual(all(1, 200));
    });

    it.each([false, true])(
      "keeps words that came while the page around them was on its way (refreshed: %s)",
      (refreshed) => {
        const [older, oldest] = [without(100, page(61, 160)), without(2, page(1, 60))];
        let chat = late(late(page(161, 200), 100), 2);
        expect(seqs(chat)).toEqual(all(161, 200));
        if (refreshed) chat = mergeThreadHistory(chat, page(161, 200), true);
        const middle = prependThreadHistoryPage(chat, older)!;
        expect(seqs(middle)).toEqual(all(61, 200));
        expect(seqs(prependThreadHistoryPage(middle, oldest))).toEqual(all(1, 200));
      },
    );

    it("keeps words that came while an old page was on its way, and after it is left", () => {
      const chat = late(page(161, 200), 20);
      const opened = openThreadWindow(chat, without(20, page(1, 40)));
      expect(seqs(opened.snapshot)).toEqual([...all(1, 40)!, ...all(161, 200)!]);
      const latest = leaveThreadWindow(late(opened.snapshot, 100), opened.newerCursor);
      const middle = prependThreadHistoryPage(latest, without(100, page(41, 160)))!;
      expect(seqs(middle)).toEqual(all(41, 200));
      expect(seqs(prependThreadHistoryPage(middle, without(20, page(1, 40))))).toEqual(all(1, 200));
    });

    it("does not bring back words of a chat that was cleared since", () => {
      const chat = { ...late(page(161, 200), 100), cursor: 1, activeRuns: [], run: null };
      const event = { type: "thread.cleared", threadId: "thread", seq: 2, payload: {} };
      const cleared = reduceThreadSnapshot<LiveThreadSnapshot>(chat as never, event as never)!;
      const newest = page(201, 240);
      const grown = { ...cleared, messages: newest.messages, olderCursor: 201 } as never;
      const older = { ...page(161, 200), messages: [], olderCursor: null };
      expect(seqs(prependThreadHistoryPage(grown, older) as never)).toEqual(all(201, 240));
    });

    it("hides nothing that came live before the words when the chat is read again", () => {
      const live: Row[] = [{ id: "m198" }, { id: "m199" }];
      const chat = { ...page(150, 197), messages: [...page(150, 197).messages, ...live, row(200)] };
      const read = { ...page(200, 239), messages: page(200, 239).messages };
      expect(ids(mergeThreadHistory(chat, read, true).messages)).toEqual(
        ids(page(150, 239).messages),
      );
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

    it("keeps the way to older messages when a jump lands inside what is loaded", () => {
      const opened = openThreadWindow(page(61, 200), page(101, 140));
      expect(opened.newerCursor).toBeNull();
      expect(opened.snapshot.olderCursor).toBe(61);
      expect(seqs(opened.snapshot)).toEqual(all(61, 200));
    });

    it("orders rows that came live by the number their page gives them", () => {
      const live = { ...page(5, 9), messages: [row(5), { id: "m6" }, { id: "m7" }, row(9)] };
      const opened = openThreadWindow(live, { ...page(5, 7), messages: [row(5), row(6), row(7)] });
      expect(ids(opened.snapshot.messages)).toEqual(["m5", "m6", "m7", "m9"]);
    });

    describe("when the event of the words was lost", () => {
      /** What the server gives a chat that has `has` when it asks for what came since. */
      const reread = (read: ReturnType<typeof page>, ...late: number[]) => ({
        ...{ ...read, cursor: 9, run: null, activeRuns: [] },
        placed: late.map(row),
      });
      const open = (chat: ReturnType<typeof page>) => ({
        ...{ ...chat, cursor: 5, run: null, activeRuns: [] },
      });
      const refresh = (chat: object, read: object, newer: number | null = null) =>
        reconcileRefreshedThread(chat as never, read as never, null, true, newer).snapshot as never;

      it("shows them in the loaded history, also before its first row", () => {
        // The place of the first message was taken and empty: six messages, and then the words.
        const chat = open({ ...page(1, 6), olderCursor: null });
        const read = refresh(chat, reread({ ...page(4, 6), olderCursor: 4 }, 0));
        expect(seqs(read)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      });

      it("shows them in a page that was on its way, and nothing else is read twice", () => {
        const chat = open(page(4, 6));
        const read = refresh(chat, reread(page(4, 6), 0)) as typeof chat;
        expect(seqs(read)).toEqual([4, 5, 6]);
        expect(read.olderCursor).toBe(4);
        const older = { ...page(1, 3), olderCursor: null };
        expect(seqs(prependThreadHistoryPage(read, older))).toEqual([0, 1, 2, 3, 4, 5, 6]);
      });

      it("shows them in an old page opened by a jump that was on its way", () => {
        const latest = threadBesidePage(open(page(4, 6)), reread(page(4, 6), 0), null);
        const old = { ...page(1, 3), olderCursor: null };
        expect(seqs(openThreadWindow(latest, old).snapshot)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      });

      it.each([1, 100])("shows them in a long history of several pages: %i", (seq) => {
        const chat = open({ ...without(seq, page(1, 141)), olderCursor: null });
        expect(seqs(refresh(chat, reread(page(102, 141), seq)))).toEqual(all(1, 141));
      });

      it("shows them in an old page that is open beside the newest", () => {
        const opened = openThreadWindow(open(page(161, 200)), without(20, page(1, 40)));
        const read = refresh(opened.snapshot, reread(page(241, 280), 20), opened.newerCursor);
        expect(seqs(read)).toEqual([...all(1, 40)!, ...all(241, 280)!]);
      });
    });

    it("reads nothing again for a missing number that is no line of a call", () => {
      const chat = { ...without(100, page(61, 160)), cursor: 5 };
      const read = mergeThreadHistory(chat, { ...page(161, 200), cursor: 9 }, true);
      expect(read.olderCursor).toBe(61);
      expect(read.messages).toHaveLength(139);
    });
  });
});
