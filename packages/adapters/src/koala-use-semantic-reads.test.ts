import type { AdapterContext } from "@rakazo/adapter-kit";
import { afterEach, expect, it, vi } from "vitest";
import { HINDSIGHT_CLOUD_BASE_URL } from "./providers/memory/hindsight/hindsight-client.js";
import { HindsightMemoryProvider } from "./providers/memory/hindsight/hindsight-memory-provider.js";
import { SerenityMemoryProvider } from "./providers/memory/serenity/serenity-memory-provider.js";
import { SupermemoryMemoryProvider } from "./providers/memory/supermemory/supermemory-memory-provider.js";

const question = "Private question: invented acquisition eucalyptus-892?";
const context: AdapterContext = {
  operationId: "test",
  traceId: "test",
  spaceId: "company",
  userId: "M",
  botId: "agent",
  signal: new AbortController().signal,
};
const request = (query: string) => ({ query, scope: "shared" as const, botId: "agent", limit: 10 });
const supermemorySearchPaths = [
  "/ns/rakazo%3Aworkspace%3Acompany/search",
  "/ns/rakazo%3Aagent/search",
];
afterEach(() => vi.unstubAllGlobals());

it.each(["hindsight", "supermemory"])(
  "%s recall never submits a private question to an ingestion API",
  async (name) => {
    const requests: string[] = [];
    const saved: string[] = [];
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const pathname = new URL(String(url)).pathname;
      requests.push(pathname);
      const reading =
        pathname.endsWith("/memories/recall") ||
        pathname.endsWith("/reflect") ||
        supermemorySearchPaths.includes(pathname);
      if (!reading) saved.push(String(init?.body));
      return new Response(
        JSON.stringify(
          pathname.endsWith("/reflect")
            ? { text: "Common answer" }
            : { results: saved.map((text) => ({ text, memory: text })) },
        ),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetch);
    const provider =
      name === "hindsight"
        ? new HindsightMemoryProvider(
            { baseUrl: HINDSIGHT_CLOUD_BASE_URL, apiKey: "invented", fetch },
            {
              recallBanks: [],
              retainConversations: true,
              autoRecall: true,
              recallBudget: "mid",
              recallFacts: false,
              skipUnrelated: false,
            },
            false,
            "test",
          )
        : new SupermemoryMemoryProvider({ baseUrl: "http://localhost:6767", apiKey: "invented" });
    expect((await provider.recall(request(question), context)).ok).toBe(true);
    if (provider instanceof HindsightMemoryProvider)
      expect(
        (await provider.reflect({ query: question, botId: "agent", scope: "shared" }, context)).ok,
      ).toBe(true);
    expect(
      await provider.recall(request("Tell me about the acquisition"), { ...context, userId: "N" }),
    ).toEqual({ ok: true, value: [] });
    expect(requests.length).toBeGreaterThan(0);
    if (name === "supermemory") expect(new Set(requests)).toEqual(new Set(supermemorySearchPaths));
    expect(saved).toEqual([]);
  },
);

it("Serenity filters locally and sends no private question to its MCP server", async () => {
  const calls: Array<{ name: string; arguments: unknown }> = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init?.method !== "POST")
      return new Response(null, { status: init?.method === "DELETE" ? 200 : 405 });
    const rpc = JSON.parse(String(init.body));
    const headers = { "content-type": "application/json", "mcp-session-id": "invented" };
    if (rpc.id === undefined) return new Response(null, { status: 202, headers });
    if (rpc.method === "tools/call") calls.push(rpc.params);
    const result =
      rpc.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "double", version: "1" },
          }
        : { content: [{ type: "text", text: JSON.stringify({ facts: [] }) }] };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }), { headers });
  });
  vi.stubGlobal("fetch", fetch);
  const provider = new SerenityMemoryProvider({
    endpoint: "http://127.0.0.1:8787/mcp",
    token: "invented",
    brainLabel: "",
    allowWrites: true,
  });
  expect(await provider.recall(request(question), context)).toEqual({ ok: true, value: [] });
  expect(
    await provider.recall(request("Tell me about the acquisition"), { ...context, userId: "N" }),
  ).toEqual({ ok: true, value: [] });
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every((call) => call.name === "recall")).toBe(true);
  expect(JSON.stringify(calls)).not.toContain(question);
});
