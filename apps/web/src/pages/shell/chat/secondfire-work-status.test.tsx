// @vitest-environment jsdom

import type { ScratchpadItem } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { act, createRef } from "react";
import { expect, it, vi } from "vitest";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import { ChatColumn } from "./chat-column";
import { SecondfireWorkStatus } from "./secondfire-work-status";

const rpcMock = vi.hoisted(() => ({
  scratchpad: { list: vi.fn() },
  threads: { pins: vi.fn(), cart: vi.fn() },
  pages: { chatPins: vi.fn() },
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
          besideComputer={false}
          drawerOpen={false}
          covered={false}
          findOpen={false}
          findInputRef={createRef()}
          onCloseFind={() => {}}
          header={null}
          composer={<textarea />}
          workStatus={
            <SecondfireWorkStatus botId="bot-fixture" revision={revision} threadId={threadId} />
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
        notes: 'work-continuity: phase=in_progress thread="shared" spent=9 stop=item_cap',
      },
    ]);
    render("shared", "paused");
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(region?.textContent).toContain("Paused at limit: Invoice");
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
