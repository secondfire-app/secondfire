import type { AdapterContext, ConnectorProvider } from "@secondfire/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { McpConnector } from "../mcp/mcp-connector.js";
import { DigitalOceanConnector } from "../providers/integration/digitalocean/digitalocean-connector.js";
import { PipedreamConnector } from "../providers/integration/pipedream/pipedream-connector.js";
import { InstalledConnectorProvider } from "./installed-connectors.js";
import { installAccount, mcpAccount } from "./secondfire-connected-source.js";

/** Every remote service of this file. It keeps the actions that reached one. */
function remote() {
  const actions: string[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname === "/v1/oauth/token")
      return Response.json({ access_token: "fake-access-token", expires_in: 3_600 });
    if (url.pathname.endsWith("/endpoints")) {
      const actor = url.searchParams.get("actor_id");
      return Response.json({ endpoints: [{ id: "endpoint-1", name: actor, actor_id: actor }] });
    }
    if (request.method === "GET") return new Response(null, { status: 405 });
    const body = JSON.parse((await request.text()) || "{}");
    const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: body.id, result });
    if (body.method === "initialize")
      return reply({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      });
    if (body.method === "tools/list")
      return reply({ tools: [{ name: "send", inputSchema: { type: "object" } }] });
    if (body.jsonrpc && body.method !== "tools/call") return new Response(null, { status: 202 });
    actions.push(url.pathname);
    if (body.jsonrpc) return reply({ content: [{ type: "text", text: "ok" }] });
    return Response.json({
      data: { send: "ok" },
      results: [{ result: { status: "succeeded", output: "ok" } }],
    });
  };
  return { actions, fetch: fetch as typeof globalThis.fetch };
}

const network = (fetch: typeof globalThis.fetch) => ({
  fetch,
  resolveHostname: async () => [{ address: "203.0.113.10", family: 4 }],
});

const SERVER = {
  id: "server-1",
  slug: "demo",
  transport: "streamable_http",
  endpoint: "https://mcp.example.test/mcp",
  secretId: null,
  args: [],
  revision: 3,
};

function mcp(fetch: typeof globalThis.fetch) {
  const assignment = {
    botId: "bot-1",
    serverId: SERVER.id,
    spaceId: "space-1",
    userId: "user-1",
    allowAllTools: true,
    allowedTools: [],
    server: SERVER,
  };
  const prisma = {
    mcpServer: { findMany: async () => [], findFirst: async () => null },
    spacePolicy: { findUnique: async () => null },
    botMcpServer: { findMany: async () => [assignment], findFirst: async () => assignment },
  };
  return new McpConnector(prisma as never, {} as never, { network: network(fetch) });
}

const source = (kind: string, operation?: object) => ({
  id: "source-1",
  kind,
  name: "Notes",
  source: `https://notes.example.test/${kind}`,
  secretId: null,
  createdAt: new Date(0),
  config: { auth: { type: "none" }, ...(operation ? { operations: [operation] } : {}) },
});
const SOURCES = {
  mcp: source("mcp"),
  api: source("api", { id: "send", method: "POST", path: "/send", readOnly: false }),
  graphql: source("graphql", {
    id: "send",
    name: "send",
    operationType: "mutation",
    fieldName: "send",
    readOnly: false,
  }),
};

function installed(install: ReturnType<typeof source>) {
  return (fetch: typeof globalThis.fetch) =>
    new InstalledConnectorProvider(
      {
        spacePolicy: { findUnique: async () => null },
        space: {
          findUniqueOrThrow: async () => ({
            organization: { allowPersonalMcp: true, allowCustomApis: true },
          }),
        },
        capabilityInstall: { findMany: async () => [install], findFirst: async () => install },
      } as never,
      {} as never,
      network(fetch),
    );
}

const PIPEDREAM = {
  clientId: "fake-client-id",
  clientSecret: "fake-client-secret",
  projectId: "fake-project-id",
  environment: "development" as const,
  identitySecret: "fake-identity-secret",
};
const DIGITALOCEAN = { token: "dop_v1_fake-token", identitySecret: "fake-identity-secret" };

type Case = [string, string, string, (fetch: typeof globalThis.fetch) => ConnectorProvider];

// Composio has its own cases in runs/tools/freefall/confirmed/confirmed-call.test.ts.
describe("a call that has to be confirmed right before it leaves", () => {
  it.each<Case>([
    [
      "pipedream",
      "app",
      "remote-account",
      (fetch) => new PipedreamConnector(PIPEDREAM, network(fetch)),
    ],
    [
      "digitalocean",
      "app",
      "remote-account",
      (fetch) => new DigitalOceanConnector(DIGITALOCEAN, { fetch }),
    ],
    ["mcp", SERVER.id, mcpAccount(SERVER.id, SERVER.revision), mcp],
    ["installed", "source-1", installAccount(SOURCES.mcp), installed(SOURCES.mcp)],
    ["installed", "source-1", installAccount(SOURCES.api), installed(SOURCES.api)],
    ["installed", "source-1", installAccount(SOURCES.graphql), installed(SOURCES.graphql)],
  ])("%s: %s (%s)", async (connectorId, resourceId, account, connectorFor) => {
    const { actions, fetch } = remote();
    const connector = connectorFor(fetch);
    const run = async (confirmCall: AdapterContext["confirmCall"]) => {
      const events = [];
      for await (const event of connector.execute(
        {
          tool: "send",
          args: {},
          executionId: "execution-1",
          route: { connectorId, resourceId, toolName: "send" },
        },
        {
          operationId: "operation-1",
          traceId: "trace-1",
          spaceId: "space-1",
          userId: "user-1",
          botId: "bot-1",
          signal: new AbortController().signal,
          connectedConnections: [
            {
              id: "connection-1",
              connectorId,
              externalId: "app",
              displayName: "App",
              providerRef: "remote-account",
            },
          ],
          confirmCall,
        },
      ))
        events.push(event);
      return events;
    };

    const refuse = vi.fn(async () => Promise.reject(new Error("It changed")));
    expect(await run(refuse)).toMatchObject([{ type: "error" }]);
    expect(refuse).toHaveBeenCalledExactlyOnceWith(account);
    expect(actions).toEqual([]);

    const before: number[] = [];
    expect(await run(async () => void before.push(actions.length))).toMatchObject([
      { type: "result" },
    ]);
    expect(before).toEqual([0]);
    expect(actions).toHaveLength(1);
  });
});
