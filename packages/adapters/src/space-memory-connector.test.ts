import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type { ConnectorEvent, ConnectorTool } from "@rakazo/adapter-kit";
import { createLogger, createTestSink, getLogger, installLogger } from "@rakazo/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectorRegistry } from "./integrations/connector-registry.js";
import { McpConnector } from "./mcp/mcp-connector.js";
import { McpSession, secureFetch } from "./mcp/mcp-transport.js";
import { SpaceMemoryConnector } from "./space-memory-connector.js";
import type { PersonalMemoryServer } from "./space-memory-test-support.js";
import {
  MEMORY_CONFIG,
  MEMORY_URL,
  memoryContext,
  memoryPrisma,
  memoryServer,
} from "./space-memory-test-support.js";

const opened: SpaceMemoryConnector[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((provider) => provider.close()));
});
function setup(rows: PersonalMemoryServer[] = []) {
  const fake = memoryServer();
  const prisma = memoryPrisma(rows);
  const provider = new SpaceMemoryConnector(MEMORY_CONFIG, prisma, {
    network: fake.network,
    discoveryTimeoutMs: 40,
  });
  opened.push(provider);
  return { ...fake, provider, prisma };
}
async function execute(
  provider: SpaceMemoryConnector,
  tool: ConnectorTool,
  context = memoryContext(),
) {
  const events: ConnectorEvent[] = [];
  for await (const event of provider.execute(
    { tool: tool.name, route: tool.route, args: {}, executionId: "call-a" },
    context,
  ))
    events.push(event);
  return events;
}
const personal = {
  id: "personal",
  userId: "user-a",
  spaceId: "space-a",
  slug: "personal",
  endpoint: MEMORY_URL,
  enabled: true,
  allBots: true,
};

describe("space memory connector", () => {
  it("connects to a local fake HTTP MCP server through the real guarded transport", async () => {
    const fake = memoryServer();
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const result = await fake.network.fetch(MEMORY_URL, {
        method: request.method,
        headers: { "content-type": "application/json" },
        body: request.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(await result.text());
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const provider = new SpaceMemoryConnector(
      { ...MEMORY_CONFIG, url: `http://127.0.0.1:${port}/mcp` },
      memoryPrisma(),
    );
    try {
      const tools = await provider.discoverTools(memoryContext());
      expect(tools.map((tool) => tool.name)).toEqual([
        "mcp__memoria-koala__search",
        "mcp__memoria-koala__write",
      ]);
      expect(await execute(provider, tools[0]!)).toMatchObject([{ type: "result" }]);
      expect(fake.state.calls).toBe(1);
    } finally {
      await provider.close();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
  it("offers and executes memory to different users and agents without personal rows", async () => {
    const { provider, state } = setup();
    for (const userId of ["owner", "new-member"])
      for (const botId of ["agent-a", "agent-b"]) {
        const context = memoryContext({ userId, botId });
        const tools = await provider.discoverTools(context);
        expect(tools.map((tool) => tool.name)).toEqual([
          "mcp__memoria-koala__search",
          "mcp__memoria-koala__write",
        ]);
        expect(await execute(provider, tools[0]!, context)).toMatchObject([
          { type: "result", data: { content: [{ text: "invented memory" }] } },
        ]);
      }
    expect(state.calls).toBe(4);
  });
  it("reuses the session within a run and releases it when the run ends", async () => {
    const { provider, state } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    await provider.discoverTools(memoryContext());
    await execute(provider, tool!);
    expect(state.initializations).toBe(1);
    provider.endRun("run-a");
    await provider.discoverTools(memoryContext({ runId: "run-b" }));
    expect(state.initializations).toBe(2);
  });
  it("never reaches the server for another space, including a forged execution route", async () => {
    const { provider, requests } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    const before = requests.length;
    const other = memoryContext({ spaceId: "space-b" });
    expect(await provider.discoverTools(other)).toEqual([]);
    expect(
      await provider.resolveCall({ tool: tool!.name, args: {}, executionId: "x" }, other),
    ).toBeUndefined();
    expect(await execute(provider, tool!, other)).toMatchObject([{ type: "error" }]);
    expect(requests.length).toBe(before);
  });
  it.each([
    { ...personal, endpoint: "http://127.0.0.1:18763/a/../mcp" },
    { ...personal, endpoint: "https://different.example/mcp", slug: "memoria-koala" },
  ])("prefers an enabled personal server by normalized URL or slug (%#)", async (row) => {
    const { provider, requests } = setup([row]);
    expect(await provider.discoverTools(memoryContext())).toEqual([]);
    expect(requests).toEqual([]);
  });
  it.each([
    { ...personal, enabled: false },
    { ...personal, userId: "someone-else" },
    { ...personal, spaceId: "other" },
  ])("ignores personal servers not enabled for this caller and space (%#)", async (row) => {
    const { provider } = setup([row]);
    expect(await provider.discoverTools(memoryContext())).toHaveLength(2);
  });
  it("rechecks personal precedence before execution", async () => {
    const rows: PersonalMemoryServer[] = [];
    const { provider, state } = setup(rows);
    const [tool] = await provider.discoverTools(memoryContext());
    rows.push(personal);
    expect(await execute(provider, tool!)).toMatchObject([{ type: "error" }]);
    expect(state.calls).toBe(0);
  });
  it("does not duplicate personal MCP names in the real registry", async () => {
    const row = {
      ...personal,
      slug: "memoria-koala",
      transport: "streamable_http",
      revision: 1,
      secretId: null,
      allBots: true,
    };
    const { provider, prisma, network } = setup([row]);
    const own = new McpConnector(prisma, {} as never, { network, allowPrivateEndpoint: true });
    try {
      const tools = await new ConnectorRegistry([own, provider]).discoverTools(memoryContext());
      expect(tools.map((tool) => tool.name)).toEqual([
        "mcp__memoria-koala__search",
        "mcp__memoria-koala__write",
      ]);
      expect(tools.every((tool) => tool.route?.connectorId === "mcp")).toBe(true);
    } finally {
      await own.close();
    }
  });
  it("offers an unavailable stand-in during discovery backoff without URL disclosure", async () => {
    const sink = createTestSink();
    const previous = getLogger();
    installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
    const { provider, state } = setup();
    state.failure = true;
    try {
      const registry = new ConnectorRegistry([provider]);
      const first = await registry.discoverTools(memoryContext());
      expect(first.map((tool) => tool.name)).toEqual(["mcp__memoria-koala__unavailable"]);
      const initialized = state.initializations;
      const second = await registry.discoverTools(memoryContext());
      expect(second).toEqual(first);
      expect(state.initializations).toBe(initialized);
      expect(await execute(provider, second[0]!)).toMatchObject([{ type: "error" }]);
      expect(JSON.stringify(second)).not.toContain(MEMORY_URL);
      const health = await provider.health("space-a");
      expect(health).toMatchObject({ status: "error", toolCount: null, message: null });
      expect(JSON.stringify(health)).not.toContain(MEMORY_URL);
      expect(sink.events.some((entry) => entry.level === "warn")).toBe(true);
    } finally {
      installLogger(previous);
    }
  });
  it("redacts execution failures", async () => {
    const { provider, state } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    state.failure = true;
    const result = await execute(provider, tool!);
    expect(result).toMatchObject([{ type: "error" }]);
    expect(JSON.stringify(result)).not.toContain(MEMORY_URL);
  });
  it("opens a fresh session after a transport failure", async () => {
    const { provider, state } = setup();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const [tool] = await provider.discoverTools(memoryContext());
      state.failure = true;
      await execute(provider, tool!);
      state.failure = false;
      vi.setSystemTime(Date.now() + 31_000);
      expect(await provider.discoverTools(memoryContext())).toHaveLength(2);
      expect(state.initializations).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it("refuses stale configuration and forged tool routes", async () => {
    const { provider, state } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    for (const route of [
      { ...tool!.route!, resourceRevision: "old" },
      { ...tool!.route!, toolName: "hidden_tool" },
    ]) {
      expect(await execute(provider, { ...tool!, route })).toMatchObject([{ type: "error" }]);
    }
    expect(state.calls).toBe(0);
  });
  it("bounds a hanging discovery", async () => {
    const { provider, state } = setup();
    state.hang = true;
    const before = Date.now();
    expect((await provider.discoverTools(memoryContext()))[0]?.name).toBe(
      "mcp__memoria-koala__unavailable",
    );
    expect(Date.now() - before).toBeLessThan(2000);
  });
  it("does not follow a redirect", async () => {
    const { provider, state, requests } = setup();
    state.redirect = true;
    expect((await provider.discoverTools(memoryContext()))[0]?.name).toBe(
      "mcp__memoria-koala__unavailable",
    );
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((url) => url === MEMORY_URL)).toBe(true);
  });
  it("retains the private-endpoint restriction for personal MCP servers", async () => {
    const { network, requests } = memoryServer();
    const session = new McpSession();
    try {
      await expect(session.connectRemote({ url: MEMORY_URL, network })).rejects.toThrow("HTTPS");
    } finally {
      await session.close();
    }
    expect(requests).toEqual([]);
  });
  it("limits the installation exception to the exact endpoint and rejects DNS metadata", async () => {
    const fake = memoryServer();
    const guarded = secureFetch(
      new URL(MEMORY_URL),
      { allowPrivateEndpoint: true, allowedUrls: [MEMORY_URL] },
      {},
      fake.network,
    );
    try {
      for (const url of [
        "http://127.0.0.1:18764/mcp",
        "http://127.0.0.1:18763/other",
        "http://169.254.169.254/latest",
      ]) {
        await expect(guarded(url)).rejects.toThrow();
      }
      expect(fake.requests).toEqual([]);
    } finally {
      await guarded.close();
    }
    const session = new McpSession();
    try {
      await expect(
        session.connectRemote({
          url: "http://memory.example.test/mcp",
          urlPolicy: { allowPrivateEndpoint: true },
          network: {
            ...fake.network,
            resolveHostname: async () => [{ address: "169.254.169.254", family: 4 }],
          },
        }),
      ).rejects.toThrow();
      expect(fake.requests).toEqual([]);
    } finally {
      await session.close();
    }
  });
});

describe("space memory review regressions", () => {
  it("keeps direct routes direct and resolves only unrouted names", async () => {
    const { provider } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    const call = { tool: tool!.name, route: tool!.route, args: {}, executionId: "direct" };
    expect(await provider.resolveCall(call, memoryContext())).toBeUndefined();
    expect(
      await provider.resolveCall({ ...call, route: undefined }, memoryContext()),
    ).toMatchObject({ tool });
  });
  it("lists once when executing an approved route on a reconstructed session", async () => {
    const { provider, state, messages } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    await provider.close();
    const before = messages.filter((m) => m.method === "tools/list").length;
    expect(await execute(provider, tool!)).toMatchObject([{ type: "result" }]);
    expect(await execute(provider, tool!)).toMatchObject([{ type: "result" }]);
    expect(messages.filter((m) => m.method === "tools/list")).toHaveLength(before + 1);
    expect(state.calls).toBe(2);
  });
  it.each(["url", "slug"])(
    "ignores a personal %s duplicate assigned only to agent A",
    async (kind) => {
      const row = {
        ...personal,
        allBots: false,
        assignments: [{ botId: "bot-a", userId: "user-a", spaceId: "space-a" }],
        ...(kind === "slug"
          ? { slug: "memoria-koala", endpoint: "https://different.example/mcp" }
          : {}),
      };
      const { provider } = setup([row]);
      expect(await provider.discoverTools(memoryContext({ botId: "bot-a" }))).toEqual([]);
      expect(await provider.discoverTools(memoryContext({ botId: "bot-b" }))).toHaveLength(2);
    },
  );
  it.each(["http://localhost:18763/mcp/", "http://127.0.0.1:18763/mcp/"])(
    "deduplicates equivalent local endpoint %s",
    async (endpoint) => {
      const { provider, requests } = setup([{ ...personal, endpoint }]);
      expect(await provider.discoverTools(memoryContext())).toEqual([]);
      expect(requests).toEqual([]);
    },
  );
  it.each(["rpcError", "toolError"] as const)(
    "keeps memory available after a single %s",
    async (kind) => {
      const { provider, state } = setup();
      const [tool] = await provider.discoverTools(memoryContext());
      state[kind] = true;
      const result = await execute(provider, tool!);
      if (kind === "rpcError")
        expect(result).toMatchObject([
          { type: "error", message: expect.stringContaining("Invalid invented arguments") },
        ]);
      state[kind] = false;
      const tools = await provider.discoverTools(memoryContext());
      expect(tools).toHaveLength(2);
      expect(await execute(provider, tools[0]!)).toMatchObject([{ type: "result" }]);
      expect(state.initializations).toBe(1);
    },
  );
  it("caps the settings probe at three seconds", async () => {
    const fake = memoryServer();
    fake.state.hang = true;
    const provider = new SpaceMemoryConnector(MEMORY_CONFIG, memoryPrisma(), {
      network: fake.network,
    });
    opened.push(provider);
    const before = Date.now();
    const result = await provider.server("space-a");
    expect(Date.now() - before).toBeLessThan(3500);
    expect(result?.health).toMatchObject({ status: "error", message: null });
  }, 25_000);
});

describe("space memory second review regressions", () => {
  it.each(["timeout", "connection"])(
    "does not pause agent discovery after a settings probe %s",
    async (failure) => {
      const fake = memoryServer();
      fake.state.hang = failure === "timeout";
      fake.state.failure = failure === "connection";
      const provider = new SpaceMemoryConnector(MEMORY_CONFIG, memoryPrisma(), {
        network: fake.network,
      });
      opened.push(provider);
      expect(await provider.server("space-a")).toMatchObject({ health: { status: "error" } });
      fake.state.hang = false;
      fake.state.failure = false;
      const tools = await provider.discoverTools(memoryContext({ runId: "after-probe" }));
      expect(tools.map((tool) => tool.name)).toEqual([
        "mcp__memoria-koala__search",
        "mcp__memoria-koala__write",
      ]);
    },
  );
  it("does not clear an agent discovery pause when a concurrent settings probe succeeds", async () => {
    const fake = memoryServer();
    let release!: () => void;
    let began!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      began = resolve;
    });
    let listings = 0;
    const provider = new SpaceMemoryConnector(MEMORY_CONFIG, memoryPrisma(), {
      network: {
        ...fake.network,
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const message = request.method === "POST" ? await request.clone().json() : null;
          if (message?.method === "tools/list") {
            listings++;
            if (listings === 1) {
              began();
              await waiting;
            } else if (listings === 2) throw new Error("Invented discovery outage");
          }
          return fake.network.fetch(request);
        },
      },
    });
    opened.push(provider);
    const probe = provider.server("space-a");
    try {
      await started;
      expect((await provider.discoverTools(memoryContext()))[0]?.name).toBe(
        "mcp__memoria-koala__unavailable",
      );
      release();
      expect(await probe).toMatchObject({ health: { status: "ok" } });
      expect((await provider.discoverTools(memoryContext({ runId: "another-run" })))[0]?.name).toBe(
        "mcp__memoria-koala__unavailable",
      );
      expect(listings).toBe(2);
    } finally {
      release();
      await probe;
    }
  });
  it("closes a timed-out tool session without pausing other agent runs", async () => {
    const { provider, state } = setup();
    const [tool] = await provider.discoverTools(memoryContext());
    const call = vi
      .spyOn(McpSession.prototype, "callTool")
      .mockRejectedValueOnce(new McpError(ErrorCode.RequestTimeout, "Invented tool timeout"));
    const close = vi.spyOn(McpSession.prototype, "close");
    try {
      expect(await execute(provider, tool!)).toMatchObject([{ type: "error" }]);
      expect(close).toHaveBeenCalledOnce();
      expect(await provider.discoverTools(memoryContext({ runId: "after-timeout" }))).toHaveLength(
        2,
      );
      expect(state.initializations).toBe(2);
    } finally {
      call.mockRestore();
      close.mockRestore();
    }
  });
  it("offers space memory when an all-bots personal duplicate has an assignment outside this caller", async () => {
    const row = {
      ...personal,
      slug: "memoria-koala",
      transport: "streamable_http",
      revision: 1,
      secretId: null,
      assignments: [{ botId: "bot-a", userId: "someone-else", spaceId: "space-a" }],
    };
    const { provider, prisma, network } = setup([row]);
    const own = new McpConnector(prisma, {} as never, { network, allowPrivateEndpoint: true });
    try {
      const tools = await new ConnectorRegistry([own, provider]).discoverTools(memoryContext());
      expect(tools.map((tool) => tool.name)).toEqual([
        "mcp__memoria-koala__search",
        "mcp__memoria-koala__write",
      ]);
      expect(tools.every((tool) => tool.route?.connectorId === "koala_space_memory")).toBe(true);
    } finally {
      await own.close();
    }
  });
});

it("blocks declared embedding before sending tool arguments and leaves local text search usable", async () => {
  const { provider, state, messages } = setup();
  state.searchDescription = "Compute embeddings for a memory query";
  const tools = await provider.discoverTools(memoryContext());
  const result = await execute(provider, tools.find((t) => t.route?.toolName === "search")!);
  expect(result).toContainEqual({
    type: "error",
    message: "Koala Gateway: modello non verificabile.",
  });
  expect(messages.filter((m) => m.method === "tools/call")).toHaveLength(0);
});
