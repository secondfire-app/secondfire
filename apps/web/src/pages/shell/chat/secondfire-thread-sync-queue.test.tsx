// @vitest-environment jsdom

import type { ThreadSnapshot } from "@secondfire/contracts";
import { runThreadSubscription } from "@secondfire/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CHAT_QUEUE_QUERY } from "../../../lib/composer/secondfire-chat-queue";
import { queryClient } from "../../../lib/query/query";
import { useThreadSync } from "./use-thread-sync";

vi.mock("@secondfire/core", async (original) => ({
  ...(await original<typeof import("@secondfire/core")>()),
  runThreadSubscription: vi.fn(async () => {}),
}));
vi.mock("../../../lib/query/query", () => ({
  queryClient: {
    getQueryData: vi.fn(() => undefined),
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
  },
}));
vi.mock("@secondfire/core/query", () => ({ fetchFresh: vi.fn(async () => []) }));

const ref = <T,>(current: T) => ({ current });

/** The Shell's inputs for one open chat, as use-thread-sync.test.tsx builds them. */
function syncInput(inGroup: boolean, snapshot: ThreadSnapshot) {
  return {
    rpc: { threads: { get: vi.fn(async () => snapshot) } },
    queries: {
      threads: { get: { queryKey: vi.fn(() => ["thread"]) } },
      routines: { list: { queryOptions: vi.fn() }, history: { key: vi.fn(() => ["history"]) } },
      skills: { list: { queryOptions: vi.fn() } },
    },
    thread: {
      snapshot: null,
      snapshotRef: ref(null),
      commitSnapshot: vi.fn(),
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
    active: inGroup
      ? undefined
      : { id: "bot-1", name: "Bot", status: "idle", threadStatus: "idle" },
    activeGroup: inGroup ? { id: "group-1", name: "Group" } : undefined,
    inGroup,
    groupId: inGroup ? "group-1" : undefined,
    activeBotId: ref(inGroup ? undefined : "bot-1"),
    activeGroupId: ref(inGroup ? "group-1" : undefined),
    botsRef: ref([]),
    searchParamsRef: ref(new URLSearchParams()),
    refreshBots: vi.fn(async () => {}),
    notifyBrowserForEvent: vi.fn(),
    markBotReadIfVisible: vi.fn(),
    markGroupReadOnReply: vi.fn(),
    meId: "user-1",
  } as unknown as Parameters<typeof useThreadSync>[0];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  "re-reads the chat's queue when the chat is cleared, in a group: %s",
  async (inGroup) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const snapshot = {
      threadId: "thread-1",
      ...(inGroup ? { groupId: "group-1" } : { botId: "bot-1" }),
      cursor: 1,
      messages: [],
      run: null,
    } as unknown as ThreadSnapshot;
    const input = syncInput(inGroup, snapshot);
    function Probe() {
      useThreadSync(input);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    const subscription = vi.mocked(runThreadSubscription).mock.calls[0]![0];
    vi.mocked(queryClient.invalidateQueries).mockClear();
    await act(async () => {
      subscription.onEvent(
        {
          id: "event-2",
          type: "thread.cleared",
          threadId: snapshot.threadId,
          spaceId: "space-1",
          botId: "bot-1",
          seq: 2,
          createdAt: "2026-01-01T00:00:00.000Z",
          payload: {},
        },
        snapshot,
      );
    });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: [CHAT_QUEUE_QUERY] });
    act(() => root.unmount());
  },
);
