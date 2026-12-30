import { expect, it } from "vitest";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  mergeThreadHistory,
  openThreadWindow,
  prependThreadHistoryPage,
  threadWindowMessages,
} from "../messages/message-pages.js";
import { readTooEarly, threadBesidePage } from "./secondfire-thread-jump.js";
import type { LiveThreadSnapshot } from "./thread-snapshot-events.js";
import { reduceThreadSnapshot } from "./thread-snapshot-events.js";

type Row = LiveThreadSnapshot["messages"][number];

const STEPS = [
  ...["write", "write", "reserve", "late", "late", "scroll", "jump", "refresh"],
  ...["arrive", "arrive", "forward", "leave"],
] as const;

function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    chance: (odds: number) => next() < odds,
    pick: <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]!,
  };
}

/** The saved chat: a call reserves numbers and can write their lines after later messages. */
function savedChat() {
  const rows: (Row & { seq: number })[] = [];
  const events: { seq: number }[] = [];
  /** By the event that wrote them. */
  const lateLines = new Map<number, Row>();
  /** Only a line written late may be of a call, and be the only sign of it. */
  const write = (seq: number, late: boolean) => {
    const callId = late ? "call" : undefined;
    const row = { id: `m${seq}`, threadId: "t", seq, role: "user", callId, blocks: [] };
    const placeBefore = rows.filter((other) => other.seq > seq).map(({ id }) => id);
    if (placeBefore.length) lateLines.set(events.length + 1, row as never);
    rows.push(row as never);
    rows.sort((a, b) => a.seq - b.seq);
    events.push({
      type: "thread.message.created",
      threadId: "t",
      seq: events.length + 1,
      createdAt: new Date(0).toISOString(),
      payload: {
        ...{ messageId: row.id, role: row.role, callId: row.callId, blocks: row.blocks },
        ...(late && { seq, placeBefore }),
      },
    } as never);
  };
  const page = (size: number, before = Number.POSITIVE_INFINITY) => {
    const older = rows.filter(({ seq }) => seq < before);
    const messages: Row[] = older.slice(-size);
    return {
      threadId: "t",
      messages,
      olderCursor: older.length > size ? older.at(-size)!.seq : null,
    };
  };
  /** The newest page, as the server gives it to a chat that has the events up to `since`. */
  const latest = (since?: number) => {
    const newest = page(2);
    const placed = [...lateLines].flatMap(([event, row]) =>
      since !== undefined && event > since && row.seq! < (newest.olderCursor ?? 0) ? [row] : [],
    );
    const seen = { cursor: events.length, run: null, activeRuns: [] };
    return { ...newest, ...(placed.length && { placed }), ...seen } as LiveThreadSnapshot;
  };
  return { rows, events, write, page, latest };
}

const seqs = (messages: readonly { id: string }[]) => messages.map(({ id }) => Number(id.slice(1)));

it.each([
  ["every event comes", 0.8],
  ["some events are lost and only read again", 0.8, 0.5],
  ["no event comes and the chat is only read again", 0, 1],
])("shows every saved line once and in order when %s", (_, comes, lost = 0) => {
  for (let seed = 0; seed < 1000; seed += 1) {
    const { chance, pick } = dice(seed);
    const saved = savedChat();
    // Also the place of the first message can be taken and still empty.
    let next = seed % 2;
    let reserved: number[] = seed % 4 ? [] : [next++];
    for (let index = 0; index < 4; index += 1) saved.write(next++, false);
    let chat = saved.latest();
    let newer: number | null = null;
    let onTheirWay: (() => void)[] = [];
    const live = (from: LiveThreadSnapshot) =>
      saved.events
        .filter(({ seq }) => seq > (from.cursor ?? 0))
        .reduce((shown, event) => reduceThreadSnapshot(shown, event as never)!, from);

    const steps: Record<(typeof STEPS)[number], () => void> = {
      write: () => saved.write(next++, false),
      reserve: () => reserved.push(next++),
      late: () => {
        if (!reserved.length) return;
        const place = pick(reserved);
        reserved = reserved.filter((other) => other !== place);
        saved.write(place, true);
      },
      scroll: () => {
        const from = chat.olderCursor;
        if (from == null) return;
        const page = saved.page(3, from);
        onTheirWay.push(() => {
          if (chat.olderCursor === from) chat = prependThreadHistoryPage(chat, page)!;
        });
      },
      jump: () => {
        const before = pick(saved.rows).seq;
        const read = () => [chat, saved.page(3, before), saved.latest(chat.cursor)] as const;
        let [asked, page, latest] = read();
        if (!page.messages.length) return;
        onTheirWay.push(() => {
          if (readTooEarly(asked, chat, latest)) [asked, page, latest] = read();
          const opened = openThreadWindow(threadBesidePage(chat, latest, newer), page);
          chat = opened.snapshot;
          newer = opened.newerCursor;
        });
      },
      refresh: () => {
        const latest = saved.latest(chat.cursor);
        onTheirWay.push(() => {
          if (chat.cursor! <= latest.cursor!) chat = mergeThreadHistory(chat, latest, true, newer);
        });
      },
      arrive: () => {
        for (const arrive of onTheirWay) arrive();
        onTheirWay = [];
      },
      forward: () => {
        const from = newer;
        if (from === null) return;
        const messages: Row[] = saved.rows.filter(({ seq }) => seq > from).slice(0, 2);
        const page = { threadId: "t", messages, olderCursor: null };
        const read = appendNewerThreadPage(chat, from, page, messages.at(-1)?.seq ?? null);
        chat = read.snapshot;
        newer = read.newerCursor;
      },
      leave: () => {
        chat = leaveThreadWindow(chat, newer);
        newer = null;
      },
    };

    const story: string[] = [];
    for (let count = 0; count < 40; count += 1) {
      const step = pick(STEPS);
      story.push(step);
      steps[step]();
      if (chance(comes)) chat = live(chat);
      // What the chat shows once it has caught up, with the events or without them.
      const view = chance(lost)
        ? mergeThreadHistory(chat, saved.latest(chat.cursor), true, newer)
        : live(chat);
      if (lost && chance(0.5)) chat = view;
      const from = view.olderCursor ?? 0;
      const upTo = newer ?? Number.POSITIVE_INFINITY;
      const shown = seqs(threadWindowMessages(view.messages, newer));
      const due = saved.rows.map(({ seq }) => seq).filter((seq) => seq >= from && seq <= upTo);
      const told = `seed ${seed}: ${story.join(" ")}`;
      expect(
        shown.filter((seq) => seq >= from),
        told,
      ).toEqual(due);
      expect(shown, told).toEqual([...shown].sort((a, b) => a - b));
    }
    const caughtUp = lost
      ? mergeThreadHistory(chat, saved.latest(chat.cursor), true, newer)
      : live(chat);
    let whole = leaveThreadWindow(caughtUp, newer);
    while (whole.olderCursor != null)
      whole = prependThreadHistoryPage(whole, saved.page(3, whole.olderCursor))!;
    expect(seqs(whole.messages), `seed ${seed}`).toEqual(saved.rows.map(({ seq }) => seq));
  }
});
