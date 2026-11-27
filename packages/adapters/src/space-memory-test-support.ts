import type { AdapterContext } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";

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
  const state = {
    failure: false,
    redirect: false,
    hang: false,
    calls: 0,
    initializations: 0,
    toolError: false,
    searchDescription: "Search memory",
    rpcError: false,
  };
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
              description: state.searchDescription,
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
        if (state.rpcError)
          return Response.json({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32602, message: "Invalid invented arguments" },
          });
        result = {
          content: [{ type: "text", text: "invented memory" }],
          ...(state.toolError ? { isError: true } : {}),
        };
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
  availableIn?: Array<{ spaceId: string }>;
  allBots?: boolean;
  assignments?: Array<{ botId: string; spaceId: string; userId: string }>;
};
type ServerFilter = {
  organization?: unknown;
  userId?: string;
  spaceId?: string;
  enabled?: boolean;
  allBots?: boolean;
  allSpaces?: boolean;
  availableIn?: { some: { spaceId: string } };
  OR?: ServerFilter[];
  AND?: ServerFilter[];
  assignments?: {
    some?: { botId: string; spaceId?: string; userId?: string };
    none?: { botId: string };
  };
};
function matchesServer(row: PersonalMemoryServer, where: ServerFilter): boolean {
  const assignment = (target: { botId: string; spaceId?: string; userId?: string }) =>
    (row.assignments ?? []).some(
      (a) =>
        a.botId === target.botId &&
        (!target.spaceId || a.spaceId === target.spaceId) &&
        (!target.userId || a.userId === target.userId),
    );
  return (
    // This fixture contains personal servers only, never organization-owned servers.
    !where.organization &&
    (!where.availableIn ||
      (row.availableIn ?? []).some((s) => s.spaceId === where.availableIn!.some.spaceId)) &&
    (where.userId === undefined || row.userId === where.userId) &&
    (where.spaceId === undefined || row.spaceId === where.spaceId) &&
    (where.enabled === undefined || row.enabled === where.enabled) &&
    (where.allBots === undefined || !!row.allBots === where.allBots) &&
    (where.allSpaces === undefined || !!row.allSpaces === where.allSpaces) &&
    (!where.OR || where.OR.some((filter) => matchesServer(row, filter))) &&
    (!where.AND || where.AND.every((filter) => matchesServer(row, filter))) &&
    (!where.assignments?.some || assignment(where.assignments.some)) &&
    (!where.assignments?.none || !assignment(where.assignments.none))
  );
}
export function memoryPrisma(rows: PersonalMemoryServer[] = []) {
  return withKoalaFullAccessFixture({
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ allowed: true, denied: [] }],
    mcpServer: {
      findMany: async ({ where }: { where: ServerFilter }) =>
        rows.filter((row) => matchesServer(row, where)),
    },
    botMcpServer: {
      findMany: async ({
        where,
      }: {
        where: { botId: string; spaceId: string; userId: string; server: ServerFilter };
      }) =>
        rows
          .filter((row) => matchesServer(row, where.server))
          .flatMap((server) =>
            (server.assignments ?? [])
              .filter(
                (a) =>
                  a.botId === where.botId &&
                  a.spaceId === where.spaceId &&
                  a.userId === where.userId,
              )
              .map((assignment) => ({
                ...assignment,
                serverId: server.id,
                server,
                allowedTools: [],
              })),
          ),
    },
  } as unknown as PrismaClient);
}
