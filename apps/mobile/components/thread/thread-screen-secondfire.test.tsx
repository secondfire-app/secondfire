// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useSecondfireThreadScreen, useSecondfireWorkStatus } from "./use-secondfire-thread-screen";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  refetch: vi.fn(),
  spaceChanges: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("../../lib/api/api", () => ({
  captureApiRequestContext: async () => ({ apiBase: "https://example.test", headers: {} }),
  fetchMobileJson: mocks.fetch,
}));
vi.mock("../../lib/api/roster-signals", () => ({ useSpaceChanges: mocks.spaceChanges }));
vi.mock("../../lib/query/query", () => ({ rpcQuery: () => ({ queryKey: ["me", "space-a"] }) }));
vi.mock("../../lib/query/screen-query", () => ({ useScreenQuery: mocks.read }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("reads work only for members in direct chats, including when access or the bot changes", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  const host = document.createElement("div");
  const root = createRoot(host);
  mocks.read.mockReturnValue({
    data: [
      {
        title: "Invoice",
        status: "parked",
        notes: 'work-continuity: phase=waiting_bot peer="Accounting" thread="shared"',
      },
    ],
    refetch: mocks.refetch,
  });
  const member = { canCreateSkills: true };
  const guest = { canCreateSkills: false };
  function Screen({
    botId,
    thread = "shared",
    me,
  }: {
    botId?: string;
    thread?: string;
    me?: typeof member;
  }) {
    return useSecondfireWorkStatus(botId, thread, "1:done", me);
  }
  try {
    act(() => root.render(<Screen botId="bot-a" />));
    expect(mocks.read.mock.lastCall?.[1].enabled).toBe(false);
    expect(host.textContent).toBe("");
    act(() => root.render(<Screen botId="bot-a" me={guest} />));
    expect(mocks.read.mock.lastCall?.[1].enabled).toBe(false);
    expect(mocks.spaceChanges).toHaveBeenLastCalledWith("scratchpad", mocks.refetch, false);
    expect(mocks.refetch).not.toHaveBeenCalled();
    expect(host.textContent).toBe("");
    act(() => root.render(<Screen botId="bot-a" me={member} />));
    expect(mocks.read.mock.lastCall?.[1].enabled).toBe(true);
    expect(mocks.spaceChanges).toHaveBeenLastCalledWith("scratchpad", mocks.refetch, true);
    expect(host.textContent).toContain("Accounting");
    act(() => root.render(<Screen botId="bot-a" thread="private" me={member} />));
    expect(host.textContent).toBe("");
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    act(() => root.render(<Screen botId="bot-b" me={member} />));
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    act(() => root.render(<Screen botId="bot-b" me={guest} />));
    expect(mocks.read.mock.lastCall?.[1].enabled).toBe(false);
    expect(host.textContent).toBe("");
    act(() => root.render(<Screen me={member} />));
    expect(host.textContent).toBe("");
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
  }
});

it("keeps the review notice and voice controls scoped to the chat on screen", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.read.mockReturnValue({ data: true, refetch: mocks.refetch });
  mocks.fetch.mockResolvedValue({ response: { ok: true }, body: { reviewEnabled: true } });
  const host = document.createElement("div");
  const root = createRoot(host);
  const navLinks = [{ id: "koala-officina" }];
  const render = (options: Parameters<typeof useSecondfireThreadScreen>[0]) => {
    function Screen() {
      const { showReview, voice } = useSecondfireThreadScreen(options);
      return (
        <>
          {showReview && <span>Johnny review</span>}
          <div data-thread={voice.threadId} data-group={voice.groupId}>
            Existing notice
          </div>
        </>
      );
    }
    act(() => root.render(<Screen />));
  };
  try {
    render({ focused: true, navLinks, shownThreadId: "pinned-chat" });
    expect(host.querySelector("[data-thread]")?.getAttribute("data-thread")).toBe("pinned-chat");
    expect(host.textContent).toBe("Existing notice");
    expect(mocks.spaceChanges).toHaveBeenLastCalledWith("johnny", mocks.refetch, false);

    render({ focused: true, navLinks, threadId: "group-chat", groupId: "group-a" });
    expect(host.querySelector("[data-group]")?.getAttribute("data-thread")).toBe("group-chat");
    expect(host.textContent).toMatch(/Johnny.+Existing notice/);
    expect(mocks.spaceChanges).toHaveBeenLastCalledWith("johnny", mocks.refetch, true);
    const [read] = mocks.read.mock.lastCall!;
    expect(read.queryKey).toEqual(["me", "space-a", "johnny/status", "group-chat"]);
    const signal = new AbortController().signal;
    await expect(read.queryFn({ signal })).resolves.toBe(true);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://example.test/api/koala-pilot/johnny/status",
      expect.objectContaining({
        body: JSON.stringify({ kind: "native", id: "group-chat" }),
        signal,
      }),
      {},
      "https://example.test",
    );

    render({ focused: false, navLinks, threadId: "group-chat" });
    expect(host.textContent).toBe("Existing notice");
    render({ focused: true, navLinks: [], threadId: "group-chat" });
    expect(host.textContent).toBe("Existing notice");
  } finally {
    act(() => root.unmount());
  }
});
