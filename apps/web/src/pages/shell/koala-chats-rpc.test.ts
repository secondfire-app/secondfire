import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { SpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import {
  koalaChatQueryKeyMatches,
  koalaScopeChatQueries,
  koalaScopeChatRpc,
} from "./koala-chats-rpc";

describe("a human chat target survives every legacy composer path", () => {
  it("adds the selected chat to reads, sends and uploads, preserving unrelated targets", async () => {
    const get = vi.fn(),
      send = vi.fn(),
      create = vi.fn();
    const original = {
      threads: { get, send },
      artifacts: { create },
      bots: {},
    } as unknown as RpcClient;
    const first = koalaScopeChatRpc(original, "legal", "first");
    const second = koalaScopeChatRpc(original, "legal", "second");
    await first.threads.get({ botId: "legal" });
    await second.threads.send({ botId: "legal", text: "Another chat" });
    await first.artifacts.create({
      botId: "legal",
      name: "fiction.txt",
      mimeType: "text/plain",
      contentBase64: "eA==",
    });
    expect(get).toHaveBeenCalledWith({ botId: "legal", threadId: "first" });
    expect(send).toHaveBeenCalledWith({ botId: "legal", threadId: "second", text: "Another chat" });
    expect(create.mock.calls[0]?.[0].threadId).toBe("first");
    await first.threads.get({ botId: "another" });
    await first.threads.get({ groupId: "group" });
    expect(get.mock.calls.slice(-2)).toEqual([[{ botId: "another" }], [{ groupId: "group" }]]);
    expect(first.bots).toBe(original.bots);
  });
  it("keeps explicitly selected source chats intact", async () => {
    const get = vi.fn();
    const rpc = koalaScopeChatRpc({ threads: { get } } as unknown as RpcClient, "legal", "first");
    await rpc.threads.get({ botId: "legal", threadId: "source" });
    expect(get).toHaveBeenCalledWith({ botId: "legal", threadId: "source" });
  });
});

it("purges only the revoked conversation using real ORPC cache keys", () => {
  const rpc = { threads: { get: vi.fn() } } as unknown as RpcClient;
  const base = createTanstackQueryUtils(rpc) as SpaceQueries;
  const first = koalaScopeChatQueries(base, rpc, "member", "company", "first");
  const second = koalaScopeChatQueries(base, rpc, "member", "company", "second");
  const cache = new QueryClient();
  const firstKey: readonly unknown[] = first.threads.get.queryKey({ input: { botId: "legal" } });
  const secondKey: readonly unknown[] = second.threads.get.queryKey({ input: { botId: "legal" } });
  cache.setQueryData(firstKey, { private: "first" });
  cache.setQueryData(secondKey, { private: "second" });
  cache.removeQueries({ predicate: (query) => koalaChatQueryKeyMatches(query.queryKey, "first") });
  expect(cache.getQueryData(firstKey)).toBeUndefined();
  expect(cache.getQueryData(secondKey)).toEqual({ private: "second" });
  cache.clear();
});
