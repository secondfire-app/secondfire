// @vitest-environment jsdom

import type { Bot, ThreadSnapshot } from "@secondfire/contracts";
import { foldPeerReplies, reduceThreadSnapshot } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../../../lib/query/query";
import { useMessageJump } from "./use-message-jump";
import { useThreadState } from "./use-thread-state";
import { useThreadSync } from "./use-thread-sync";

vi.mock("@secondfire/core", async (original) => ({
  ...(await original<typeof import("@secondfire/core")>()),
  runThreadSubscription: vi.fn(async () => {}),
}));
vi.mock("@secondfire/core/query", () => ({ fetchFresh: vi.fn(async () => []) }));

const row = (seq: number) => ({
  ...{ id: `m${seq}`, seq, role: "user" as const, createdAt: new Date(0).toISOString() },
  blocks: [{ kind: "text" as const, text: `Riga ${seq}` }],
});
const chat = (olderCursor: number | null, ...seqs: number[]) =>
  ({
    ...{ threadId: "thread", botId: "bot", cursor: 10, olderCursor, run: null },
    messages: seqs.map(row),
  }) as unknown as ThreadSnapshot;

const nothing = () => undefined;
const queries = {
  threads: { get: { queryKey: () => ["thread"] } },
  routines: { list: { queryOptions: nothing }, history: { key: () => ["history"] } },
  skills: { list: { queryOptions: nothing } },
};
const computerState = {
  ...{ computerRef: { current: null }, computerOpenRef: { current: false } },
  ...{ computerBotIdRef: { current: null }, commitComputer: nothing, cacheComputerFor: nothing },
  ...{ showCachedComputer: nothing, refreshComputerScreen: async () => {} },
  ...{ isOwnControlEvent: () => false, isOwnAnswer: () => false },
};

/** The chat of the web app; `page` answers when the test lets it. */
async function open(
  snapshot: ThreadSnapshot,
  page: Promise<ThreadSnapshot>,
  /** What the server says when the chat is read again. */
  get: (input: { since?: number | null }) => Promise<ThreadSnapshot> = async () => snapshot,
) {
  const rpc = {
    threads: {
      get: vi.fn(get),
      messages: vi.fn(() => page),
    },
  };
  let thread!: ReturnType<typeof useThreadState>;
  let sync!: ReturnType<typeof useThreadSync>;
  let jump!: ReturnType<typeof useMessageJump>;
  const transcript = foldPeerReplies([], { includePeerReceipts: true });
  const searchParams = new URLSearchParams();
  const active = { id: "bot", name: "Bot", status: "idle", threadStatus: "idle" };
  const shared = { rpc, queries, active, inGroup: false, groupId: undefined };
  const stable = {
    ...{ activeGroupId: { current: undefined }, botsRef: { current: [] } },
    ...{ searchParamsRef: { current: searchParams }, refreshBots: async () => {} },
  };
  function Probe() {
    thread = useThreadState(false);
    const activeBotId = useRef<string | undefined>("bot");
    const refs = { ...shared, thread, activeBotId, activeGroupId: stable.activeGroupId };
    sync = useThreadSync({
      ...{ ...refs, ...stable, computerState, notifyBrowserForEvent: nothing },
    } as never);
    jump = useMessageJump({
      ...{ ...refs, transcript, searchParams, setSearchParams: nothing, setPanel: nothing },
      ...{ active: active as unknown as Bot, commitComputer: nothing, setPanelState: nothing },
      ...{ editRoutine: nothing, resetRoutineTarget: nothing },
    } as never);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  act(() => thread.commitSnapshot(snapshot));
  return {
    shown: () => thread.snapshot?.messages.map(({ seq }) => seq),
    loadOlder: () => void act(() => void sync.paging.onLoadOlder()),
    jump: (id: string) => act(() => void jump.jumpToReplyMessage(id)),
    refresh: () => act(async () => void (await sync.refreshThread("bot"))),
    asked: rpc.threads.get,
    /** A call writes the line that began at `seq` only now. */
    lateLine: (seq: number) =>
      act(() =>
        thread.updateSnapshot((snap) => {
          const { id: messageId, role, blocks, createdAt } = row(seq);
          const later = snap!.messages.filter((other) => other.seq! > seq);
          const event = {
            ...{ type: "thread.message.created", threadId: "thread", seq: snap!.cursor + 1 },
            ...{ createdAt, botId: "bot" },
            payload: { messageId, role, blocks, seq, placeBefore: later.map(({ id }) => id) },
          };
          return reduceThreadSnapshot(snap as never, event as never) as never;
        }),
      ),
    close: () => act(() => root.unmount()),
  };
}

describe("a line that a call writes late, on the web", () => {
  beforeEach(() => void vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
  afterEach(() => {
    queryClient.clear();
    vi.unstubAllGlobals();
  });

  it.each(["scrolling back", "a jump to an old message"])(
    "is not lost when the page around it is already on its way for %s",
    async (reason) => {
      const page = deferred<ThreadSnapshot>();
      const web = await open(chat(5, 5, 6, 7), page.promise);
      if (reason === "scrolling back") web.loadOlder();
      else web.jump("m1");
      web.lateLine(2);
      expect(web.shown()).toEqual([5, 6, 7]);
      await act(async () => page.resolve(chat(null, 1, 3, 4)));
      expect(web.shown()).toEqual([1, 2, 3, 4, 5, 6, 7]);
      web.close();
    },
  );

  /** The server lists the line at 0 for a chat that lacks its event, which never comes. */
  const read =
    (...seqs: number[]) =>
    async ({ since }: { since?: number | null }) => ({
      ...{ ...chat(seqs[0]!, ...seqs), cursor: 11 },
      ...((since ?? 10) < 11 && { placed: [row(0)] }),
    });

  it.each(["scrolling back", "a jump to an old message"])(
    "is not lost with its event when the page around it is on its way for %s",
    async (reason) => {
      const page = deferred<ThreadSnapshot>();
      const web = await open(chat(4, 4, 5, 6), page.promise, read(4, 5, 6) as never);
      if (reason === "scrolling back") {
        web.loadOlder();
        await web.refresh();
        expect(web.shown()).toEqual([4, 5, 6]);
      } else web.jump("m1");
      await act(async () => page.resolve(chat(null, 1, 2, 3)));
      expect(web.asked).toHaveBeenCalledTimes(1);
      expect(web.asked.mock.calls[0]![0]).toMatchObject({ botId: "bot", since: 10 });
      expect(web.shown()).toEqual([0, 1, 2, 3, 4, 5, 6]);
      web.close();
    },
  );

  it("is not lost with its event in what is already loaded, before the first row", async () => {
    const page = deferred<ThreadSnapshot>();
    const web = await open(chat(4, 4, 5, 6), page.promise, read(4, 5, 6) as never);
    web.loadOlder();
    await act(async () => page.resolve(chat(null, 1, 2, 3)));
    await web.refresh();
    expect(web.shown()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    web.close();
  });
});
