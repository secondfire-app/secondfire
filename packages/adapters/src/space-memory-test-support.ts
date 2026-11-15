import type { AdapterContext } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";

export const MEMORY_URL = "http://127.0.0.1:18763/mcp";
export const MEMORY_CONFIG = { spaceId: "space-a", url: MEMORY_URL, slug: "memoria-koala" };
export function memoryContext(patch: Partial<AdapterContext> = {}): AdapterContext {
  return {
    operationId: "operation-a",
    traceId: "trace-a",
    runId: "run-a",
    spaceId: "space-a",
    userId: "user-a",
    botId: "bot-a",
    signal: new AbortController().signal,
    ...patch,
  };
}

export function memoryServer() {
  const messages: Array<{ method: string; params?: { name?: string } }> = [];
  const requests: string[] = [];
  const state = { failure: false, redirect: false, hang: false, calls: 0, initializations: 0 };
  const network = {
    resolveHostname: async () => [{ address: "127.0.0.1", family: 4 }],
    fetch: async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request.url);
      if (state.redirect)
        return new Response(null, {
          status: 307,
          headers: { location: "http://127.0.0.1:18764/other" },
        });
      if (state.failure) throw new Error(`Cannot reach ${MEMORY_URL}`);
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const message = await request.json();
      messages.push(message);
      if (state.hang && message.method === "tools/list")
        return new Promise<Response>((_, reject) => {
          if (request.signal.aborted) reject(request.signal.reason);
          request.signal.addEventListener("abort", () => reject(request.signal.reason), {
            once: true,
          });
        });
      let result: unknown;
      if (message.method === "initialize") {
        state.initializations++;
        result = {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "fake-memory", version: "1" },
        };
      } else if (message.method === "tools/list") {
        result = {
          tools: [
            {
              name: "search",
              description: "Search memory",
              inputSchema: { type: "object", properties: {} },
              annotations: { readOnlyHint: true },
            },
            {
              name: "write",
              description: "Write memory",
              inputSchema: { type: "object", properties: {} },
              annotations: { readOnlyHint: false },
            },
          ],
        };
      } else if (message.method === "tools/call") {
        state.calls++;
        result = { content: [{ type: "text", text: "invented memory" }] };
      } else return new Response(null, { status: 202 });
      return Response.json({ jsonrpc: "2.0", id: message.id, result });
    },
  };
  return { state, network, requests, messages };
}

export type PersonalMemoryServer = {
  id: string;
  userId: string;
  spaceId: string;
  slug: string;
  endpoint: string;
  enabled: boolean;
  allSpaces?: boolean;
  allBots?: boolean;
};
export function memoryPrisma(rows: PersonalMemoryServer[] = []) {
  return {
    mcpServer: {
      findMany: async ({
        where,
      }: {
        where: {
          userId?: string;
          enabled?: boolean;
          allBots?: boolean;
          OR?: Array<{ spaceId?: string }>;
        };
      }) =>
        rows.filter(
          (row) =>
            row.userId === where.userId &&
            (where.enabled === undefined || row.enabled === where.enabled) &&
            (row.spaceId === where.OR?.[0]?.spaceId || row.allSpaces) &&
            (where.allBots === undefined || row.allBots === where.allBots),
        ),
    },
    botMcpServer: { findMany: async () => [] },
  } as unknown as PrismaClient;
}
