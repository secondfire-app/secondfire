// @vitest-environment jsdom

import type { ThreadSnapshot } from "@secondfire/contracts";
import { runThreadSubscription } from "@secondfire/core";
import { fetchFresh } from "@secondfire/core/query";
import { deferred } from "@secondfire/core/test-async";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { webLogoAvatarActivity } from "../../../lib/bots/logo-avatar-activity.js";
import { queryClient } from "../../../lib/query/query";
import { useThreadSync } from "./use-thread-sync";

vi.mock("@secondfire/core", async (original) => ({
  ...(await original<typeof import("@secondfire/core")>()),
  runThreadSubscription: vi.fn(async () => {}),
}));
vi.mock("../../../lib/query/query", async (original) => ({
  ...(await original<typeof import("../../../lib/query/query")>()),
  queryClient: {
    getQueryData: vi.fn(() => undefined),
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
  },
}));
vi.mock("@secondfire/core/query", () => ({ fetchFresh: vi.fn(async () => []) }));

const ref = <T,>(current: T) => ({ current });

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  "keeps the next chat's first frame when the last chat's head check answers late (group: %s)",
  async (inGroup) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const cachedChat = (id: string, threadId: string) =>
      ({
        ...(inGroup ? { groupId: id } : { botId: id }),
        threadId,
        cursor: 7,
        messages: [],
        olderCursor: null,
        run: null,
      }) as unknown as ThreadSnapshot;
    const first = cachedChat("chat-1", "thread-1");
    const second = cachedChat("chat-2", "thread-2");
    vi.mocked(queryClient.getQueryData).mockReturnValueOnce(first).mockReturnValueOnce(second);
    // The transport does not cancel the first chat's check when the person leaves it.
    const firstHead = deferred<{ threadId: string; cursor: number }>();
    const snapshotRef = ref<ThreadSnapshot | null>(null);
    let input = chatInput(inGroup, "chat-1", "thread-1", snapshotRef, firstHead.promise);
    function Probe() {
      useThreadSync(input);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    expect(snapshotRef.current).toBe(first);
    const leftChat = vi.mocked(runThreadSubscription).mock.calls[0]![0];
    const confirmation = leftChat.loadInitial();

    input = chatInput(inGroup, "chat-2", "thread-2", snapshotRef, new Promise(() => {}));
    await act(async () => root.render(createElement(Probe)));
    expect(snapshotRef.current).toBe(second);
    firstHead.resolve({ threadId: "thread-1", cursor: 7 });
    await act(async () => void (await confirmation));

    expect(snapshotRef.current).toBe(second);
    act(() => root.unmount());
  },
);

it.each([false, true])(
  "a late head check of a chat already left changes nothing in the chat opened after (group: %s)",
  async (inGroup) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const reconcile = vi.spyOn(webLogoAvatarActivity, "reconcile");
    const sideData = deferred<unknown[]>();
    vi.mocked(fetchFresh).mockImplementation(() => sideData.promise as never);
    const cachedChat = (id: string, threadId: string) =>
      ({
        ...(inGroup ? { groupId: id } : { botId: id, computer: { botId: id } }),
        threadId,
        cursor: 7,
        messages: [],
        olderCursor: null,
        run: null,
      }) as unknown as ThreadSnapshot;
    const first = cachedChat("chat-1", "thread-1");
    const second = cachedChat("chat-2", "thread-2");
    vi.mocked(queryClient.getQueryData).mockReturnValueOnce(first).mockReturnValueOnce(second);
    // The transport does not cancel the first chat's check when the person leaves it.
    const firstHead = deferred<{ threadId: string; cursor: number }>();
    const secondHead = deferred<{ threadId: string; cursor: number }>();
    const snapshotRef = ref<ThreadSnapshot | null>(null);
    let input = chatInput(inGroup, "chat-1", "thread-1", snapshotRef, firstHead.promise);
    // One page: both chats share the thread and computer state.
    const { thread, computerState } = input;
    function Probe() {
      useThreadSync(input);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    const leftChat = vi.mocked(runThreadSubscription).mock.calls[0]![0];
    const confirmation = leftChat.loadInitial();

    input = {
      ...chatInput(inGroup, "chat-2", "thread-2", snapshotRef, secondHead.promise),
      thread,
      computerState,
    };
    await act(async () => root.render(createElement(Probe)));
    const openChat = vi.mocked(runThreadSubscription).mock.calls[1]![0];
    const opened = openChat.loadInitial();
    secondHead.resolve({ threadId: "thread-2", cursor: 7 });
    await act(async () => void (await opened));
    firstHead.resolve({ threadId: "thread-1", cursor: 7 });
    await act(async () => void (await confirmation));
    await act(async () => sideData.resolve([]));

    // The open chat's confirmed copy of its own frame.
    expect(snapshotRef.current).toStrictEqual(second);
    expect(reconcile).not.toHaveBeenCalledWith(first);
    if (!inGroup) {
      expect(computerState.commitComputer).toHaveBeenCalledTimes(1);
      expect(computerState.commitComputer).toHaveBeenCalledWith(second.computer);
      expect(computerState.cacheComputerFor).not.toHaveBeenCalledWith("chat-1", expect.anything());
      // The open chat's routines and skills still land: the left chat did not invalidate them.
      expect(thread.setRoutinesBotId).toHaveBeenCalledWith("chat-2");
      expect(thread.setTaughtSkillsBotId).toHaveBeenCalledWith("chat-2");
    }
    act(() => root.unmount());
    reconcile.mockRestore();
    vi.mocked(fetchFresh).mockImplementation(async () => []);
  },
);

function chatInput(
  inGroup: boolean,
  id: string,
  threadId: string,
  snapshotRef: { current: ThreadSnapshot | null },
  head: Promise<{ threadId: string; cursor: number }>,
) {
  return {
    rpc: { threads: { get: () => new Promise(() => {}), head: () => head } },
    queries: {
      threads: { get: { queryKey: vi.fn(() => ["thread"]) } },
      routines: { list: { queryOptions: vi.fn() }, history: { key: vi.fn(() => ["history"]) } },
      skills: { list: { queryOptions: vi.fn() } },
    },
    thread: {
      snapshot: null,
      snapshotRef,
      commitSnapshot: (next: ThreadSnapshot | null) => {
        snapshotRef.current = next;
      },
      updateSnapshot: vi.fn(),
      setRoutines: vi.fn(),
      setRoutinesBotId: vi.fn(),
      setTaughtSkills: vi.fn(),
      setTaughtSkillsBotId: vi.fn(),
      bootstrappedThread: ref(null),
      expandedHistoryThread: ref(null),
      historyEpoch: ref(0),
      messageScroll: ref(null),
      pinnedAroundRef: ref(null),
      resetHistory: vi.fn(),
    },
    computerState: {
      computerRef: ref(null),
      commitComputer: vi.fn(),
      cacheComputerFor: vi.fn(),
      showCachedComputer: vi.fn(),
      computerOpenRef: ref(false),
      computerBotIdRef: ref(null),
      refreshComputerScreen: vi.fn(async () => {}),
      isOwnControlEvent: vi.fn(() => false),
      isOwnAnswer: vi.fn(() => false),
    },
    active: inGroup ? undefined : { id, name: "Bot", threadId, status: "idle" },
    activeGroup: inGroup ? { id, name: "Group", threadId } : undefined,
    inGroup,
    groupId: inGroup ? id : undefined,
    activeBotId: ref(inGroup ? undefined : id),
    activeGroupId: ref(inGroup ? id : undefined),
    botsRef: ref([]),
    searchParamsRef: ref(new URLSearchParams()),
    refreshBots: vi.fn(async () => {}),
    notifyBrowserForEvent: vi.fn(),
    markBotReadIfVisible: vi.fn(),
    markGroupReadOnReply: vi.fn(),
    meId: "user-1",
  } as unknown as Parameters<typeof useThreadSync>[0];
}
