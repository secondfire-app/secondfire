// @vitest-environment jsdom

import type { ScratchpadItem } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => ({
  scratchpad: { list: vi.fn() },
}));
vi.mock("../../../lib/query/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));

import { KoalaWorkStatus } from "./koala-work-status";

let queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => {
  queryClient.clear();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rpcMock.scratchpad.list.mockReset().mockResolvedValue([]);
});

function workItem(): ScratchpadItem {
  return {
    id: "work-1",
    botId: "bot-fixture",
    title: "Invoice",
    notes: "work-continuity: phase=in_progress\nbody",
    status: "open",
    createdAt: "",
    updatedAt: "",
  };
}

it("renders the open-work line instead of an empty string", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpcMock.scratchpad.list.mockResolvedValue([workItem()]);
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <KoalaWorkStatus botId="bot-fixture" revision="1" threadId="" />
        </QueryClientProvider>,
      ),
    );
    await act(flush);
    const line = container.querySelector('[data-testid="work-status"]');
    expect(line?.textContent).toContain("At work:");
    expect(line?.textContent).toContain("Invoice");
  } finally {
    await act(async () => root.unmount());
    container.remove();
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
  const root: Root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <KoalaWorkStatus botId="bot-fixture" revision="1" threadId="thread-1" />
        </QueryClientProvider>,
      ),
    );
    await act(flush);
    const line = container.querySelector('[data-testid="work-status"]');
    expect(line?.textContent).toContain("Paused at limit:");
    expect(line?.textContent).toContain("Invoice");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
