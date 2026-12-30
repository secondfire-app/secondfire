// @vitest-environment jsdom

import type { ThreadHistory } from "@secondfire/core";
import { reduceThreadSnapshot } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import type { MobileMessage, MobileSnapshot } from "../api/mobile-types";
import type { ThreadListScroll } from "./scroll/thread-list-scroll";
import { ThreadScrollBehavior } from "./scroll/thread-scroll";
import { useThreadSnapshot } from "./thread-history";
import { useThreadPaging } from "./thread-paging";
import { applyThreadMessageJump } from "./thread-window";

vi.mock("../api/api", () => ({
  rpc: vi.fn(),
  captureApiRequestContext: async () => ({ headers: {} }),
}));
vi.mock("../api/verified-scope", () => ({ isVerifiedScopeCurrent: () => true }));
vi.mock("../inbox/saved-chats", () => ({ liveSavedChatsScope: async () => ({ spaceId: "one" }) }));
vi.mock("../api/user-error", () => ({ errorText: (_: unknown, fallback: string) => fallback }));
vi.mock("../preferences/response-streaming", () => ({
  getCachedResponseStreamingEnabled: () => false,
  subscribeResponseStreaming: () => () => {},
}));

const row = (seq: number): MobileMessage => ({
  id: `m${seq}`,
  seq,
  role: "user",
  blocks: [{ kind: "text", text: `Riga ${seq}` }],
});
/** The answer to `threads/get` of a server that lists the lines written late since `since`. */
const newest = (snapshot: MobileSnapshot, ...late: number[]) =>
  vi.fn(async (input: { since?: number | null }) => ({
    ...{ ...snapshot, botId: "bot", cursor: 11 },
    ...((input.since ?? 10) < 11 && { placed: late.map(row) }),
  }));
const chat = (olderCursor: number | null, ...seqs: number[]): MobileSnapshot => ({
  threadId: "thread",
  botId: "bot",
  cursor: 10,
  olderCursor,
  run: null,
  messages: seqs.map(row),
});

/** The chat of the phone, with what it reads held back until the test lets it through. */
function open(snapshot: MobileSnapshot) {
  let history!: ReturnType<typeof useThreadSnapshot>;
  let paging!: ReturnType<typeof useThreadPaging>;
  let behavior!: { current: ThreadScrollBehavior };
  function Probe() {
    history = useThreadSnapshot();
    behavior = useRef(new ThreadScrollBehavior());
    paging = useThreadPaging({
      ...{ history, scroll: {} as ThreadListScroll, botId: "bot", visibleMessages: [] },
      ...{ anchor: 0, setError: vi.fn(), showLatest: vi.fn() },
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  act(() => history.commitSnap(snapshot));
  return {
    shown: () => history.snap?.messages.map(({ seq }) => seq),
    loadOlder: () => paging.loadOlderMessages(),
    jump: (messageId: string) =>
      applyThreadMessageJump(
        {
          ...{ ...history, scrollBehavior: behavior, setThreadScrollState: vi.fn() },
          ...{ activeBotId: { current: "bot" }, activeGroupId: { current: undefined } },
          setExpandedPeerMarkers: vi.fn(),
        } as never,
        { botId: "bot", messageId },
        new AbortController().signal,
      ),
    /** A call writes the line that began at `seq` only now. */
    lateLine: (seq: number) =>
      act(() => {
        const snap = history.snapRef.current!;
        const { id: messageId, role, blocks } = row(seq);
        const placeBefore = snap.messages.flatMap((other) => (other.seq! > seq ? [other.id] : []));
        const event = {
          ...{ type: "thread.message.created", threadId: "thread", seq: snap.cursor! + 1 },
          ...{ createdAt: new Date(0).toISOString(), botId: "bot" },
          payload: { messageId, role, blocks, seq, placeBefore },
        };
        history.commitSnap(reduceThreadSnapshot(snap as never, event as never));
      }),
    close: () => act(() => root.unmount()),
  };
}

describe("a line that a call writes late, on the phone", () => {
  beforeEach(() => void vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
  afterEach(() => void vi.unstubAllGlobals());

  it("is not lost when the page around it is already on its way", async () => {
    const page = deferred<ThreadHistory<MobileMessage>>();
    vi.mocked(rpc).mockReturnValueOnce(page.promise as never);
    const phone = open(chat(5, 5, 6, 7));
    let loading!: Promise<void>;
    act(() => {
      loading = phone.loadOlder();
    });
    phone.lateLine(2);
    expect(phone.shown()).toEqual([5, 6, 7]);
    await act(async () => {
      page.resolve(chat(null, 1, 3, 4));
      await loading;
    });
    expect(phone.shown()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    phone.close();
  });

  it("is not lost when a jump to an old message is already on its way", async () => {
    const page = deferred<ThreadHistory<MobileMessage>>();
    vi.mocked(rpc).mockImplementation((async (method: string) =>
      method === "threads/get" ? chat(5, 5, 6, 7) : page.promise) as never);
    const phone = open(chat(5, 5, 6, 7));
    let jumping!: Promise<void>;
    act(() => {
      jumping = phone.jump("m1");
    });
    phone.lateLine(2);
    await act(async () => {
      page.resolve(chat(null, 1, 3, 4));
      await jumping;
    });
    expect(phone.shown()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    phone.close();
  });

  it("is not lost with its event when a jump to an old message is on its way", async () => {
    const page = deferred<ThreadHistory<MobileMessage>>();
    const get = newest(chat(4, 4, 5, 6), 0);
    vi.mocked(rpc).mockImplementation((async (method: string, input: object) =>
      method === "threads/get" ? get(input) : page.promise) as never);
    const phone = open(chat(4, 4, 5, 6));
    let jumping!: Promise<void>;
    act(() => {
      jumping = phone.jump("m1");
    });
    await act(async () => {
      page.resolve(chat(null, 1, 2, 3));
      await jumping;
    });
    expect(get).toHaveBeenCalledWith(expect.objectContaining({ since: 10 }));
    expect(get).toHaveBeenCalledTimes(1);
    expect(phone.shown()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    phone.close();
  });
});
