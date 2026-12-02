// @vitest-environment jsdom
import type { KoalaChatSummary } from "@rakazo/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { useKoalaChats } from "./koala-chats-data";
import { koalaScopeChatRpc } from "./koala-chats-rpc";

/**
 * Koala fork, barra dell'owner (22/11/2026): a chat shared with the person stays at the top of
 * the sidebar until they open it. Opening it marks it read on the server; the list of chats must
 * hear of it, or the row would stay until the next reload.
 */
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
});
const settle = async () => {
  for (let turn = 0; turn < 3; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

describe("reading a chat", () => {
  it("is told to the window once the server has marked the chat read", async () => {
    const heard: string[] = [];
    const listen = (event: Event) =>
      heard.push((event as CustomEvent<{ threadId: string }>).detail.threadId);
    window.addEventListener("koala-chats:read", listen);
    const markRead = vi.fn(async () => ({ unreadAfterSeq: null }));
    const get = vi.fn(async () => ({}));
    const rpc = koalaScopeChatRpc(
      { threads: { markRead, get } } as unknown as RpcClient,
      "shifu",
      "shared-chat",
    );
    await rpc.threads.get({ botId: "shifu" });
    expect(heard).toEqual([]);
    await rpc.threads.markRead({ botId: "shifu" });
    expect(markRead).toHaveBeenCalledWith({ botId: "shifu", threadId: "shared-chat" });
    expect(heard).toEqual(["shared-chat"]);
    // Another agent's chat read through the same client is not this chat.
    await rpc.threads.markRead({ botId: "other" });
    expect(heard).toEqual(["shared-chat"]);
    window.removeEventListener("koala-chats:read", listen);
  });

  it("makes the list of chats read again, so the unread mark of that chat goes", async () => {
    const chat = (unread: boolean): KoalaChatSummary => ({
      threadId: "shared-chat",
      botId: "shifu",
      ownerUserId: "U",
      ownerName: "Ugo Collega",
      title: "Prodotto: proposte e decisioni",
      kind: "personal",
      isLegacy: false,
      owned: false,
      shared: true,
      oversight: false,
      readOnly: false,
      unread,
      version: 1,
      updatedAt: "2026-11-22T02:20:00Z",
    });
    let unread = true;
    const list = vi.fn(async () => ({ chats: [chat(unread)], agents: [] }));
    const option = (key: string, queryFn: () => Promise<unknown>) => ({
      queryOptions: (options: object) => ({ queryKey: ["koalaChats", key], queryFn, ...options }),
    });
    const queries = {
      koalaChats: {
        key: () => ["koalaChats"],
        list: option("list", list),
        sharing: option("sharing", async () => null),
        guestNotices: option("guestNotices", async () => []),
        traces: option("traces", async () => null),
      },
    } as unknown as SpaceQueries;
    let seen: boolean | undefined;
    function Probe() {
      const state = useKoalaChats({
        rpc: {} as RpcClient,
        queries,
        enabled: true,
        onSelect: () => undefined,
        onExit: () => undefined,
        onRevoked: () => undefined,
      });
      seen = state.list.data?.chats[0]?.unread;
      return null;
    }
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await settle();
    expect(seen).toBe(true);
    // A chat that is not listed as unread costs no new read of the list.
    await act(async () => {
      window.dispatchEvent(new CustomEvent("koala-chats:read", { detail: { threadId: "other" } }));
    });
    await settle();
    expect(list).toHaveBeenCalledTimes(1);
    unread = false;
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("koala-chats:read", { detail: { threadId: "shared-chat" } }),
      );
    });
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(seen).toBe(false);
  });
});
