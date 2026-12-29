import { expect, it } from "vitest";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  mergeThreadHistory,
  openThreadWindow,
  prependThreadHistoryPage,
  threadWindowMessages,
} from "../messages/message-pages.js";
import { threadBesidePage } from "./secondfire-thread-jump.js";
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
  const write = (seq: number, late: boolean) => {
    const row = { id: `m${seq}`, threadId: "t", seq, role: "user", callId: "call", blocks: [] };
    const placeBefore = rows.filter((other) => other.seq > seq).map(({ id }) => id);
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
  const latest = () =>
    ({ ...page(2), cursor: events.length, run: null, activeRuns: [] }) as LiveThreadSnapshot;
  return { rows, events, write, page, latest };
}

const seqs = (messages: readonly { id: string }[]) => messages.map(({ id }) => Number(id.slice(1)));

it("shows every saved line once and in order, whatever page was on its way", () => {
  for (let seed = 0; seed < 1000; seed += 1) {
    const { chance, pick } = dice(seed);
    const saved = savedChat();
    let next = 1;
    let reserved: number[] = [];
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
        const page = saved.page(3, pick(saved.rows).seq);
        const latest = saved.latest();
        if (!page.messages.length) return;
        onTheirWay.push(() => {
          const opened = openThreadWindow(threadBesidePage(chat, latest, newer), page);
          chat = opened.snapshot;
          newer = opened.newerCursor;
        });
      },
      refresh: () => {
        const latest = saved.latest();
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
      if (chance(0.8)) chat = live(chat);
      const view = live(chat);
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
    let whole = leaveThreadWindow(live(chat), newer);
    while (whole.olderCursor != null)
      whole = prependThreadHistoryPage(whole, saved.page(3, whole.olderCursor))!;
    expect(seqs(whole.messages), `seed ${seed}`).toEqual(saved.rows.map(({ seq }) => seq));
  }
});
