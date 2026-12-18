// @vitest-environment jsdom

import type { ScratchpadItem } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
import { act, createRef } from "react";
import { expect, it, vi } from "vitest";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import { ChatColumn } from "./chat-column";
import { KoalaWorkStatus } from "./koala-work-status";

const rpcMock = vi.hoisted(() => ({
  scratchpad: { list: vi.fn() },
  threads: { pins: vi.fn(), cart: vi.fn() },
}));
vi.mock("../../../lib/query/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));

function workItem(): ScratchpadItem {
  return {
    id: "work-1",
    botId: "bot-fixture",
    title: "Invoice",
    notes: 'work-continuity: phase=in_progress thread="shared"\nbody',
    status: "open",
    createdAt: "",
    updatedAt: "",
  };
}

it("keeps a live region after the composer while work loads, changes and clears", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const pending = deferred<ScratchpadItem[]>();
  rpcMock.scratchpad.list.mockReturnValue(pending.promise);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createQueryRoot(container);
  const render = (threadId: string, revision: string) =>
    act(() =>
      root.render(
        <ChatColumn
          drawerOpen={false}
          covered={false}
          findOpen={false}
          findInputRef={createRef()}
          onCloseFind={() => {}}
          header={null}
          composer={<textarea />}
          workStatus={
            <KoalaWorkStatus botId="bot-fixture" revision={revision} threadId={threadId} />
          }
        >
          <div data-testid="transcript" />
        </ChatColumn>,
      ),
    );
  try {
    render("shared", "1");
    const region = container.querySelector('main > textarea + [role="status"]');
    expect(region?.textContent).toBe("");
    pending.resolve([workItem()]);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(region?.textContent).toContain("Invoice");
    rpcMock.scratchpad.list.mockResolvedValue([
      {
        ...workItem(),
        notes: 'work-continuity: phase=waiting_bot peer="Accounting" thread="shared"',
      },
    ]);
    render("shared", "2");
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(region?.textContent).toContain("Accounting");
    render("private", "2");
    expect(region?.textContent).toBe("");
    expect(region?.isConnected).toBe(true);
  } finally {
    act(() => root.unmount());
    root.queryClient.clear();
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("renders paused-at-limit copy when a continuation cap stopped open work", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpcMock.scratchpad.list.mockResolvedValue([
    {
      ...workItem(),
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9 stop=item_cap\nbody',
    },
  ]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createQueryRoot(container);
  try {
    await act(async () =>
      root.render(<KoalaWorkStatus botId="bot-fixture" revision="1" threadId="thread-1" />),
    );
    await act(flush);
    const line = container.querySelector('[data-testid="work-status"]');
    expect(line?.textContent).toContain("Paused at limit:");
    expect(line?.textContent).toContain("Invoice");
  } finally {
    act(() => root.unmount());
    root.queryClient.clear();
    container.remove();
    vi.unstubAllGlobals();
  }
});
